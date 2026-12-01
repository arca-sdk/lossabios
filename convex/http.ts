import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { syncMercadoPagoCheckout } from "./christmasOrders";
import { isCheckoutId } from "./lib/christmasPayments";
import { verifyMercadoPagoSignature } from "./lib/mercadoPago";
import { describeMessageError } from "./lib/ycloud";
import { verifyYCloudSignature } from "./lib/ycloudSignature";

/** Convex exposes deployment env vars on `process.env`, without Node's types. */
declare const process: { env: Record<string, string | undefined> };

const http = httpRouter();

/**
 * YCloud delivery updates for the confirmation messages.
 * Register `<CONVEX_SITE_URL>/webhooks/ycloud` in YCloud (the setup action
 * `ycloudSetup:run` does it) and store its signing secret in
 * YCLOUD_WEBHOOK_SECRET.
 */
http.route({
  path: "/webhooks/ycloud",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const secret = process.env.YCLOUD_WEBHOOK_SECRET;
    if (!secret) {
      // 5xx makes YCloud retry, so no update is lost while this gets set.
      return new Response("YCLOUD_WEBHOOK_SECRET is not set", { status: 503 });
    }

    const rawBody = new Uint8Array(await request.arrayBuffer());
    const valid = await verifyYCloudSignature(
      rawBody,
      request.headers.get("YCloud-Signature"),
      secret,
      Date.now(),
    );
    if (!valid) return new Response("Invalid signature", { status: 401 });

    let event: any;
    try {
      event = JSON.parse(new TextDecoder().decode(rawBody));
    } catch {
      return new Response("Invalid JSON", { status: 400 });
    }

    const message = event?.whatsappMessage;
    if (
      event?.type === "whatsapp.message.updated" &&
      typeof message?.id === "string" &&
      typeof message?.status === "string"
    ) {
      await ctx.runMutation(internal.whatsapp.applyStatusUpdate, {
        messageId: message.id,
        externalId: typeof message.externalId === "string" ? message.externalId : undefined,
        status: message.status,
        error: describeMessageError(message),
      });
    }
    // Other event types are acknowledged and ignored.
    return new Response(null, { status: 204 });
  }),
});

/**
 * Mercado Pago notifications for the Christmas orders. Register
 * `<CONVEX_SITE_URL>/webhooks/mercadopago` in Mercado Pago → Tus
 * integraciones → the application → Webhooks, with the "Order (Mercado
 * Pago)" event, and store the secret it shows in MERCADOPAGO_WEBHOOK_SECRET.
 *
 * A notification only says which checkout changed (Mercado Pago's "order"):
 * its status is fetched from Mercado Pago with the restaurant's credentials,
 * so a forged request can't mark an order as paid. The signature check keeps
 * out requests that don't come from Mercado Pago at all.
 */
http.route({
  path: "/webhooks/mercadopago",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const url = new URL(request.url);
    let body: any = null;
    try {
      body = await request.json();
    } catch {
      body = null;
    }
    const type = url.searchParams.get("type") ?? body?.type;
    // The signature covers the id in the query, which is where Mercado Pago
    // puts it; the body carries it too.
    const queryId = url.searchParams.get("data.id");
    const checkoutId = String(queryId ?? body?.data?.id ?? "");

    // Other topics (payments, merchant orders…) are acknowledged and
    // ignored, so they aren't retried; the checkout is all the orders need.
    if (type !== "order" || !isCheckoutId(checkoutId)) {
      return new Response(null, { status: 200 });
    }

    const secret = process.env.MERCADOPAGO_WEBHOOK_SECRET;
    if (secret) {
      const valid = await verifyMercadoPagoSignature({
        header: request.headers.get("x-signature"),
        requestId: request.headers.get("x-request-id"),
        dataId: queryId,
        secret,
      });
      if (!valid) return new Response("Invalid signature", { status: 401 });
    } else {
      console.warn("MERCADOPAGO_WEBHOOK_SECRET is not set; accepting an unsigned notification.");
    }

    const result = await syncMercadoPagoCheckout(ctx, checkoutId);
    // An error answer makes Mercado Pago retry later (Mercado Pago down, or
    // the access token missing or wrong). An unknown checkout, such as the
    // panel's "Simular" button sends, is acknowledged so it isn't retried.
    if (result === "error" || result === "not_configured") {
      return new Response(`Could not sync checkout: ${result}`, { status: 500 });
    }
    return new Response(null, { status: 200 });
  }),
});

export default http;
