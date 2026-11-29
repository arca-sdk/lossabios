import { afterEach, describe, expect, it, vi } from "vitest";
import {
  expirePreference,
  isPaymentId,
  mercadoPagoDate,
  orderPageUrl,
  preferenceRequest,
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

  it("lowercases alphanumeric ids and leaves out missing parts", async () => {
    const header = await signMercadoPagoNotification({
      dataId: "abc",
      requestId: null,
      ts: "1",
      secret: SECRET,
    });
    expect(
      await verifyMercadoPagoSignature({ header, requestId: null, dataId: "ABC", secret: SECRET }),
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

describe("preferenceRequest", () => {
  const nowMs = Date.UTC(2026, 10, 27, 22, 0);
  const expiresAtMs = Date.UTC(2026, 11, 24, 23, 0);
  const order = {
    id: "k57abc",
    lines: [
      { combo: "sushi" as const, vegan: true, quantity: 2 },
      { combo: "chino" as const, vegan: false, quantity: 1, dessert: "frutas" as const },
    ],
  };

  it("charges each row at its price and points back to the order", () => {
    const pageUrl = orderPageUrl("https://lossabios.com.ar", "tok");
    const body = preferenceRequest(order, { pageUrl, nowMs, expiresAtMs });
    expect(body.items).toEqual([
      {
        id: "sushi-vegano",
        title: "Menú navideño de sushi (versión vegana)",
        quantity: 2,
        unit_price: 75_000,
        currency_id: "ARS",
      },
      {
        id: "chino",
        title: "Menú navideño chino (postre: ensalada de frutas)",
        quantity: 1,
        unit_price: 250_000,
        currency_id: "ARS",
      },
    ]);
    expect(body.external_reference).toBe("k57abc");
    expect(body).toMatchObject({
      back_urls: {
        success: "https://lossabios.com.ar/navidad/pedido/tok",
        failure: "https://lossabios.com.ar/navidad/pedido/tok",
        pending: "https://lossabios.com.ar/navidad/pedido/tok",
      },
      auto_return: "approved",
      payment_methods: { excluded_payment_types: [{ id: "ticket" }] },
      expires: true,
      expiration_date_from: "2026-11-27T19:00:00.000-03:00",
      expiration_date_to: "2026-12-24T20:00:00.000-03:00",
    });
    expect(body.statement_descriptor.length).toBeLessThanOrEqual(13);
  });

  it("leaves out the way back to a local dev server, which Mercado Pago drops", () => {
    const body = preferenceRequest(order, {
      pageUrl: "http://localhost:3000/navidad/pedido/tok",
      nowMs,
      expiresAtMs,
    });
    expect(body).not.toHaveProperty("back_urls");
    expect(body).not.toHaveProperty("auto_return");
  });
});

describe("helpers", () => {
  it("writes dates in Argentina time", () => {
    expect(mercadoPagoDate(Date.UTC(2026, 11, 25, 1, 30))).toBe("2026-12-24T22:30:00.000-03:00");
  });

  it("only takes numeric payment ids", () => {
    expect(isPaymentId("1316423321")).toBe(true);
    expect(isPaymentId("")).toBe(false);
    expect(isPaymentId("12/../users")).toBe(false);
    expect(isPaymentId("null")).toBe(false);
  });
});

describe("expirePreference", () => {
  const config = { accessToken: "TEST-token", siteUrl: "https://lossabios.com.ar" };
  const nowMs = Date.UTC(2026, 11, 1, 15, 0);

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("moves the checkout's end to now", async () => {
    const fetchMock = vi.fn(async (..._args: unknown[]) => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await expirePreference(config, "123-abc", nowMs)).toEqual({ kind: "ok" });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.mercadopago.com/checkout/preferences/123-abc");
    expect(init.method).toBe("PUT");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer TEST-token");
    expect(JSON.parse(String(init.body))).toEqual({
      expires: true,
      expiration_date_to: "2026-12-01T12:00:00.000-03:00",
    });
  });

  it("retries only what can be retried", async () => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 503 }));
    expect(await expirePreference(config, "1", nowMs)).toMatchObject({ retryable: true });
    vi.stubGlobal("fetch", async () => new Response('{"message":"not found"}', { status: 404 }));
    expect(await expirePreference(config, "1", nowMs)).toMatchObject({
      kind: "error",
      retryable: false,
      message: "Mercado Pago answered 404: not found",
    });
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("fetch failed");
    });
    expect(await expirePreference(config, "1", nowMs)).toMatchObject({ retryable: true });
  });
});
