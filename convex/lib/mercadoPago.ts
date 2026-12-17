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
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as HttpClient from "./httpClient";
import { findCombo, lineName, type OrderLine } from "./christmasMenu";
import { isCheckoutId, type MercadoPagoCheckout } from "./christmasPayments";
import { bytesToHex, encoder, hexToBytes, hmacKey } from "./hmac";

/** Convex exposes deployment env vars on `process.env`, without Node's types. */
declare const process: { env: Record<string, string | undefined> };

const API_URL = "https://api.mercadopago.com";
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

const optionalText = Schema.optional(Schema.NullOr(Schema.String));

/** The Orders API answers errors as `{ errors: [{ code, message }] }`. */
const decodeFailure = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      errors: Schema.optional(
        Schema.Array(Schema.Struct({ code: optionalText, message: optionalText })),
      ),
      message: optionalText,
      error: optionalText,
    }),
  ),
);

class MercadoPagoError extends Schema.TaggedError<MercadoPagoError>()("MercadoPagoError", {
  message: Schema.String,
  status: Schema.optional(Schema.Number),
  code: Schema.optional(Schema.String),
  cause: Schema.optional(Schema.Defect()),
}) {
  get retryable() {
    return this.status === undefined || this.status === 429 || this.status >= 500;
  }
}

function rejected(status: number, text: string) {
  const body = Option.getOrUndefined(decodeFailure(text));
  const first = body?.errors?.[0];
  const detail =
    [first?.code, first?.message].filter(Boolean).join(": ") || body?.message || body?.error;
  return new MercadoPagoError({
    status,
    code: first?.code ?? undefined,
    message: `Mercado Pago answered ${status}${detail ? `: ${detail}` : ""}`,
  });
}

const request = Effect.fn("MercadoPago.request")(function* (
  config: MercadoPagoConfig,
  path: string,
  write?: { idempotencyKey: string; body?: unknown },
) {
  const method = write ? "POST" : "GET";
  const response = yield* HttpClient.request(`${API_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${config.accessToken}`,
      // Reusing the key on a retry returns the original result.
      ...(write ? { "X-Idempotency-Key": write.idempotencyKey } : {}),
      ...(write?.body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: write?.body === undefined ? undefined : JSON.stringify(write.body),
  }).pipe(
    Effect.mapError(
      (cause) =>
        new MercadoPagoError({
          cause,
          message: `Mercado Pago ${method} ${path} did not answer: ${HttpClient.errorMessage(cause.cause)}`,
        }),
    ),
  );
  if (!response.ok) return yield* Effect.fail(rejected(response.status, response.text));
  return response;
});

const Created = Schema.Struct({
  id: Schema.String.check(Schema.makeFilter(isCheckoutId)),
  checkout_url: Schema.NonEmptyString,
});
const Checkout = Schema.Struct({
  id: Schema.String,
  status: Schema.String,
  status_detail: optionalText,
  total_amount: Schema.Union([Schema.NumberFromString, Schema.Number]).check(Schema.isFinite()),
  currency: Schema.String,
  last_updated_date: optionalText,
  created_date: optionalText,
  external_reference: optionalText,
});

/** Never pass malformed checkout data on to the payment mutations. */
function decodeCheckout<S extends typeof Created | typeof Checkout>(schema: S) {
  const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(schema));
  return ({ text, status }: { text: string; status: number }) =>
    decode(text).pipe(
      Effect.mapError(
        (cause) =>
          new MercadoPagoError({
            status,
            message: `Mercado Pago answered ${status} with an invalid checkout`,
            cause,
          }),
      ),
    );
}

export function createCheckout(
  config: MercadoPagoConfig,
  body: ReturnType<typeof checkoutRequest>,
  idempotencyKey: string,
): Promise<ApiResult<{ id: string; checkoutUrl: string }>> {
  return request(config, "/v1/orders", { idempotencyKey, body }).pipe(
    Effect.flatMap(decodeCheckout(Created)),
    Effect.match({
      onFailure: ({ message }) => ({ kind: "error", message }) as const,
      onSuccess: ({ id, checkout_url }) => ({
        kind: "ok" as const,
        value: { id, checkoutUrl: checkout_url },
      }),
    }),
    Effect.runPromise,
  );
}

type WriteError = { kind: "error"; message: string; retryable: boolean };

function writeError({ message, retryable }: MercadoPagoError): WriteError {
  return { kind: "error", message, retryable };
}

function invalidId(checkoutId: string): WriteError {
  return { kind: "error", message: `Not a checkout id: ${checkoutId}`, retryable: false };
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
): Promise<{ kind: "ok" } | { kind: "in_use" } | WriteError> {
  if (!isCheckoutId(checkoutId)) return invalidId(checkoutId);
  return request(config, `/v1/orders/${checkoutId}/cancel`, { idempotencyKey }).pipe(
    Effect.match({
      onSuccess: () => ({ kind: "ok" }) as const,
      onFailure: (error) => {
        if (error.status !== 409) return writeError(error);
        return error.code === "order_already_canceled"
          ? ({ kind: "ok" } as const)
          : ({ kind: "in_use" } as const);
      },
    }),
    Effect.runPromise,
  );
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
): Promise<{ kind: "ok" } | WriteError> {
  if (!isCheckoutId(checkoutId)) return invalidId(checkoutId);
  return request(config, `/v1/orders/${checkoutId}/refund`, { idempotencyKey }).pipe(
    Effect.match({
      onSuccess: () => ({ kind: "ok" }) as const,
      onFailure: (error) =>
        REFUND_DONE_CODES.includes(error.code ?? "")
          ? ({ kind: "ok" } as const)
          : writeError(error),
    }),
    Effect.runPromise,
  );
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
  return request(config, `/v1/orders/${checkoutId}`).pipe(
    Effect.flatMap(decodeCheckout(Checkout)),
    Effect.match({
      onFailure: ({ status, message }): ApiResult<FetchedCheckout> =>
        status === 404 ? { kind: "not_found" } : { kind: "error", message },
      onSuccess: (checkout): ApiResult<FetchedCheckout> => {
        if (checkout.id !== checkoutId) {
          return { kind: "error", message: "Mercado Pago returned a different checkout id" };
        }
        return {
          kind: "ok",
          value: {
            id: checkout.id,
            status: checkout.status,
            statusDetail: checkout.status_detail ?? undefined,
            amount: checkout.total_amount,
            currency: checkout.currency,
            lastUpdated: parseDate(checkout.last_updated_date ?? checkout.created_date),
            externalReference: checkout.external_reference ?? undefined,
          },
        };
      },
    }),
    Effect.runPromise,
  );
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
