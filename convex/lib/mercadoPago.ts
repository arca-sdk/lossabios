/**
 * Mercado Pago Checkout Pro, over its REST API (no SDK, so it runs in
 * Convex's default runtime):
 *
 * - `createPreference`: the checkout a customer is sent to, for one order.
 * - `expirePreference`: ends a checkout, so its link can't be paid.
 * - `fetchPayment`: a payment as Mercado Pago has it. Notifications and the
 *   customer's return only say which payment to look at; its status always
 *   comes from here, so neither can be forged into a paid order.
 * - `verifyMercadoPagoSignature`: the `x-signature` header of webhooks.
 *
 * Docs: https://www.mercadopago.com.ar/developers/es/docs/checkout-pro/overview
 */
import { findCombo, lineName, type OrderLine } from "./christmasMenu";
import type { MercadoPagoPayment } from "./christmasPayments";
import { bytesToHex, encoder, hexToBytes, hmacKey } from "./hmac";

/** Convex exposes deployment env vars on `process.env`, without Node's types. */
declare const process: { env: Record<string, string | undefined> };

const API_URL = "https://api.mercadopago.com";
const REQUEST_TIMEOUT_MS = 15_000;
/** Where the customer comes back to; `SITE_URL` overrides it. */
export const DEFAULT_SITE_URL = "https://lossabios.com.ar";
/** On the customer's card statement; Mercado Pago allows 13 characters. */
const STATEMENT_DESCRIPTOR = "LOS SABIOS";

export type MercadoPagoConfig = { accessToken: string; siteUrl: string };

/**
 * `MERCADOPAGO_ACCESS_TOKEN` (the test or production credential of the
 * restaurant's Mercado Pago application), or null when it isn't set and
 * online payment is off.
 */
export function readMercadoPagoConfig(): MercadoPagoConfig | null {
  const accessToken = process.env.MERCADOPAGO_ACCESS_TOKEN?.trim();
  if (!accessToken) return null;
  const siteUrl = (process.env.SITE_URL?.trim() || DEFAULT_SITE_URL).replace(/\/+$/, "");
  return { accessToken, siteUrl };
}

/** The order's page, `src/routes/navidad_.pedido.$token.tsx`. */
export function orderPageUrl(siteUrl: string, token: string): string {
  return `${siteUrl}/navidad/pedido/${token}`;
}

/** `2026-12-24T22:30:00.000-03:00`: Mercado Pago's date format, in Argentina time. */
export function mercadoPagoDate(ms: number): string {
  return new Date(ms - 3 * 60 * 60 * 1000).toISOString().replace("Z", "-03:00");
}

/**
 * The checkout for one order. `external_reference` is the order's id, which
 * is how a payment finds its order. Cash payments (Rapipago, Pago Fácil) are
 * left out: they take days to arrive and would leave the order hanging.
 */
export function preferenceRequest(
  order: { id: string; lines: readonly OrderLine[] },
  options: { pageUrl: string; nowMs: number; expiresAtMs: number },
) {
  // Mercado Pago drops back URLs that aren't https (a local dev server) and
  // shows its own page instead.
  const backUrls = options.pageUrl.startsWith("https://")
    ? {
        back_urls: { success: options.pageUrl, pending: options.pageUrl, failure: options.pageUrl },
        auto_return: "approved",
      }
    : {};
  return {
    items: order.lines.map((line) => ({
      id: line.vegan ? `${line.combo}-vegano` : line.combo,
      title: lineName(line),
      quantity: line.quantity,
      unit_price: findCombo(line.combo)?.price ?? 0,
      currency_id: "ARS",
    })),
    external_reference: order.id,
    ...backUrls,
    payment_methods: { excluded_payment_types: [{ id: "ticket" }] },
    statement_descriptor: STATEMENT_DESCRIPTOR,
    expires: true,
    expiration_date_from: mercadoPagoDate(options.nowMs),
    expiration_date_to: mercadoPagoDate(options.expiresAtMs),
  };
}

export type ApiResult<T> =
  | { kind: "ok"; value: T }
  | { kind: "not_found" }
  | { kind: "error"; message: string };

async function request(
  config: MercadoPagoConfig,
  method: "GET" | "POST" | "PUT",
  path: string,
  body?: unknown,
): Promise<{ status: number; json: any } | { error: string }> {
  // The timeout covers the body too: the connection can stall after the headers.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${config.accessToken}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await response.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: response.status, json };
  } catch (error) {
    return {
      error: `Mercado Pago ${method} ${path} did not answer: ${error instanceof Error ? error.message : String(error)}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

function describeFailure(status: number, json: any): string {
  const detail = typeof json?.message === "string" ? json.message : json?.error;
  return `Mercado Pago answered ${status}${detail ? `: ${detail}` : ""}`;
}

export async function createPreference(
  config: MercadoPagoConfig,
  body: ReturnType<typeof preferenceRequest>,
): Promise<ApiResult<{ id: string; checkoutUrl: string }>> {
  const result = await request(config, "POST", "/checkout/preferences", body);
  if ("error" in result) return { kind: "error", message: result.error };
  const { status, json } = result;
  // `init_point` serves test credentials too; `sandbox_init_point` is deprecated.
  if (status >= 200 && status < 300 && typeof json?.init_point === "string") {
    return { kind: "ok", value: { id: String(json.id), checkoutUrl: json.init_point } };
  }
  return { kind: "error", message: describeFailure(status, json) };
}

/**
 * Ends a checkout now (`PUT /checkout/preferences/{id}`), so its link stops
 * taking payments: the order was switched to a transfer or cancelled, and
 * must not be paid twice. Network errors and 5xx are worth retrying.
 */
export async function expirePreference(
  config: MercadoPagoConfig,
  preferenceId: string,
  nowMs: number,
): Promise<{ kind: "ok" } | { kind: "error"; message: string; retryable: boolean }> {
  const result = await request(
    config,
    "PUT",
    `/checkout/preferences/${encodeURIComponent(preferenceId)}`,
    { expires: true, expiration_date_to: mercadoPagoDate(nowMs) },
  );
  if ("error" in result) return { kind: "error", message: result.error, retryable: true };
  if (result.status >= 200 && result.status < 300) return { kind: "ok" };
  return {
    kind: "error",
    message: describeFailure(result.status, result.json),
    retryable: result.status === 429 || result.status >= 500,
  };
}

export type FetchedPayment = MercadoPagoPayment & { externalReference?: string };

/** Payment ids are numbers; anything else never reaches the API. */
export function isPaymentId(value: string): boolean {
  return /^\d{1,20}$/.test(value);
}

export async function fetchPayment(
  config: MercadoPagoConfig,
  paymentId: string,
): Promise<ApiResult<FetchedPayment>> {
  if (!isPaymentId(paymentId)) return { kind: "not_found" };
  const result = await request(config, "GET", `/v1/payments/${paymentId}`);
  if ("error" in result) return { kind: "error", message: result.error };
  const { status, json } = result;
  if (status === 404) return { kind: "not_found" };
  if (status < 200 || status >= 300 || json?.id === undefined) {
    return { kind: "error", message: describeFailure(status, json) };
  }
  return {
    kind: "ok",
    value: {
      id: String(json.id),
      status: String(json.status),
      statusDetail: typeof json.status_detail === "string" ? json.status_detail : undefined,
      amount: Number(json.transaction_amount),
      currency: String(json.currency_id),
      lastUpdated: Date.parse(json.date_last_updated ?? json.date_created ?? "") || 0,
      externalReference:
        typeof json.external_reference === "string" ? json.external_reference : undefined,
    },
  };
}

/* --------------------------------------------------------------------------
 * Webhook signatures
 *
 * `x-signature: ts=<timestamp>,v1=<hex>`, where v1 is
 * HMAC-SHA256(secret, "id:<data.id>;request-id:<x-request-id>;ts:<ts>;").
 * `data.id` comes from the URL's query and is lowercased; a value that is
 * missing leaves its part out. The secret is the one Mercado Pago shows next
 * to the webhook configured in "Tus integraciones".
 * See https://www.mercadopago.com.ar/developers/es/docs/your-integrations/notifications/webhooks
 * ------------------------------------------------------------------------ */

function signatureManifest(dataId: string | null, requestId: string | null, ts: string): string {
  return [
    dataId ? `id:${dataId.toLowerCase()};` : "",
    requestId ? `request-id:${requestId};` : "",
    `ts:${ts};`,
  ].join("");
}

export async function verifyMercadoPagoSignature(args: {
  header: string | null;
  requestId: string | null;
  dataId: string | null;
  secret: string;
}): Promise<boolean> {
  if (!args.header || !args.secret) return false;
  const fields = new Map(
    args.header.split(",").map((part) => {
      const index = part.indexOf("=");
      return index === -1
        ? (["", ""] as const)
        : ([part.slice(0, index).trim(), part.slice(index + 1).trim()] as const);
    }),
  );
  const ts = fields.get("ts");
  const v1 = fields.get("v1");
  if (!ts || !/^\d{1,16}$/.test(ts) || !v1 || !/^[a-fA-F0-9]{64}$/.test(v1)) return false;

  const key = await hmacKey(args.secret, ["verify"]);
  // subtle.verify compares in constant time.
  return crypto.subtle.verify(
    "HMAC",
    key,
    hexToBytes(v1),
    encoder.encode(signatureManifest(args.dataId, args.requestId, ts)),
  );
}

/** Builds a valid header; used by tests and to simulate webhooks locally. */
export async function signMercadoPagoNotification(args: {
  dataId: string | null;
  requestId: string | null;
  ts: string;
  secret: string;
}): Promise<string> {
  const key = await hmacKey(args.secret, ["sign"]);
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(signatureManifest(args.dataId, args.requestId, args.ts)),
  );
  return `ts=${args.ts},v1=${bytesToHex(new Uint8Array(mac))}`;
}
