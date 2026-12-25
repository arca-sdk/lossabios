import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CANCEL_LINK_BASE } from "../convex/lib/cancelLink";
import {
  CANCEL_BUTTON_EXAMPLE,
  CANCEL_BUTTON_URL,
  CONFIRMATION_TEMPLATE_BODY,
  CONFIRMATION_TEMPLATE_COMPONENTS,
  CONFIRMATION_TEMPLATE_EXAMPLE,
  CONFIRMATION_WITH_NOTES_TEMPLATE_BODY,
  CONFIRMATION_WITH_NOTES_TEMPLATE_COMPONENTS,
  CONFIRMATION_WITH_NOTES_TEMPLATE_EXAMPLE,
  confirmationMessage,
} from "../convex/lib/confirmationTemplate";
import { MAX_PARTY_SIZE, NAME_MAX_LENGTH, BOOKING_NOTES_MAX_LENGTH } from "../convex/lib/reservationRules";
import { deliver } from "../convex/lib/whatsappDelivery";
import { mergeWhatsappStatus, whatsappFailureReason } from "../convex/lib/whatsappStatus";
import { signYCloudPayload, verifyYCloudSignature } from "../convex/lib/ycloudSignature";
import {
  decodeMessageUpdate,
  readSending,
  readYCloudConfig,
  sendTemplateMessage,
  ycloudRequest,
} from "../convex/lib/ycloud";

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

describe("YCloud delivery updates", () => {
  const type = "whatsapp.message.updated";

  it.each(["1304970 · Another error", "131026 · Reference 130497", undefined])(
    "keeps unrelated delivery errors generic (%s)",
    (error) => expect(whatsappFailureReason({ status: "failed", error })).toBeUndefined(),
  );

  it("keeps valid delivery details even if an optional field can't be read", () => {
    const update = decodeMessageUpdate({
      type,
      whatsappMessage: { id: "m1", status: "failed", errorCode: 42, externalId: 123, extra: "x" },
    });
    expect(Option.getOrNull(update)?.whatsappMessage).toEqual({
      id: "m1", status: "failed", errorCode: 42,
    });
  });

  it("ignores other events and messages without a string id and status", () => {
    const whatsappMessage = { id: "m1", status: "sent" };
    expect(Option.isNone(decodeMessageUpdate({ type: "other", whatsappMessage }))).toBe(true);
    expect(Option.isNone(decodeMessageUpdate({ type, whatsappMessage: { status: "sent" } }))).toBe(true);
    expect(Option.isNone(decodeMessageUpdate({ type, whatsappMessage: { id: "m1", status: 1 } }))).toBe(true);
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

/** The message as the customer reads it. */
function fill(body: string, parameters: string[]): string {
  return body.replace(/\{\{(\d+)\}\}/g, (_, n) => parameters[Number(n) - 1]);
}

describe("confirmation templates", () => {
  const templates = [
    {
      body: CONFIRMATION_TEMPLATE_BODY,
      example: CONFIRMATION_TEMPLATE_EXAMPLE,
      components: CONFIRMATION_TEMPLATE_COMPONENTS,
      variables: ["{{1}}", "{{2}}", "{{3}}", "{{4}}"],
    },
    {
      body: CONFIRMATION_WITH_NOTES_TEMPLATE_BODY,
      example: CONFIRMATION_WITH_NOTES_TEMPLATE_EXAMPLE,
      components: CONFIRMATION_WITH_NOTES_TEMPLATE_COMPONENTS,
      variables: ["{{1}}", "{{2}}", "{{3}}", "{{4}}", "{{5}}"],
    },
  ];

  it("have their variables in order and matching samples", () => {
    for (const { body, example, variables } of templates) {
      expect(body.match(/\{\{\d+\}\}/g)).toEqual(variables);
      expect(example).toHaveLength(variables.length);
      // Meta rejects templates that start or end with a variable.
      expect(body.trim()).not.toMatch(/^\{\{|\}\}$/);
      expect(body.length).toBeLessThanOrEqual(1024);
    }
  });

  it("keep the text submitted for bookings without notes", () => {
    // Once approved, changing it needs a new template name (see
    // confirmationTemplate.ts).
    expect(CONFIRMATION_TEMPLATE_BODY).toBe(
      [
        "Hola {{1}}, gracias por reservar en Los Sabios. Tu reserva está confirmada.",
        "",
        "Fecha: {{2}}",
        "Hora: {{3}} hs",
        "Personas: {{4}}",
        "",
        "Te guardamos la mesa hasta 15 minutos después del horario reservado. Si no podés venir, cancelá la reserva con el botón de abajo. Para cambiar algo, respondé a este mensaje.",
      ].join("\n"),
    );
  });

  it("repeat the notes under the booking details", () => {
    expect(CONFIRMATION_WITH_NOTES_TEMPLATE_BODY).toBe(
      CONFIRMATION_TEMPLATE_BODY.replace("Personas: {{4}}", "Personas: {{4}}\nNotas: {{5}}"),
    );
  });

  it("avoid what makes Meta read them as a one-time password", () => {
    for (const { body } of templates) expect(body).not.toMatch(/c[oó]digo|🔑/i);
  });

  it("submit a static header, the body with samples and the cancel button", () => {
    for (const { body, example, components } of templates) {
      expect(components).toEqual([
        { type: "HEADER", format: "TEXT", text: "Reserva confirmada" },
        { type: "BODY", text: body, example: { body_text: [example] } },
        {
          type: "BUTTONS",
          buttons: [
            {
              type: "URL",
              text: "Cancelar reserva",
              url: "https://lossabios.com.ar/reserva/cancelar/{{1}}",
              example: [CANCEL_BUTTON_EXAMPLE],
            },
          ],
        },
      ]);
    }
  });

  it("link the button to the cancel page, with the token at the end", () => {
    // Meta only allows the button's variable at the end of the URL.
    expect(CANCEL_BUTTON_URL).toBe(`${CANCEL_LINK_BASE}{{1}}`);
    expect(CANCEL_LINK_BASE).toMatch(/^https:\/\/lossabios\.com\.ar\/reserva\/cancelar\/$/);
    expect(CANCEL_BUTTON_EXAMPLE.slice(CANCEL_LINK_BASE.length)).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
});

describe("confirmationMessage", () => {
  const booking = { name: "María", date: "2026-10-24", time: "21:00", people: 6 };

  it("uses the template without notes when there are none", () => {
    const expected = {
      withNotes: false,
      parameters: ["María", "sábado 24/10/2026", "21:00", "6 personas"],
    };
    expect(confirmationMessage(booking)).toEqual(expected);
    expect(confirmationMessage({ ...booking, notes: " \n\t " })).toEqual(expected);
  });

  it("leaves out the notes of a booking the staff added", () => {
    expect(
      confirmationMessage({ ...booking, notes: "Cliente habitual, mesa 4", addedBy: "user_1" }),
    ).toEqual({
      withNotes: false,
      parameters: ["María", "sábado 24/10/2026", "21:00", "6 personas"],
    });
  });

  it("keeps staff edits out of queued customer confirmations", () => {
    expect(confirmationMessage({ ...booking, notes: "Solo equipo", notesEditedByStaff: true }))
      .toEqual(confirmationMessage(booking));
  });

  it("fills the parameters without newlines", () => {
    expect(confirmationMessage({ ...booking, name: "  María \n González " }).parameters).toEqual([
      "María González",
      "sábado 24/10/2026",
      "21:00",
      "6 personas",
    ]);
  });

  it("adds the notes on one line", () => {
    expect(
      confirmationMessage({
        ...booking,
        notes: "Es un cumpleaños\r\n\r\nUna silla   para bebé,\tgracias ",
      }),
    ).toEqual({
      withNotes: true,
      parameters: [
        "María",
        "sábado 24/10/2026",
        "21:00",
        "6 personas",
        "Es un cumpleaños · Una silla para bebé, gracias",
      ],
    });
  });

  it("keeps notes of many short lines within the notes limit", () => {
    const notes = Array.from({ length: BOOKING_NOTES_MAX_LENGTH / 2 }, () => "x").join("\n");
    expect(notes.length).toBeLessThanOrEqual(BOOKING_NOTES_MAX_LENGTH);
    const sent = confirmationMessage({ ...booking, notes }).parameters[4];
    expect(sent).toBe(notes.replace(/\n/g, " "));
  });

  it("fits WhatsApp's 1024-character body with the longest values", () => {
    const { parameters } = confirmationMessage({
      name: "N".repeat(NAME_MAX_LENGTH),
      date: "2026-10-21", // miércoles
      time: "21:00",
      people: MAX_PARTY_SIZE,
      notes: "Ñ".repeat(BOOKING_NOTES_MAX_LENGTH),
    });
    expect(parameters[1]).toBe("miércoles 21/10/2026");
    const text = fill(CONFIRMATION_WITH_NOTES_TEMPLATE_BODY, parameters);
    expect(text.length).toBeLessThanOrEqual(1024);
  });
});

describe("readYCloudConfig", () => {
  it("is null without an API key", () => {
    expect(readYCloudConfig({})).toBeNull();
  });

  it("defaults to the restaurant number and the confirmation templates", () => {
    expect(readYCloudConfig({ YCLOUD_API_KEY: "k" })).toEqual({
      apiKey: "k",
      baseUrl: "https://api.ycloud.com/v2",
      from: "+5491128845383",
      templateName: "confirmacion_reserva_v2",
      notesTemplateName: "confirmacion_reserva_notas_v2",
      templateLanguage: "es_AR",
    });
  });

  it("lets the deployment point at newer templates", () => {
    expect(
      readYCloudConfig({
        YCLOUD_API_KEY: "k",
        YCLOUD_TEMPLATE_NAME: " confirmacion_reserva_v3 ",
        YCLOUD_NOTES_TEMPLATE_NAME: "confirmacion_reserva_notas_v3",
      }),
    ).toMatchObject({
      templateName: "confirmacion_reserva_v3",
      notesTemplateName: "confirmacion_reserva_notas_v3",
    });
  });
});

describe("readSending", () => {
  const cloud = { YCLOUD_API_KEY: "k", CONVEX_CLOUD_URL: "https://happy-otter-123.convex.cloud" };
  const local = { YCLOUD_API_KEY: "k", CONVEX_CLOUD_URL: "http://127.0.0.1:3210" };

  it("sends from a cloud deployment with a key", () => {
    expect(readSending(cloud)).toMatchObject({ kind: "on", config: { apiKey: "k" } });
    // Nothing says where it runs: as in production.
    expect(readSending({ YCLOUD_API_KEY: "k" }).kind).toBe("on");
  });

  it("doesn't send from a local dev deployment, where every test would be paid", () => {
    expect(readSending(local).kind).toBe("off");
    expect(readSending({ ...local, CONVEX_CLOUD_URL: "http://localhost:3210" }).kind).toBe("off");
  });

  it("lets WHATSAPP_SEND decide either way", () => {
    expect(readSending({ ...local, WHATSAPP_SEND: "on" }).kind).toBe("on");
    expect(readSending({ ...cloud, WHATSAPP_SEND: " OFF " })).toEqual({
      kind: "off",
      reason: "WHATSAPP_SEND is off",
    });
  });

  it("can't send without a key, whatever the switch says", () => {
    expect(readSending({ CONVEX_CLOUD_URL: cloud.CONVEX_CLOUD_URL })).toEqual({
      kind: "off",
      reason: "YCLOUD_API_KEY is not set",
    });
    expect(readSending({ ...local, YCLOUD_API_KEY: undefined, WHATSAPP_SEND: "on" }).kind).toBe(
      "off",
    );
  });
});

describe("sendTemplateMessage", () => {
  const config = readYCloudConfig({ YCLOUD_API_KEY: "test_key" })!;
  const message = {
    to: "+5491155551234",
    externalId: "reservation_1",
    templateName: "confirmacion_reserva_notas_v2",
    parameters: ["Ana", "sábado 24/10/2026", "20:00", "4 personas", "Sin TACC"],
    buttonParameter: "test_".padEnd(43, "0"),
  };

  const send = () => Effect.runPromise(sendTemplateMessage(config, message));

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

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
    const result = await send();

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
        name: "confirmacion_reserva_notas_v2",
        language: { code: "es_AR" },
        components: [
          {
            type: "body",
            parameters: message.parameters.map((text) => ({ type: "text", text })),
          },
          {
            type: "button",
            sub_type: "url",
            index: 0,
            parameters: [{ type: "text", text: message.buttonParameter }],
          },
        ],
      },
    });
  });

  it.each([
    [1, "queued", 30_000],
    [2, "queued", 300_000],
    [3, "failed", undefined],
    [1, "delivered", undefined],
  ] as const)("after attempt %i with %s stored, schedules only a pending retry", async (attempts, stored, delay) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetch = stubFetch(503, {});
    const record = vi.fn().mockResolvedValue(stored);
    const schedule = vi.fn().mockResolvedValue(undefined);
    await Effect.runPromise(deliver(sendTemplateMessage(config, message), {
      attempts, label: "test", record, schedule,
    }));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(expect.objectContaining({
      attempts, status: attempts === 3 ? "failed" : "queued",
    }));
    if (delay === undefined) expect(schedule).not.toHaveBeenCalled();
    else expect(schedule).toHaveBeenCalledExactlyOnceWith(delay);
  });

  it.each([
    { code: 130497, message: "Restricted" },
    { code: "WHATSAPP_API_ERROR", whatsappApiError: { message: "(#130497) Restricted" } },
  ])("recognizes a country restriction in a direct rejection (%j)", async (error) => {
    stubFetch(422, { error });
    const result = await send();
    expect(result.kind).toBe("error");
    if (result.kind !== "error") return;
    expect(whatsappFailureReason({ status: "failed", error: result.message }))
      .toBe("country_restricted");
  });

  it("reports Meta's rejection without retrying", async () => {
    stubFetch(422, {
      error: {
        code: "TEMPLATE_NOT_APPROVED",
        message: "Template is not approved",
        whatsappApiError: { message: "(#132001) Template name does not exist in the translation" },
      },
    });
    const result = await send();

    expect(result.kind).toBe("error");
    if (result.kind !== "error") return;
    expect(result.retryable).toBe(false);
    expect(result.message).toContain("HTTP 422");
    expect(result.message).toContain("#132001");
  });

  it("marks throttling and server errors as retryable", async () => {
    stubFetch(429, { error: { code: "TOO_MANY_REQUESTS", message: "slow down" } });
    expect(await send()).toMatchObject({
      kind: "error",
      retryable: true,
    });
    stubFetch(503, { error: { code: "UNAVAILABLE", message: "try later" } });
    expect(await send()).toMatchObject({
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
    expect(await send()).toMatchObject({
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
    expect(await send()).toEqual({
      kind: "ok",
      status: 200,
      body: null,
    });
  });

  it("doesn't pass off a broken 2xx body as an empty answer to other requests", async () => {
    stubBrokenBody(200);
    const request = ycloudRequest(config, "GET", "/webhookEndpoints?limit=100", Schema.Unknown);
    expect(await Effect.runPromise(Effect.flip(request))).toMatchObject({
      kind: "unreadable",
      status: 200,
    });
  });

  it("decides on the status alone when an error's body broke off", async () => {
    stubBrokenBody(503);
    expect(await send()).toMatchObject({
      kind: "error",
      status: 503,
      retryable: true,
    });
    stubBrokenBody(422);
    expect(await send()).toMatchObject({
      kind: "error",
      status: 422,
      retryable: false,
    });
  });

  it("fails setup on an invalid list but never resends an accepted message", async () => {
    const fetchMock = stubFetch(200, { unrelated: true });
    const request = ycloudRequest(config, "GET", "/webhookEndpoints", Schema.Struct({
      items: Schema.Array(Schema.Unknown),
    }));
    expect(await Effect.runPromise(Effect.flip(request))).toMatchObject({ kind: "unreadable" });
    fetchMock.mockResolvedValueOnce(new Response("invalid json"));
    expect(await send()).toEqual({ kind: "ok", status: 200, body: null });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("aborts an unanswered send at the deadline without retrying it here", async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi.fn((_url: string, _init: RequestInit) => new Promise<Response>(() => {}));
      vi.stubGlobal("fetch", fetchMock);
      const result = send();
      await vi.advanceTimersByTimeAsync(15_000);
      expect(await result).toMatchObject({ kind: "network", retryable: true });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0][1].signal?.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([200, 422, 503])("keeps HTTP %i when the body stalls", async (status) => {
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
          return new Response(stream, { status });
        }),
      );
      const result = send();
      await vi.advanceTimersByTimeAsync(15_000);
      expect(await result).toMatchObject(
        status === 200
          ? { kind: "ok", status, body: null }
          : { kind: "error", status, retryable: status === 503 },
      );
    } finally {
      vi.useRealTimers();
    }
  });
});
