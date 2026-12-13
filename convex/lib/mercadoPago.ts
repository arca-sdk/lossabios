/**
 * Mercado Pago Checkout Pro through its Orders API, over REST (no SDK, so it
 * runs in Convex's default runtime). Mercado Pago calls "order" what a
 * customer is sent to pay; here it's a *checkout*, since "order" already
 * means a Christmas order.
 *
 * - `createCheckout`: the checkout a customer is sent to, for one order.
 * - `cancelCheckout`: ends a checkout nobody paid, so its link stops working.
 * - `refundCheckout`: returns a paid checkout's whole payment.
 * - `fetchCheckout`: a checkout as Mercado Pago has it. Notifications and the
 *   customer's return only say which checkout to look at; its status always
 *   comes from here, so neither can be forged into a paid order.
 * - `verifyMercadoPagoSignature`: the `x-signature` header of webhooks.
 *
 * Docs: https://www.mercadopago.com.ar/developers/es/docs/checkout-pro-orders/overview
 */
import { findCombo, lineName, type OrderLine } from "./christmasMenu";
import { isCheckoutId, type MercadoPagoCheckout } from "./christmasPayments";
import { bytesToHex, encoder, hexToBytes, hmacKey } from "./hmac";

/** Convex exposes deployment env vars on `process.env`, without Node's types. */
declare const process: { env: Record<string, string | undefined> };

const API_URL = "https://api.mercadopago.com";
const REQUEST_TIMEOUT_MS = 15_000;
/** Where the customer comes back to; `SITE_URL` overrides it. */
export const DEFAULT_SITE_URL = "https://lossabios.com.ar";
/** On the customer's card statement; issuers show about 10 characters. */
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
  return { accessToken, siteUrl: readSiteUrl() };
}

/** The public site the order pages live on, without a trailing slash. */
export function readSiteUrl(): string {
  return (process.env.SITE_URL?.trim() || DEFAULT_SITE_URL).replace(/\/+$/, "");
}

/** The order's page, `src/routes/navidad_.pedido.$token.tsx`. */
export function orderPageUrl(siteUrl: string, token: string): string {
  return `${siteUrl}/navidad/pedido/${token}`;
}

/**
 * `P23DT4H30M`: how long a checkout stays open, as the ISO 8601 duration
 * Mercado Pago takes, in whole minutes (rounded down, at least one).
 */
export function checkoutDuration(ms: number): string {
  const total = Math.max(1, Math.floor(ms / 60_000));
  const days = Math.floor(total / 1440);
  const hours = Math.floor((total % 1440) / 60);
  const minutes = total % 60;
  const time = `${hours ? `${hours}H` : ""}${minutes ? `${minutes}M` : ""}`;
  return `P${days ? `${days}D` : ""}${time ? `T${time}` : ""}`;
}

/** Pesos as Mercado Pago takes amounts: a string with two decimals. */
function amount(pesos: number): string {
  return pesos.toFixed(2);
}

/**
 * The checkout for one order. `external_reference` is the order's id, which
 * is how a checkout finds its order. Cash payments (Rapipago, Pago Fácil) are
 * left out: they take days to arrive and would leave the order hanging.
 * Mercado Pago refuses a `total_amount` that isn't the sum of the items.
 */
export function checkoutRequest(
  order: { id: string; lines: readonly OrderLine[] },
  options: { pageUrl: string; nowMs: number; expiresAtMs: number },
) {
  const items = order.lines.map((line) => ({
    price: findCombo(line.combo)?.price ?? 0,
    external_code: line.vegan ? `${line.combo}-vegano` : line.combo,
    title: lineName(line),
    quantity: line.quantity,
  }));
  return {
    type: "online",
    processing_mode: "manual",
    total_amount: amount(items.reduce((sum, item) => sum + item.price * item.quantity, 0)),
    external_reference: order.id,
    // Counted from now; unpaid by then, the checkout ends by itself.
    expiration_time: checkoutDuration(options.expiresAtMs - options.nowMs),
    items: items.map(({ price, ...item }) => ({ ...item, unit_price: amount(price) })),
    config: {
      statement_descriptor: STATEMENT_DESCRIPTOR,
      payment_method: { not_allowed_types: ["ticket"] },
      online: {
        success_url: options.pageUrl,
        pending_url: options.pageUrl,
        failure_url: options.pageUrl,
        auto_return: "approved",
      },
    },
  };
}

export type ApiResult<T> =
  | { kind: "ok"; value: T }
  | { kind: "not_found" }
  | { kind: "error"; message: string };

async function request(
  config: MercadoPagoConfig,
  method: "GET" | "POST",
  path: string,
  write?: { idempotencyKey: string; body?: unknown },
): Promise<{ status: number; json: any } | { error: string }> {
  // The timeout covers the body too: the connection can stall after the headers.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${config.accessToken}`,
        // Required on every write: sent again with the same key, Mercado
        // Pago answers with what the first call did instead of repeating it.
        ...(write ? { "X-Idempotency-Key": write.idempotencyKey } : {}),
        ...(write?.body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: write?.body === undefined ? undefined : JSON.stringify(write.body),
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

/** The Orders API answers errors as `{ errors: [{ code, message }] }`. */
function errorCode(json: any): string | undefined {
  const code = json?.errors?.[0]?.code;
  return typeof code === "string" ? code : undefined;
}

function describeFailure(status: number, json: any): string {
  const first = json?.errors?.[0];
  const detail =
    [first?.code, first?.message].filter((part) => typeof part === "string").join(": ") ||
    (typeof json?.message === "string" ? json.message : json?.error);
  return `Mercado Pago answered ${status}${detail ? `: ${detail}` : ""}`;
}

export async function createCheckout(
  config: MercadoPagoConfig,
  body: ReturnType<typeof checkoutRequest>,
  idempotencyKey: string,
): Promise<ApiResult<{ id: string; checkoutUrl: string }>> {
  const result = await request(config, "POST", "/v1/orders", { idempotencyKey, body });
  if ("error" in result) return { kind: "error", message: result.error };
  const { status, json } = result;
  if (
    status >= 200 &&
    status < 300 &&
    typeof json?.id === "string" &&
    isCheckoutId(json.id) &&
    typeof json.checkout_url === "string"
  ) {
    return { kind: "ok", value: { id: json.id, checkoutUrl: json.checkout_url } };
  }
  return { kind: "error", message: describeFailure(status, json) };
}

/**
 * Ends a checkout nobody paid (`POST /v1/orders/{id}/cancel`), so its link
 * stops taking payments: the order was paid outside Mercado Pago, moved,
 * or cancelled, and must not be paid twice.
 *
 * - ok: ended now, or already.
 * - in_use: Mercado Pago won't end it, because a payment was made or tried
 *   there. Worth fetching, to record what happened.
 * - error: network errors, 429 and 5xx are worth retrying.
 */
export async function cancelCheckout(
  config: MercadoPagoConfig,
  checkoutId: string,
  idempotencyKey: string,
): Promise<
  { kind: "ok" } | { kind: "in_use" } | { kind: "error"; message: string; retryable: boolean }
> {
  if (!isCheckoutId(checkoutId)) {
    return { kind: "error", message: `Not a checkout id: ${checkoutId}`, retryable: false };
  }
  const result = await request(config, "POST", `/v1/orders/${checkoutId}/cancel`, {
    idempotencyKey,
  });
  if ("error" in result) return { kind: "error", message: result.error, retryable: true };
  const { status, json } = result;
  if (status >= 200 && status < 300) return { kind: "ok" };
  if (status === 409) {
    return errorCode(json) === "order_already_canceled" ? { kind: "ok" } : { kind: "in_use" };
  }
  return {
    kind: "error",
    message: describeFailure(status, json),
    retryable: status === 429 || status >= 500,
  };
}

/** Mercado Pago's answers for a payment that is returned, or on its way back. */
const REFUND_DONE_CODES = ["order_already_refunded", "order_refund_already_in_process"];

/**
 * Returns a checkout's whole payment to the customer
 * (`POST /v1/orders/{id}/refund`). No body: a body asks for a partial
 * refund. Mercado Pago takes refunds up to 180 days after the payment, out
 * of the account's available balance, and not with test credentials.
 *
 * - ok: returned now, or already, or a return is under way. What the
 *   checkout says afterwards (`fetchCheckout`) is what counts.
 * - error: network errors, 429 and 5xx are worth retrying, with the same
 *   idempotency key so a request that did arrive isn't made twice.
 *
 * See https://www.mercadopago.com.ar/developers/es/docs/checkout-pro-orders/refunds-cancellations
 */
export async function refundCheckout(
  config: MercadoPagoConfig,
  checkoutId: string,
  idempotencyKey: string,
): Promise<{ kind: "ok" } | { kind: "error"; message: string; retryable: boolean }> {
  if (!isCheckoutId(checkoutId)) {
    return { kind: "error", message: `Not a checkout id: ${checkoutId}`, retryable: false };
  }
  const result = await request(config, "POST", `/v1/orders/${checkoutId}/refund`, {
    idempotencyKey,
  });
  if ("error" in result) return { kind: "error", message: result.error, retryable: true };
  const { status, json } = result;
  if (status >= 200 && status < 300) return { kind: "ok" };
  if (REFUND_DONE_CODES.includes(errorCode(json) ?? "")) return { kind: "ok" };
  return {
    kind: "error",
    message: describeFailure(status, json),
    retryable: status === 429 || status >= 500,
  };
}

export type FetchedCheckout = MercadoPagoCheckout & { externalReference?: string };

/** `2026-12-01T01:58:51.498Z`, with any number of decimals, in ms; 0 if unreadable. */
function parseDate(value: unknown): number {
  if (typeof value !== "string") return 0;
  // Mercado Pago writes from two decimals to nine; the standard takes three.
  const ms = Date.parse(value.replace(/\.(\d+)/, (_, digits: string) => `.${digits.padEnd(3, "0").slice(0, 3)}`));
  return Number.isFinite(ms) ? ms : 0;
}

export async function fetchCheckout(
  config: MercadoPagoConfig,
  checkoutId: string,
): Promise<ApiResult<FetchedCheckout>> {
  if (!isCheckoutId(checkoutId)) return { kind: "not_found" };
  const result = await request(config, "GET", `/v1/orders/${checkoutId}`);
  if ("error" in result) return { kind: "error", message: result.error };
  const { status, json } = result;
  if (status === 404) return { kind: "not_found" };
  if (status < 200 || status >= 300 || typeof json?.id !== "string") {
    return { kind: "error", message: describeFailure(status, json) };
  }
  return {
    kind: "ok",
    value: {
      id: json.id,
      status: String(json.status),
      statusDetail: typeof json.status_detail === "string" ? json.status_detail : undefined,
      amount: Number(json.total_amount),
      currency: String(json.currency),
      lastUpdated: parseDate(json.last_updated_date ?? json.created_date),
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
 * `data.id` comes from the URL's query and is lowercased (checkout ids are
 * uppercase); a value that is missing leaves its part out. The secret is the one Mercado Pago shows next
 * to the webhook configured in "Tus integraciones".
 * See https://www.mercadopago.com.ar/developers/es/docs/checkout-pro-orders/notifications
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
