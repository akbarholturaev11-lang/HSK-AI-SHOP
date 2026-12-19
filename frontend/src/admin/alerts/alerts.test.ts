import { describe, expect, it } from "vitest";
import { ALERTS_COPY } from "./i18n";
import { formatMoneyTjs } from "./ReportsAndAlertsPanel";

describe("admin reports & Telegram alerts i18n (Step 16.7)", () => {
  it("provides Tajik (primary) and Russian (secondary) copy with explicit invariants", () => {
    expect(Object.keys(ALERTS_COPY).sort()).toEqual(["ru", "tg"]);
    expect(ALERTS_COPY.tg.telegramOnlyNotice).toContain("Telegram");
    expect(ALERTS_COPY.ru.telegramOnlyNotice).toContain("Telegram");
    expect(ALERTS_COPY.tg.stateLabel.ACKNOWLEDGED).toContain("ҳал нашудааст");
    expect(ALERTS_COPY.ru.stateLabel.ACKNOWLEDGED).toContain("не решено");
    expect(ALERTS_COPY.tg.deliveryLabel.UNKNOWN).toContain("манъ");
    expect(ALERTS_COPY.ru.deliveryLabel.UNKNOWN).toContain("запрещён");
  });

  it("formats TJS amounts deterministically", () => {
    expect(formatMoneyTjs(34500)).toBe("345.00 TJS");
    expect(formatMoneyTjs(0)).toBe("0.00 TJS");
  });
});
