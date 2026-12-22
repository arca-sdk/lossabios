import { ConvexError } from "convex/values";
import { internal } from "../_generated/api";
import type { ActionCtx, QueryCtx } from "../_generated/server";
import { restaurantOrgId } from "../auth";
import { bytesToHex, encoder, hexToBytes } from "./hmac";
import { orderTemplate } from "./orderTemplates";
import { readSending, readYCloudConfig, senderSettings, sendingPaused } from "./ycloud";
import type { Providers } from "./integrationFields";

declare const process: { env: Record<string, string | undefined> };

export function encryptionReady() {
  return /^[a-f0-9]{64}$/i.test(process.env.INTEGRATIONS_MASTER_KEY?.trim() ?? "");
}

// Only called from actions, where the Web Crypto random source is unseeded.
// Bind each credential to its organization and field to prevent swapping.
async function transform(orgId: string, field: string, value: string, encrypt: boolean) {
  if (!value) return "";
  if (!encryptionReady()) throw new ConvexError("Falta configurar el cifrado de la plataforma.");
  const key = await crypto.subtle.importKey(
    "raw",
    hexToBytes(process.env.INTEGRATIONS_MASTER_KEY!.trim()),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
  const iv = encrypt ? crypto.getRandomValues(new Uint8Array(12)) : hexToBytes(value.slice(0, 24));
  const params = {
    name: "AES-GCM",
    iv,
    additionalData: encoder.encode(JSON.stringify([orgId, field])),
  };
  if (encrypt) {
    const bytes = await crypto.subtle.encrypt(params, key, encoder.encode(value));
    return bytesToHex(iv) + bytesToHex(new Uint8Array(bytes));
  }
  const bytes = await crypto.subtle.decrypt(params, key, hexToBytes(value.slice(24)));
  return new TextDecoder().decode(bytes);
}

export async function seal(orgId: string, data: Providers): Promise<Providers> {
  const { payment, whatsapp } = data;
  return {
    payment: payment && {
      ...payment,
      token: await transform(orgId, "payment.token", payment.token, true),
      secret: await transform(orgId, "payment.secret", payment.secret, true),
    },
    whatsapp: whatsapp && {
      ...whatsapp,
      key: await transform(orgId, "whatsapp.key", whatsapp.key, true),
      secret: await transform(orgId, "whatsapp.secret", whatsapp.secret, true),
    },
  };
}

// Only the pre-migration Los Sabios deployment has unsuffixed credentials.
export function legacyProviders(): Providers {
  const env = process.env;
  const y = senderSettings(env);
  const token = env.MERCADOPAGO_ACCESS_TOKEN?.trim() || "";
  const key = env.YCLOUD_API_KEY?.trim() || "";
  return {
    payment:
      token || env.MERCADOPAGO_WEBHOOK_SECRET
        ? { token, secret: env.MERCADOPAGO_WEBHOOK_SECRET?.trim() ?? "", descriptor: "LOS SABIOS" }
        : undefined,
    whatsapp:
      key || env.YCLOUD_WEBHOOK_SECRET
        ? {
            key,
            secret: env.YCLOUD_WEBHOOK_SECRET?.trim() ?? "",
            from: y.from,
            language: y.templateLanguage,
            booking: y.templateName,
            bookingNotes: y.notesTemplateName,
            order: orderTemplate(false).name,
            orderNotes: orderTemplate(true).name,
            enabled: true,
          }
        : undefined,
  };
}

export async function providerRow(ctx: QueryCtx, orgId: string) {
  return ctx.db
    .query("restaurantIntegrations")
    .withIndex("by_org", (q) => q.eq("orgId", orgId))
    .unique();
}

export type Snapshot = { providers: Providers; legacy: boolean; primary: boolean; version: number };
export async function snapshot(ctx: QueryCtx, orgId: string): Promise<Snapshot> {
  const row = await providerRow(ctx, orgId);
  if (row)
    return { primary: row.primary, providers: row.providers, legacy: false, version: row.version };
  const legacy = orgId === (await restaurantOrgId(ctx));
  return { primary: legacy, legacy, providers: {}, version: 0 };
}

function providers(s: Snapshot) {
  return s.legacy ? legacyProviders() : s.providers;
}

function delivery(w: NonNullable<Providers["whatsapp"]>, order: boolean, apiKey: string) {
  return readSending({
    CONVEX_CLOUD_URL: process.env.CONVEX_CLOUD_URL,
    YCLOUD_API_BASE_URL: process.env.YCLOUD_API_BASE_URL,
    WHATSAPP_SEND: w.enabled ? process.env.WHATSAPP_SEND : "off",
    WHATSAPP_FROM: w.from,
    YCLOUD_API_KEY: apiKey,
    YCLOUD_TEMPLATE_NAME: order ? w.order : w.booking,
    YCLOUD_NOTES_TEMPLATE_NAME: order ? w.orderNotes : w.bookingNotes,
    YCLOUD_TEMPLATE_LANGUAGE: w.language,
  });
}

export function status(s: Snapshot) {
  const { payment, whatsapp: w } = providers(s);
  const available = s.legacy || encryptionReady();
  const sending =
    available && !!w?.key && w.enabled && (s.primary || !!w.secret) && !sendingPaused(process.env);
  return {
    payments: available && !!payment?.token && (s.primary || !!payment.secret),
    whatsapp: sending && !!w?.booking && !!w.bookingNotes,
    orderWhatsapp: sending && !!w?.order && !!w.orderNotes,
  };
}

export async function readiness(ctx: QueryCtx, orgId: string) {
  return status(await snapshot(ctx, orgId));
}

export function adminFields(s: Snapshot) {
  const { payment: p, whatsapp: w } = providers(s);
  return {
    ...status(s),
    version: s.version,
    canSave: encryptionReady() && !s.legacy,
    payment: p ? { descriptor: p.descriptor, hasToken: !!p.token, hasSecret: !!p.secret } : null,
    messaging: w
      ? {
          from: w.from,
          language: w.language,
          booking: w.booking,
          bookingNotes: w.bookingNotes,
          order: w.order,
          orderNotes: w.orderNotes,
          enabled: w.enabled,
          hasKey: !!w.key,
          hasSecret: !!w.secret,
        }
      : null,
  };
}

async function load(ctx: Pick<ActionCtx, "runQuery">, orgId: string): Promise<Snapshot> {
  return ctx.runQuery(internal.integrations.load, { orgId });
}

export async function paymentFor(ctx: Pick<ActionCtx, "runQuery">, orgId: string) {
  const s = await load(ctx, orgId);
  const p = providers(s).payment;
  if (!p?.token) return null;
  return {
    accessToken: s.legacy ? p.token : await transform(orgId, "payment.token", p.token, false),
    descriptor: p.descriptor,
  };
}

export async function webhookSecret(
  ctx: Pick<ActionCtx, "runQuery">,
  orgId: string,
  provider: keyof Providers,
) {
  const s = await load(ctx, orgId);
  const secret = providers(s)[provider]?.secret;
  if (!secret) return undefined;
  return s.legacy ? secret : transform(orgId, provider + ".secret", secret, false);
}

export async function sendingFor(
  ctx: Pick<ActionCtx, "runQuery">,
  orgId: string,
  order = false,
): Promise<ReturnType<typeof readSending>> {
  const s = await load(ctx, orgId);
  const w = providers(s).whatsapp;
  if (!w || !(order ? status(s).orderWhatsapp : status(s).whatsapp))
    return { kind: "off", reason: "WhatsApp no configurado para este restaurante." };
  return delivery(
    w,
    order,
    s.legacy ? w.key : await transform(orgId, "whatsapp.key", w.key, false),
  );
}

/** Setup can run while sending is paused. It only manages the original templates. */
export async function originalYCloud(ctx: Pick<ActionCtx, "runQuery">, orgId: string) {
  const s = await load(ctx, orgId);
  const w = providers(s).whatsapp;
  if (!s.primary || !w?.key) return null;
  return readYCloudConfig({
    YCLOUD_API_BASE_URL: process.env.YCLOUD_API_BASE_URL,
    YCLOUD_API_KEY: s.legacy ? w.key : await transform(orgId, "whatsapp.key", w.key, false),
    WHATSAPP_FROM: w.from,
    YCLOUD_TEMPLATE_NAME: w.booking,
    YCLOUD_NOTES_TEMPLATE_NAME: w.bookingNotes,
    YCLOUD_TEMPLATE_LANGUAGE: w.language,
  });
}
