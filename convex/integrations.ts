import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  query,
} from "./_generated/server";
import { requireAdminOrgId, restaurantOrgId } from "./auth";
import { byOrg } from "./restaurants";
import { readSiteUrl } from "./lib/mercadoPago";
import {
  paymentFields,
  whatsappFields,
  providerFields,
  type Providers,
} from "./lib/integrationFields";
import {
  adminFields,
  encryptionReady,
  legacyProviders,
  providerRow,
  seal,
  snapshot,
  type Snapshot,
} from "./lib/restaurantConfig";

declare const process: { env: Record<string, string | undefined> };

export const primary = internalQuery({
  args: {},
  handler: async (ctx) => (await restaurantOrgId(ctx)) ?? null,
});

export const load = internalQuery({
  args: { orgId: v.string() },
  handler: (ctx, { orgId }): Promise<Snapshot> => snapshot(ctx, orgId),
});

// One-time import, or bind the original site on a fresh deployment. Never
// replace an existing binding or overwrite credentials saved in the panel.
export const initialize = internalAction({
  args: { primaryOrgId: v.optional(v.string()) },
  handler: async (ctx, { primaryOrgId }): Promise<void> => {
    const old = process.env.RESTAURANT_ORG_ID?.trim();
    const orgId = primaryOrgId?.trim() || old;
    if (!orgId || (old && old !== orgId) || !/^org_[A-Za-z0-9]+$/.test(orgId))
      throw new Error("Check the primary Clerk organization ID");
    if (!encryptionReady()) throw new Error("Set INTEGRATIONS_MASTER_KEY before initialization");
    await ctx.runMutation(internal.integrations.bindPrimary, {
      orgId,
      providers: old ? await seal(orgId, legacyProviders()) : {},
    });
  },
});

export const bindPrimary = internalMutation({
  args: { orgId: v.string(), providers: providerFields },
  handler: async (ctx, { orgId, providers }) => {
    const current = await restaurantOrgId(ctx);
    const row = await providerRow(ctx, orgId);
    if (row?.primary) return;
    if ((current && current !== orgId) || row || (await byOrg(ctx, orgId)))
      throw new Error("Primary restaurant already assigned or in use");
    await ctx.db.insert("restaurantIntegrations", { orgId, providers, primary: true, version: 1 });
  },
});

export const settings = query({
  args: {},
  handler: async (ctx) => {
    const orgId = await requireAdminOrgId(ctx);
    const s = await snapshot(ctx, orgId);
    const site = await byOrg(ctx, orgId);
    const base = process.env.CONVEX_SITE_URL?.replace(/\/+$/, "");
    const suffix = site ? "?restaurant=" + site.profile.slug : "";
    const ready = s.primary || !!site;
    return {
      ...adminFields(s),
      orgId,
      siteUrl: site?.domain ? "https://" + site.domain : readSiteUrl(),
      webhooks:
        ready && base
          ? {
              payment: base + "/webhooks/mercadopago" + suffix,
              whatsapp: base + "/webhooks/ycloud" + suffix,
            }
          : null,
      needsProfile: !ready,
    };
  },
});

function invalid(message: string): never {
  throw new ConvexError(message);
}
const changed = "Los datos cambiaron. Recargá la página antes de guardar.";
function credential(input: string, existing?: string) {
  const value = input.trim();
  if (!value && !existing) invalid("Completá las credenciales y el secreto del webhook.");
  if (value.length > 2048 || /\s/.test(value)) invalid("Revisá el formato de la credencial.");
  return value;
}

function clean(input: Providers, existing: Providers): Providers {
  if (input.payment) {
    const p = input.payment;
    const descriptor = p.descriptor.trim();
    if (descriptor.length > 22) invalid("El nombre del resumen admite hasta 22 caracteres.");
    return {
      payment: {
        descriptor: descriptor || "RESTAURANT",
        token: credential(p.token, existing.payment?.token),
        secret: credential(p.secret, existing.payment?.secret),
      },
    };
  }
  if (!input.whatsapp) invalid("Falta la configuración de WhatsApp.");
  const w = input.whatsapp;
  const from = w.from.trim(),
    language = w.language.trim();
  const [booking, bookingNotes, order, orderNotes] = [
    w.booking,
    w.bookingNotes,
    w.order,
    w.orderNotes,
  ].map((t) => t.trim());
  if (!/^\+[1-9]\d{7,14}$/.test(from)) invalid("Usá el número de YCloud con + y código de país.");
  if (!/^[a-z]{2,3}(_[A-Z]{2})?$/.test(language)) invalid("Revisá el código de idioma.");
  if (
    (!booking && !order) ||
    !!booking !== !!bookingNotes ||
    !!order !== !!orderNotes ||
    [booking, bookingNotes, order, orderNotes].some((t) => t && !/^[a-z0-9_]{1,512}$/.test(t))
  )
    invalid(
      "Completá ambas plantillas de reservas o de pedidos. Usá minúsculas, números y guiones bajos.",
    );
  return {
    whatsapp: {
      key: credential(w.key, existing.whatsapp?.key),
      secret: credential(w.secret, existing.whatsapp?.secret),
      enabled: w.enabled,
      from,
      language,
      booking,
      bookingNotes,
      order,
      orderNotes,
    },
  };
}

// Encrypt in an action before the transactional write. Blank password fields
// keep the previous ciphertext. No credentials travel back to the browser.
export const save = action({
  args: {
    expectedOrgId: v.string(),
    version: v.number(),
    input: v.union(v.object({ payment: paymentFields }), v.object({ whatsapp: whatsappFields })),
  },
  handler: async (ctx, { expectedOrgId, version, input }): Promise<void> => {
    const orgId = await requireAdminOrgId(ctx);
    if (orgId !== expectedOrgId) invalid(changed);
    const s: Snapshot = await ctx.runQuery(internal.integrations.load, { orgId });
    if (s.legacy || !encryptionReady())
      invalid("La plataforma todavía no habilitó el guardado de credenciales.");
    if (s.version !== version) invalid(changed);
    const update = await seal(orgId, clean(input, s.providers));
    await ctx.runMutation(internal.integrations.commit, { orgId, version, update });
  },
});

export const commit = internalMutation({
  args: { orgId: v.string(), version: v.number(), update: providerFields },
  handler: async (ctx, { orgId, version, update }) => {
    if ((await requireAdminOrgId(ctx)) !== orgId) invalid(changed);
    const row = await providerRow(ctx, orgId);
    if ((row?.version ?? 0) !== version) invalid(changed);
    if (!row?.primary && !(await byOrg(ctx, orgId)))
      invalid("Primero guardá el sitio del restaurante.");
    const providers: Providers = { ...row?.providers };
    if (update.payment) {
      const p = update.payment;
      providers.payment = {
        ...p,
        token: p.token || providers.payment!.token,
        secret: p.secret || providers.payment!.secret,
      };
    }
    if (update.whatsapp) {
      const w = update.whatsapp;
      providers.whatsapp = {
        ...w,
        key: w.key || providers.whatsapp!.key,
        secret: w.secret || providers.whatsapp!.secret,
      };
    }
    if (row) await ctx.db.patch(row._id, { providers, version: version + 1 });
    else
      await ctx.db.insert("restaurantIntegrations", {
        orgId,
        primary: false,
        providers,
        version: 1,
      });
  },
});
