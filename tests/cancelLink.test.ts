import { describe, expect, it } from "vitest";
import { cancelLinkState, isCancelToken, newCancelToken } from "../convex/lib/cancelLink";
import { redactCancelToken } from "../src/lib/analytics";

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

describe("redactCancelToken", () => {
  it("hides the token of a cancel link", () => {
    expect(
      redactCancelToken({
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
      redactCancelToken({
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
    expect(redactCancelToken(event)).toEqual(event);
    const order = { type: "pageview", url: "https://lossabios.com.ar/navidad" };
    expect(redactCancelToken(order)).toEqual(order);
  });
});
