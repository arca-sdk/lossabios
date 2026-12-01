import { describe, expect, it } from "vitest";

import { validateLines } from "../../convex/lib/christmasMenu";
import { validatePickupTime } from "../../convex/lib/christmasPickup";
import { normalizeWhatsappNumber } from "../../convex/lib/phone";
import { NAME_MAX_LENGTH, validateName } from "../../convex/lib/reservationRules";
import {
  formatDateZh,
  formatDayMonth,
  formatLongDateZh,
  localizeMessage,
  messageZh,
} from "./christmas-zh";

describe("dates", () => {
  it("writes them like the Chinese flyer", () => {
    expect(formatDateZh("2026-12-13")).toBe("12月13日");
    expect(formatLongDateZh("2026-12-24")).toBe("12月24日（星期四）");
    expect(formatLongDateZh("2026-12-20")).toBe("12月20日（星期日）");
    expect(formatDayMonth("2026-12-13")).toBe("13/12");
  });
});

describe("the form's messages", () => {
  function phoneError(value: string): string {
    const result = normalizeWhatsappNumber(value);
    if (result.ok) throw new Error(`${value} is a valid number`);
    return result.error;
  }

  it("have Chinese for everything /navidad's checks can say", () => {
    const messages = [
      validateLines([]),
      validatePickupTime(""),
      validatePickupTime("03:00"),
      validateName(""),
      validateName("a".repeat(NAME_MAX_LENGTH + 1)),
      phoneError(""),
      phoneError("abc"),
      phoneError("2884-5383"),
    ];
    for (const message of messages) {
      expect(message).toBeTypeOf("string");
      expect(messageZh(message as string), message).toBeTypeOf("string");
    }
    // Eight different messages, not one said eight times.
    expect(new Set(messages).size).toBe(messages.length);
  });

  it("answers in the visitor's language, or in Spanish when there is no Chinese", () => {
    expect(localizeMessage("Ingresá tu nombre.", "es")).toBe("Ingresá tu nombre.");
    expect(localizeMessage("Ingresá tu nombre.", "zh")).toBe("請輸入姓名。");
    expect(localizeMessage("Otra cosa.", "zh")).toBe("Otra cosa.");
  });
});
