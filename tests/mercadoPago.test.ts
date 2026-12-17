import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cancelCheckout,
  checkoutDuration,
  checkoutRequest,
  createCheckout,
  fetchCheckout,
  orderPageUrl,
  refundCheckout,
  signMercadoPagoNotification,
  verifyMercadoPagoSignature,
} from "../convex/lib/mercadoPago";

const SECRET = "test-secret";

describe("verifyMercadoPagoSignature", () => {
  const request = { dataId: "123456", requestId: "req-1", ts: "1742505638683" };

  it("accepts what Mercado Pago signs", async () => {
    const header = await signMercadoPagoNotification({ ...request, secret: SECRET });
    expect(
      await verifyMercadoPagoSignature({ header, requestId: "req-1", dataId: "123456", secret: SECRET }),
    ).toBe(true);
  });

  it("signs the manifest Mercado Pago documents", async () => {
    // HMAC-SHA256("test-secret", "id:123456;request-id:req-1;ts:1742505638683;")
    const header = await signMercadoPagoNotification({ ...request, secret: SECRET });
    const { createHmac } = await import("node:crypto");
    const expected = createHmac("sha256", SECRET)
      .update("id:123456;request-id:req-1;ts:1742505638683;")
      .digest("hex");
    expect(header).toBe(`ts=1742505638683,v1=${expected}`);
  });

  it("lowercases checkout ids, as Mercado Pago signs them, and leaves out missing parts", async () => {
    const { createHmac } = await import("node:crypto");
    const v1 = createHmac("sha256", SECRET)
      .update("id:ord01jq4s4ky8hwq6na5pxb65b3d3;ts:1;")
      .digest("hex");
    expect(
      await verifyMercadoPagoSignature({
        header: `ts=1,v1=${v1}`,
        requestId: null,
        dataId: "ORD01JQ4S4KY8HWQ6NA5PXB65B3D3",
        secret: SECRET,
      }),
    ).toBe(true);
  });

  it("refuses another id, request, secret or a broken header", async () => {
    const header = await signMercadoPagoNotification({ ...request, secret: SECRET });
    const check = (overrides: Partial<Parameters<typeof verifyMercadoPagoSignature>[0]>) =>
      verifyMercadoPagoSignature({
        header,
        requestId: "req-1",
        dataId: "123456",
        secret: SECRET,
        ...overrides,
      });
    expect(await check({ dataId: "123457" })).toBe(false);
    expect(await check({ requestId: "req-2" })).toBe(false);
    expect(await check({ secret: "other" })).toBe(false);
    expect(await check({ header: null })).toBe(false);
    expect(await check({ header: "ts=1742505638683" })).toBe(false);
    expect(await check({ header: header.replace("ts=1742505638683", "ts=1742505638684") })).toBe(
      false,
    );
  });
});

const CHECKOUT_ID = "ORD01J49MMW3SSBK5PSV3DFR32959";
const config = { accessToken: "APP_USR-token", siteUrl: "https://lossabios.com.ar" };

/** Stubs `fetch` with one answer and returns the calls made. */
function answer(status: number, body: unknown) {
  const fetchMock = vi.fn(
    async (..._args: unknown[]) => new Response(JSON.stringify(body), { status }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function sent(fetchMock: ReturnType<typeof answer>) {
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  return {
    url,
    method: init.method,
    headers: init.headers as Record<string, string>,
    body: init.body === undefined ? undefined : JSON.parse(String(init.body)),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("checkoutRequest", () => {
  const nowMs = Date.UTC(2026, 10, 27, 22, 0);
  const expiresAtMs = Date.UTC(2026, 11, 24, 23, 30);
  const order = {
    id: "k57abc",
    lines: [
      { combo: "sushi" as const, vegan: true, quantity: 2 },
      { combo: "chino" as const, vegan: false, quantity: 1 },
    ],
  };

  it("charges each row at its price and points back to the order", () => {
    const pageUrl = orderPageUrl("https://lossabios.com.ar", "tok");
    const body = checkoutRequest(order, { pageUrl, nowMs, expiresAtMs });
    expect(body).toEqual({
      type: "online",
      processing_mode: "manual",
      total_amount: "400000.00",
      external_reference: "k57abc",
      expiration_time: "P27DT1H30M",
      items: [
        {
          external_code: "sushi-vegano",
          title: "Menú navideño de sushi (versión vegana)",
          quantity: 2,
          unit_price: "75000.00",
        },
        {
          external_code: "chino",
          title: "Menú navideño taiwanés",
          quantity: 1,
          unit_price: "250000.00",
        },
      ],
      config: {
        statement_descriptor: "LOS SABIOS",
        payment_method: { not_allowed_types: ["ticket"] },
        online: {
          success_url: "https://lossabios.com.ar/navidad/pedido/tok",
          pending_url: "https://lossabios.com.ar/navidad/pedido/tok",
          failure_url: "https://lossabios.com.ar/navidad/pedido/tok",
          auto_return: "approved",
        },
      },
    });
  });

  it("totals what the items add up to, which Mercado Pago checks", () => {
    const body = checkoutRequest(order, { pageUrl: "https://x", nowMs, expiresAtMs });
    const sum = body.items.reduce((total, item) => total + Number(item.unit_price) * item.quantity, 0);
    expect(Number(body.total_amount)).toBe(sum);
  });
});

describe("checkoutDuration", () => {
  const MINUTE = 60_000;

  it("writes ISO 8601 durations, without the parts that are zero", () => {
    expect(checkoutDuration(9 * MINUTE)).toBe("PT9M");
    expect(checkoutDuration(2 * 60 * MINUTE)).toBe("PT2H");
    expect(checkoutDuration(24 * 60 * MINUTE)).toBe("P1D");
    expect(checkoutDuration((3 * 24 * 60 + 30) * MINUTE)).toBe("P3DT30M");
    expect(checkoutDuration((20 * 24 * 60 + 5 * 60 + 30) * MINUTE)).toBe("P20DT5H30M");
  });

  it("rounds down to the minute, and never to nothing", () => {
    expect(checkoutDuration(10 * MINUTE + 59_999)).toBe("PT10M");
    expect(checkoutDuration(1)).toBe("PT1M");
  });
});

describe("createCheckout", () => {
  const body = checkoutRequest(
    { id: "k57abc", lines: [{ combo: "sushi", vegan: false, quantity: 1 }] },
    { pageUrl: "https://x", nowMs: 0, expiresAtMs: 3_600_000 },
  );

  it("posts the order with its idempotency key and returns where to pay", async () => {
    const fetchMock = answer(201, {
      id: "ORDTST01M8QN70AW0FHCMN89C739SJGS",
      status: "created",
      checkout_url: "https://www.mercadopago.com.ar/checkout/v1/redirect?order_id=ORDTST01",
    });
    expect(await createCheckout(config, body, "key-1")).toEqual({
      kind: "ok",
      value: {
        id: "ORDTST01M8QN70AW0FHCMN89C739SJGS",
        checkoutUrl: "https://www.mercadopago.com.ar/checkout/v1/redirect?order_id=ORDTST01",
      },
    });
    const request = sent(fetchMock);
    expect(request.url).toBe("https://api.mercadopago.com/v1/orders");
    expect(request.method).toBe("POST");
    expect(request.headers.Authorization).toBe("Bearer APP_USR-token");
    expect(request.headers["X-Idempotency-Key"]).toBe("key-1");
    expect(request.body).toEqual(body);
  });

  it("requires a checkout id and a link before sending a customer to pay", async () => {
    answer(201, { id: "not-a-checkout", checkout_url: "https://example.test/pay" });
    expect(await createCheckout(config, body, "key-1")).toMatchObject({ kind: "error" });
    answer(201, { id: CHECKOUT_ID, checkout_url: "" });
    expect(await createCheckout(config, body, "key-1")).toMatchObject({ kind: "error" });
  });

  it("reports Mercado Pago's error", async () => {
    answer(400, { errors: [{ code: "property_value", message: "invalid total_amount" }] });
    expect(await createCheckout(config, body, "key-1")).toEqual({
      kind: "error",
      message: "Mercado Pago answered 400: property_value: invalid total_amount",
    });
  });
});

describe("fetchCheckout", () => {
  it("reads what the order keeps", async () => {
    const fetchMock = answer(200, {
      id: CHECKOUT_ID,
      status: "processed",
      status_detail: "accredited",
      total_amount: "150000.00",
      total_paid_amount: "150000.00",
      currency: "ARS",
      external_reference: "k57abc",
      created_date: "2026-12-01T01:58:51.498Z",
      // Two decimals, as Mercado Pago sometimes writes them.
      last_updated_date: "2026-12-01T01:59:30.64Z",
    });
    expect(await fetchCheckout(config, CHECKOUT_ID)).toEqual({
      kind: "ok",
      value: {
        id: CHECKOUT_ID,
        status: "processed",
        statusDetail: "accredited",
        amount: 150_000,
        currency: "ARS",
        lastUpdated: Date.UTC(2026, 11, 1, 1, 59, 30, 640),
        externalReference: "k57abc",
      },
    });
    expect(sent(fetchMock).url).toBe(`https://api.mercadopago.com/v1/orders/${CHECKOUT_ID}`);
  });

  it("reads nanosecond dates, and a checkout nobody touched", async () => {
    answer(200, {
      id: CHECKOUT_ID,
      status: "created",
      total_amount: "75000.00",
      currency: "ARS",
      created_date: "2024-08-26T13:06:51.045317772Z",
    });
    expect(await fetchCheckout(config, CHECKOUT_ID)).toMatchObject({
      value: { status: "created", lastUpdated: Date.UTC(2024, 7, 26, 13, 6, 51, 45) },
    });
  });

  it("keeps malformed amounts and mismatched checkouts out of order updates", async () => {
    const checkout = { id: CHECKOUT_ID, status: "processed", currency: "ARS", total_amount: "75000" };
    for (const response of [
      { ...checkout, total_amount: "NaN" },
      { ...checkout, total_amount: null },
      { ...checkout, id: "ORD1234567890" },
    ]) {
      answer(200, response);
      expect(await fetchCheckout(config, CHECKOUT_ID)).toMatchObject({ kind: "error" });
    }
  });

  it("never asks for something that isn't a checkout id", async () => {
    const fetchMock = answer(200, {});
    expect(await fetchCheckout(config, "12/../users")).toEqual({ kind: "not_found" });
    expect(await fetchCheckout(config, "1316423321")).toEqual({ kind: "not_found" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("tells a missing checkout from a failure", async () => {
    answer(404, { errors: [{ code: "order_not_found", message: "Order not found." }] });
    expect(await fetchCheckout(config, CHECKOUT_ID)).toEqual({ kind: "not_found" });
    answer(500, { errors: [{ code: "internal_error" }] });
    expect(await fetchCheckout(config, CHECKOUT_ID)).toMatchObject({ kind: "error" });
  });
});

describe("cancelCheckout", () => {
  it("cancels the order at Mercado Pago", async () => {
    const fetchMock = answer(200, { id: CHECKOUT_ID, status: "canceled" });
    expect(await cancelCheckout(config, CHECKOUT_ID, "key-2")).toEqual({ kind: "ok" });
    const request = sent(fetchMock);
    expect(request.url).toBe(`https://api.mercadopago.com/v1/orders/${CHECKOUT_ID}/cancel`);
    expect(request.method).toBe("POST");
    expect(request.headers["X-Idempotency-Key"]).toBe("key-2");
    expect(request.body).toBeUndefined();
  });

  it("takes one already cancelled as done", async () => {
    answer(409, { errors: [{ code: "order_already_canceled" }] });
    expect(await cancelCheckout(config, CHECKOUT_ID, "k")).toEqual({ kind: "ok" });
  });

  it("says when a payment was made or tried there", async () => {
    answer(409, { errors: [{ code: "cannot_cancel_order" }] });
    expect(await cancelCheckout(config, CHECKOUT_ID, "k")).toEqual({ kind: "in_use" });
  });

  it("retries only what can be retried", async () => {
    answer(503, {});
    expect(await cancelCheckout(config, CHECKOUT_ID, "k")).toMatchObject({ retryable: true });
    answer(429, { errors: [{ code: "too_many_requests" }] });
    expect(await cancelCheckout(config, CHECKOUT_ID, "k")).toMatchObject({ retryable: true });
    answer(404, { errors: [{ code: "order_not_found", message: "Order not found." }] });
    expect(await cancelCheckout(config, CHECKOUT_ID, "k")).toEqual({
      kind: "error",
      retryable: false,
      message: "Mercado Pago answered 404: order_not_found: Order not found.",
    });
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("fetch failed");
    });
    expect(await cancelCheckout(config, CHECKOUT_ID, "k")).toMatchObject({ retryable: true });
    expect(await cancelCheckout(config, "123-abc", "k")).toMatchObject({ retryable: false });
  });
});

describe("refundCheckout", () => {
  it("asks Mercado Pago for the whole payment back, with no body", async () => {
    const fetchMock = answer(201, { id: CHECKOUT_ID, status: "refunded", status_detail: "refunded" });
    expect(await refundCheckout(config, CHECKOUT_ID, "refund-key")).toEqual({ kind: "ok" });
    const request = sent(fetchMock);
    expect(request.url).toBe(`https://api.mercadopago.com/v1/orders/${CHECKOUT_ID}/refund`);
    expect(request.method).toBe("POST");
    expect(request.headers["X-Idempotency-Key"]).toBe("refund-key");
    // A body would ask for a partial refund.
    expect(request.body).toBeUndefined();
  });

  it("takes a payment already returned, or on its way back, as done", async () => {
    answer(409, { errors: [{ code: "order_already_refunded" }] });
    expect(await refundCheckout(config, CHECKOUT_ID, "k")).toEqual({ kind: "ok" });
    answer(400, { errors: [{ code: "order_refund_already_in_process" }] });
    expect(await refundCheckout(config, CHECKOUT_ID, "k")).toEqual({ kind: "ok" });
  });

  it("says why Mercado Pago refused, and retries only what can be retried", async () => {
    answer(409, { errors: [{ code: "cannot_refund_order", message: "Order cannot be refunded." }] });
    expect(await refundCheckout(config, CHECKOUT_ID, "k")).toEqual({
      kind: "error",
      retryable: false,
      message: "Mercado Pago answered 409: cannot_refund_order: Order cannot be refunded.",
    });
    // Test credentials can't refund.
    answer(401, { errors: [{ code: "invalid_credentials" }] });
    expect(await refundCheckout(config, CHECKOUT_ID, "k")).toMatchObject({ retryable: false });
    answer(500, { errors: [{ code: "internal_error" }] });
    expect(await refundCheckout(config, CHECKOUT_ID, "k")).toMatchObject({ retryable: true });
    answer(429, { errors: [{ code: "too_many_requests" }] });
    expect(await refundCheckout(config, CHECKOUT_ID, "k")).toMatchObject({ retryable: true });
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("fetch failed");
    });
    expect(await refundCheckout(config, CHECKOUT_ID, "k")).toMatchObject({ retryable: true });
    expect(await refundCheckout(config, "123-abc", "k")).toMatchObject({ retryable: false });
  });
});
