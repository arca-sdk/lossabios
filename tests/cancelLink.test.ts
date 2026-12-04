import { describe, expect, it } from "vitest";
import { cancelLinkState, isCancelToken, newCancelToken } from "../convex/lib/cancelLink";
import { redactEventUrl, redactPrivate, redactPrivateDeep } from "../src/lib/analytics";

describe("newCancelToken", () => {
  it("is 43 URL-safe characters, different every time", () => {
    const tokens = new Set(Array.from({ length: 100 }, () => newCancelToken()));
    expect(tokens.size).toBe(100);
    for (const token of tokens) {
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(isCancelToken(token)).toBe(true);
    }
  });
});

describe("isCancelToken", () => {
  it("rejects anything that isn't a token", () => {
    expect(isCancelToken("")).toBe(false);
    expect(isCancelToken("abc")).toBe(false);
    expect(isCancelToken(`${"a".repeat(42)}=`)).toBe(false);
    expect(isCancelToken(`${"a".repeat(42)}/`)).toBe(false);
    expect(isCancelToken("a".repeat(44))).toBe(false);
  });
});

describe("cancelLinkState", () => {
  const today = "2026-10-25";

  it("can cancel a confirmed booking until the end of its day", () => {
    expect(cancelLinkState({ status: "confirmed", date: "2026-11-02" }, today)).toBe("confirmed");
    expect(cancelLinkState({ status: "confirmed", date: today }, today)).toBe("confirmed");
  });

  it("has nothing to cancel once the day is over", () => {
    expect(cancelLinkState({ status: "confirmed", date: "2026-10-24" }, today)).toBe("past");
  });

  it("shows a cancelled booking as cancelled, even a past one", () => {
    expect(cancelLinkState({ status: "cancelled", date: "2026-11-02" }, today)).toBe("cancelled");
    expect(cancelLinkState({ status: "cancelled", date: "2026-10-24" }, today)).toBe("cancelled");
  });
});

describe("redactEventUrl", () => {
  it("hides the token of a cancel link", () => {
    expect(
      redactEventUrl({
        type: "pageview",
        url: "https://lossabios.com.ar/reserva/cancelar/x7Qk3J9vTq2LwP0mZr5sYb8NcHd4UeFg6AiKoBtVnMa?utm=wa",
      }),
    ).toEqual({
      type: "pageview",
      url: "https://lossabios.com.ar/reserva/cancelar/[token]?utm=wa",
    });
  });

  it("hides the token of a Christmas order's page", () => {
    expect(
      redactEventUrl({
        type: "pageview",
        url: "https://lossabios.com.ar/navidad/pedido/x7Qk3J9vTq2LwP0mZr5sYb8NcHd4UeFg6AiKoBtVnMa?order_id=ORD01J49MMW3SSBK5PSV3DFR32959",
      }),
    ).toEqual({
      type: "pageview",
      url: "https://lossabios.com.ar/navidad/pedido/[token]?order_id=ORD01J49MMW3SSBK5PSV3DFR32959",
    });
  });

  it("leaves other pages alone", () => {
    const event = { type: "pageview", url: "https://lossabios.com.ar/reserva" };
    expect(redactEventUrl(event)).toEqual(event);
    const order = { type: "pageview", url: "https://lossabios.com.ar/navidad" };
    expect(redactEventUrl(order)).toEqual(order);
  });
});

describe("redactPrivate", () => {
  const token = "x7Qk3J9vTq2LwP0mZr5sYb8NcHd4UeFg6AiKoBtVnMa";

  it("hides every token in a text, not only in an address", () => {
    expect(
      redactPrivate(`Navigated from /reserva/cancelar/${token} to /navidad/pedido/${token}#pago`),
    ).toBe("Navigated from /reserva/cancelar/[token] to /navidad/pedido/[token]#pago");
  });

  it("hides the message of a WhatsApp link, which can name the customer", () => {
    const message = encodeURIComponent("¡Hola! Quiero cambiar mi reserva a nombre de Ana");
    expect(
      redactPrivate(
        `https://api.whatsapp.com/send/?phone=5491128845383&text=${message}&type=phone_number`,
      ),
    ).toBe("https://api.whatsapp.com/send/?phone=5491128845383&text=[message]&type=phone_number");
    expect(redactPrivate(`https://wa.me/5491128845383?text=${message}`)).toBe(
      "https://wa.me/5491128845383?text=[message]",
    );
  });

  it("leaves other text alone", () => {
    const text = "https://lossabios.com.ar/navidad?text=hola /reserva";
    expect(redactPrivate(text)).toBe(text);
  });
});

describe("redactPrivateDeep", () => {
  it("redacts strings at any depth of an event, and keeps the rest", () => {
    const error = new Error("/reserva/cancelar/abc");
    const event = {
      event: "$autocapture",
      properties: {
        $current_url: "https://lossabios.com.ar/navidad/pedido/abc?x=1",
        $elements_chain: 'a:attr__href="https://wa.me/549?text=Ana"',
        count: 2,
        flags: [true, "/reserva/cancelar/abc"],
        missing: null,
      },
      error,
    };
    expect(redactPrivateDeep(event)).toEqual({
      event: "$autocapture",
      properties: {
        $current_url: "https://lossabios.com.ar/navidad/pedido/[token]?x=1",
        $elements_chain: 'a:attr__href="https://wa.me/549?text=[message]"',
        count: 2,
        flags: [true, "/reserva/cancelar/[token]"],
        missing: null,
      },
      error,
    });
    expect(redactPrivateDeep(event).error).toBe(error);
  });
});
