import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CONFIRMATION_TEMPLATE_BODY,
  CONFIRMATION_TEMPLATE_COMPONENTS,
  CONFIRMATION_TEMPLATE_EXAMPLE,
  confirmationParameters,
} from "../convex/lib/confirmationTemplate";
import { mergeWhatsappStatus } from "../convex/lib/whatsappStatus";
import { signYCloudPayload, verifyYCloudSignature } from "../convex/lib/ycloudSignature";
import { readYCloudConfig, sendTemplateMessage, ycloudRequest } from "../convex/lib/ycloud";

describe("mergeWhatsappStatus", () => {
  it("only moves forward", () => {
    expect(mergeWhatsappStatus("queued", "accepted")).toBe("accepted");
    expect(mergeWhatsappStatus("accepted", "delivered")).toBe("delivered");
    expect(mergeWhatsappStatus("delivered", "sent")).toBe("delivered");
    expect(mergeWhatsappStatus("read", "delivered")).toBe("read");
  });

  it("keeps what a webhook reported when a retry is queued", () => {
    expect(mergeWhatsappStatus("queued", "queued")).toBe("queued");
    expect(mergeWhatsappStatus("accepted", "queued")).toBe("accepted");
    expect(mergeWhatsappStatus("delivered", "queued")).toBe("delivered");
    expect(mergeWhatsappStatus("failed", "queued")).toBe("failed");
  });

  it("lets failed override pending states but not delivery", () => {
    expect(mergeWhatsappStatus("sent", "failed")).toBe("failed");
    expect(mergeWhatsappStatus("accepted", "failed")).toBe("failed");
    expect(mergeWhatsappStatus("delivered", "failed")).toBe("delivered");
    expect(mergeWhatsappStatus("failed", "sent")).toBe("failed");
    expect(mergeWhatsappStatus("failed", "delivered")).toBe("delivered");
  });
});

describe("YCloud webhook signature", () => {
  const secret = "whsec_test";
  const body = new TextEncoder().encode('{"id":"evt_1","type":"whatsapp.message.updated"}');
  const now = Date.UTC(2026, 9, 18, 12, 0, 0);
  const t = Math.floor(now / 1000);

  it("accepts a valid signature", async () => {
    const header = await signYCloudPayload(body, secret, t);
    expect(header).toMatch(/^t=\d+,s=[0-9a-f]{64}$/);
    expect(await verifyYCloudSignature(body, header, secret, now)).toBe(true);
  });

  it("matches YCloud's documented algorithm", async () => {
    // HMAC-SHA256("whsec_test", "<t>.<body>") computed with Node's crypto.
    const { createHmac } = await import("node:crypto");
    const expected = createHmac("sha256", secret).update(`${t}.`).update(body).digest("hex");
    expect(await verifyYCloudSignature(body, `t=${t},s=${expected}`, secret, now)).toBe(true);
  });

  it("rejects a tampered body, wrong secret, stale timestamp or bad header", async () => {
    const header = await signYCloudPayload(body, secret, t);
    const tampered = new TextEncoder().encode('{"id":"evt_2","type":"whatsapp.message.updated"}');
    expect(await verifyYCloudSignature(tampered, header, secret, now)).toBe(false);
    expect(await verifyYCloudSignature(body, header, "other", now)).toBe(false);
    expect(await verifyYCloudSignature(body, header, secret, now + 301_000)).toBe(false);
    expect(await verifyYCloudSignature(body, null, secret, now)).toBe(false);
    expect(await verifyYCloudSignature(body, "garbage", secret, now)).toBe(false);
    expect(
      await verifyYCloudSignature(body, `t=${t},t=${t},s=${"0".repeat(64)}`, secret, now),
    ).toBe(false);
  });
});

describe("confirmation template", () => {
  it("has four variables in order and matching samples", () => {
    const variables = CONFIRMATION_TEMPLATE_BODY.match(/\{\{\d+\}\}/g);
    expect(variables).toEqual(["{{1}}", "{{2}}", "{{3}}", "{{4}}"]);
    expect(CONFIRMATION_TEMPLATE_EXAMPLE).toHaveLength(4);
    // Meta rejects templates that start or end with a variable.
    expect(CONFIRMATION_TEMPLATE_BODY.trim()).not.toMatch(/^\{\{|\}\}$/);
    expect(CONFIRMATION_TEMPLATE_BODY.length).toBeLessThanOrEqual(1024);
  });

  it("avoids what makes Meta read it as a one-time password", () => {
    expect(CONFIRMATION_TEMPLATE_BODY).not.toMatch(/c[oó]digo|🔑/i);
  });

  it("submits a static header and the body with samples", () => {
    expect(CONFIRMATION_TEMPLATE_COMPONENTS).toEqual([
      { type: "HEADER", format: "TEXT", text: "Reserva confirmada" },
      {
        type: "BODY",
        text: CONFIRMATION_TEMPLATE_BODY,
        example: { body_text: [CONFIRMATION_TEMPLATE_EXAMPLE] },
      },
    ]);
  });

  it("fills the parameters without newlines", () => {
    expect(
      confirmationParameters({
        name: "  María \n González ",
        date: "2026-10-24",
        time: "21:00",
        people: 6,
      }),
    ).toEqual(["María González", "sábado 24/10/2026", "21:00", "6 personas"]);
  });
});

describe("readYCloudConfig", () => {
  it("is null without an API key", () => {
    expect(readYCloudConfig({})).toBeNull();
  });

  it("defaults to the restaurant number and the confirmation template", () => {
    expect(readYCloudConfig({ YCLOUD_API_KEY: "k" })).toEqual({
      apiKey: "k",
      baseUrl: "https://api.ycloud.com/v2",
      from: "+5491128845383",
      templateName: "confirmacion_reserva",
      templateLanguage: "es_AR",
    });
  });
});

describe("sendTemplateMessage", () => {
  const config = readYCloudConfig({ YCLOUD_API_KEY: "test_key" })!;
  const message = {
    to: "+5491155551234",
    externalId: "reservation_1",
    parameters: ["Ana", "sábado 24/10/2026", "20:00", "4 personas"],
  };

  afterEach(() => vi.unstubAllGlobals());

  function stubFetch(status: number, body: unknown) {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify(body), {
          status,
          headers: { "Content-Type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  it("posts the template to YCloud's direct endpoint", async () => {
    const fetchMock = stubFetch(200, { id: "msg_1", status: "accepted" });
    const result = await sendTemplateMessage(config, message);

    expect(result).toEqual({ kind: "ok", status: 200, body: { id: "msg_1", status: "accepted" } });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.ycloud.com/v2/whatsapp/messages/sendDirectly");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["X-API-Key"]).toBe("test_key");
    expect(JSON.parse(init.body as string)).toEqual({
      from: "+5491128845383",
      to: "+5491155551234",
      type: "template",
      externalId: "reservation_1",
      template: {
        name: "confirmacion_reserva",
        language: { code: "es_AR" },
        components: [
          {
            type: "body",
            parameters: message.parameters.map((text) => ({ type: "text", text })),
          },
        ],
      },
    });
  });

  it("reports Meta's rejection without retrying", async () => {
    stubFetch(422, {
      error: {
        code: "TEMPLATE_NOT_APPROVED",
        message: "Template is not approved",
        whatsappApiError: { message: "(#132001) Template name does not exist in the translation" },
      },
    });
    const result = await sendTemplateMessage(config, message);

    expect(result.kind).toBe("error");
    if (result.kind !== "error") return;
    expect(result.retryable).toBe(false);
    expect(result.message).toContain("HTTP 422");
    expect(result.message).toContain("#132001");
  });

  it("marks throttling and server errors as retryable", async () => {
    stubFetch(429, { error: { code: "TOO_MANY_REQUESTS", message: "slow down" } });
    expect(await sendTemplateMessage(config, message)).toMatchObject({
      kind: "error",
      retryable: true,
    });
    stubFetch(503, { error: { code: "UNAVAILABLE", message: "try later" } });
    expect(await sendTemplateMessage(config, message)).toMatchObject({
      kind: "error",
      retryable: true,
    });
  });

  it("treats a network failure as retryable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    );
    expect(await sendTemplateMessage(config, message)).toMatchObject({
      kind: "network",
      retryable: true,
    });
  });

  /** A response whose headers arrive but whose body breaks off. */
  function stubBrokenBody(status: number) {
    const stream = new ReadableStream({
      start(controller) {
        controller.error(new TypeError("terminated"));
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(stream, { status })),
    );
  }

  it("counts a 2xx whose body broke off as sent, so it isn't sent twice", async () => {
    stubBrokenBody(200);
    expect(await sendTemplateMessage(config, message)).toEqual({
      kind: "ok",
      status: 200,
      body: null,
    });
  });

  it("doesn't pass off a broken 2xx body as an empty answer to other requests", async () => {
    stubBrokenBody(200);
    expect(await ycloudRequest(config, "GET", "/webhookEndpoints?limit=100")).toMatchObject({
      kind: "unreadable",
      status: 200,
    });
  });

  it("decides on the status alone when an error's body broke off", async () => {
    stubBrokenBody(503);
    expect(await sendTemplateMessage(config, message)).toMatchObject({
      kind: "error",
      status: 503,
      retryable: true,
    });
    stubBrokenBody(422);
    expect(await sendTemplateMessage(config, message)).toMatchObject({
      kind: "error",
      status: 422,
      retryable: false,
    });
  });

  it("gives up on a body that stalls", async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (_url: string, init: RequestInit) => {
          const stream = new ReadableStream({
            start(controller) {
              init.signal!.addEventListener("abort", () =>
                controller.error(new DOMException("aborted", "AbortError")),
              );
            },
          });
          return new Response(stream, { status: 503 });
        }),
      );
      const result = sendTemplateMessage(config, message);
      await vi.advanceTimersByTimeAsync(15_000);
      expect(await result).toMatchObject({ kind: "error", status: 503, retryable: true });
    } finally {
      vi.useRealTimers();
    }
  });
});
