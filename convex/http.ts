import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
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

export default http;
