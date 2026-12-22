import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { httpRouter } from "convex/server";
import { webhookSecret } from "./lib/restaurantConfig";
import { httpAction, type ActionCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { syncMercadoPagoCheckout } from "./christmasOrders";
import { report, reportingErrors } from "./monitoring";
import { isCheckoutId } from "./lib/christmasPayments";
import { verifyMercadoPagoSignature } from "./lib/mercadoPago";
import { decodeMessageUpdate, describeMessageError } from "./lib/ycloud";
import { verifyYCloudSignature } from "./lib/ycloudSignature";

// The webhook URL selects the signing key. The verified update can
// only affect records owned by that same organization.
async function webhookOrg(ctx: ActionCtx, url: URL): Promise<string | null> {
  const slug = url.searchParams.get("restaurant");
  if (slug === null) return ctx.runQuery(internal.integrations.primary, {});
  return ctx.runQuery(internal.restaurants.lookup, { slug });
}

const http = httpRouter();
const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));
const decodeNotification = Schema.decodeUnknownEffect(
  Schema.Struct({
    type: Schema.optional(Schema.String),
    data: Schema.optional(Schema.Struct({ id: Schema.optional(Schema.String) })),
  }),
);

/**
 * YCloud delivery updates for the confirmation messages.
 * Register `<CONVEX_SITE_URL>/webhooks/ycloud` in YCloud (the setup action
 * `ycloudSetup:run` does it) and save its signing secret in Integraciones.
 */
http.route({
  path: "/webhooks/ycloud",
  method: "POST",
  handler: httpAction(
    reportingErrors("webhooks/ycloud", async (ctx, request) => {
      const orgId = await webhookOrg(ctx, new URL(request.url));
      if (!orgId) return new Response("Unknown restaurant", { status: 404 });
      const secret = await webhookSecret(ctx, orgId, "whatsapp");
      if (!secret) {
        await report({
          level: "error",
          message: "YCloud webhook secret is missing; WhatsApp delivery updates are refused",
          fingerprint: ["ycloud-webhook-secret-missing"],
          tags: { area: "whatsapp" },
        });
        // 5xx makes YCloud retry, so no update is lost while this gets set.
        return new Response("YCloud webhook secret is missing", { status: 503 });
      }

      const rawBody = new Uint8Array(await request.arrayBuffer());
      const valid = await verifyYCloudSignature(
        rawBody,
        request.headers.get("YCloud-Signature"),
        secret,
        Date.now(),
      );
      if (!valid) {
        await report(badSignature("YCloud", "whatsapp"));
        return new Response("Invalid signature", { status: 401 });
      }

      const event = decodeJson(new TextDecoder().decode(rawBody));
      if (Option.isNone(event)) return new Response("Invalid JSON", { status: 400 });

      const update = decodeMessageUpdate(event.value);
      if (Option.isSome(update)) {
        const message = update.value.whatsappMessage;
        await ctx.runMutation(internal.whatsapp.applyStatusUpdate, {
          orgId,
          messageId: message.id,
          externalId: message.externalId,
          status: message.status,
          error: describeMessageError(message),
        });
      }
      // Other event types are acknowledged and ignored.
      return new Response(null, { status: 204 });
    }),
  ),
});

/**
 * Mercado Pago notifications for the Christmas orders. Register
 * `<CONVEX_SITE_URL>/webhooks/mercadopago` in Mercado Pago → Tus
 * integraciones → the application → Webhooks, with the "Order (Mercado
 * Pago)" event, and store the secret it shows in Integraciones.
 *
 * A notification only says which checkout changed (Mercado Pago's "order"):
 * its status is fetched from Mercado Pago with the restaurant's credentials,
 * so a forged request can't mark an order as paid. The signature check keeps
 * out requests that don't come from Mercado Pago at all.
 */
http.route({
  path: "/webhooks/mercadopago",
  method: "POST",
  handler: httpAction(
    reportingErrors("webhooks/mercadopago", async (ctx, request) => {
      const url = new URL(request.url);
      // The query can carry the entire notification even with an empty body.
      const body = await Effect.tryPromise(() => request.json()).pipe(
        Effect.flatMap(decodeNotification),
        Effect.orElseSucceed(() => null),
        Effect.runPromise,
      );
      const type = url.searchParams.get("type") ?? body?.type;
      // The signature covers the id in the query, which is where Mercado Pago
      // puts it; the body carries it too.
      const queryId = url.searchParams.get("data.id");
      const checkoutId = queryId ?? body?.data?.id ?? "";

      // Other topics (payments, merchant orders…) are acknowledged and
      // ignored, so they aren't retried; the checkout is all the orders need.
      if (type !== "order" || !isCheckoutId(checkoutId)) {
        return new Response(null, { status: 200 });
      }

      const orgId = await webhookOrg(ctx, url);
      if (!orgId) return new Response("Unknown restaurant", { status: 404 });
      const secret = await webhookSecret(ctx, orgId, "payment");
      if (!secret && url.searchParams.has("restaurant")) return new Response("Missing signing key", { status: 503 });
      if (secret) {
        const valid = await verifyMercadoPagoSignature({
          header: request.headers.get("x-signature"),
          requestId: request.headers.get("x-request-id"),
          dataId: queryId,
          secret,
        });
        if (!valid) {
          await report(badSignature("Mercado Pago", "mercadopago"));
          return new Response("Invalid signature", { status: 401 });
        }
      } else {
        await report({
          level: "warning",
          message: "Mercado Pago webhook secret is missing; accepting an unsigned notification",
          fingerprint: ["mercadopago-webhook-secret-missing"],
          tags: { area: "mercadopago" },
        });
      }

      const result = await syncMercadoPagoCheckout(ctx, checkoutId, orgId);
      // An error answer makes Mercado Pago retry later (Mercado Pago down, or
      // the access token missing or wrong). An unknown checkout, such as the
      // panel's "Simular" button sends, is acknowledged so it isn't retried.
      if (result === "error" || result === "not_configured") {
        return new Response(`Could not sync checkout: ${result}`, { status: 500 });
      }
      return new Response(null, { status: 200 });
    }),
  ),
});

/**
 * A webhook whose signature doesn't check out: the secret stored here is not
 * the one the service signs with (it was regenerated), or the request isn't
 * from it at all.
 */
function badSignature(service: string, area: string) {
  return {
    level: "warning" as const,
    message: `A ${service} webhook came with an invalid signature`,
    fingerprint: ["webhook-signature", service],
    tags: { area },
  };
}

export default http;
