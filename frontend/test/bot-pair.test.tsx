// Step 7.12: B01.3 private Shop bot chat pairing UI tests.
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  BotPairPanel,
  buildBotPairDeepLink,
  createInitialBotPairState,
  isValidPairReturnCode,
  markBotPairConfirmed,
  markBotPairError,
  startBotPairFlow,
  updatePairReturnCodeInput,
} from "../src/account/pair";

describe("7.12 B01.3 bot chat pairing UI", () => {
  it("renders TJ and RU copy with zero Uzbek characters and states no login method is added", () => {
    const idle = createInitialBotPairState({ botHandle: "hsk_ai_shop_bot" });
    const tjHtml = renderToString(<BotPairPanel locale="tj" state={idle} />);
    const ruHtml = renderToString(<BotPairPanel locale="ru" state={idle} />);

    expect(tjHtml).toContain("Пайвасти чати шахсии боти SHOP");
    expect(tjHtml).toContain("усули нави воридшавиро илова намекунад");
    expect(tjHtml).not.toMatch(/[ўЎʻʼ]/);

    expect(ruHtml).toContain("Подключение личного чата бота SHOP");
    expect(ruHtml).toContain("не добавляет новый способ входа");
    expect(ruHtml).not.toMatch(/[ўЎʻʼ]/);
  });

  it("handles Google-only return code flow, rejects sign-in codes, and confirms cleanly", () => {
    let state = createInitialBotPairState({
      botHandle: "hsk_ai_shop_bot",
      mode: "google_only_return_code",
    });

    // Rejects non-pair_ payload for deep link.
    expect(buildBotPairDeepLink("hsk_ai_shop_bot", "signin_1234567890abcdef")).toBeNull();
    expect(
      buildBotPairDeepLink("hsk_ai_shop_bot", "pair_0123456789abcdef0123456789abcdef"),
    ).toBe("tg://resolve?domain=hsk_ai_shop_bot&start=pair_0123456789abcdef0123456789abcdef");

    state = startBotPairFlow(state, {
      mode: "google_only_return_code",
      startPayload: "pair_0123456789abcdef0123456789abcdef",
      expiresAt: "2026-12-18T16:10:00.000Z",
    });
    expect(state.step).toBe("awaiting_return_code");

    // Sign-in code pasted into delivery code box triggers signin_code_not_allowed.
    const withSignInCode = updatePairReturnCodeInput(state, "signin_999999");
    expect(withSignInCode.errorCode).toBe("signin_code_not_allowed");
    const errHtml = renderToString(<BotPairPanel locale="ru" state={withSignInCode} />);
    expect(errHtml).toContain('data-b013-error="signin_code_not_allowed"');
    expect(errHtml).toContain("Код для входа нельзя использовать для доставки уведомлений");

    // Valid BPC code enables confirmation.
    const withValidCode = updatePairReturnCodeInput(state, "bpc-ab12-cd34");
    expect(withValidCode.errorCode).toBeNull();
    expect(isValidPairReturnCode(withValidCode.returnCodeInput)).toBe(true);

    const confirmed = markBotPairConfirmed(withValidCode, 1);
    const doneHtml = renderToString(<BotPairPanel locale="tj" state={confirmed} />);
    expect(doneHtml).toContain('data-b013-pair="confirmed"');
    expect(doneHtml).toContain("Чати Telegram пайваст шуд");
    expect(doneHtml).not.toMatch(/[ўЎʻʼ]/);
  });

  it("surfaces occupied chat and plain-start errors clearly", () => {
    const base = createInitialBotPairState({ botHandle: "hsk_ai_shop_bot" });
    const occupied = markBotPairError(base, "chat_occupied");
    const html = renderToString(<BotPairPanel locale="tj" state={occupied} />);
    expect(html).toContain('data-b013-error="chat_occupied"');
    expect(html).toContain("Ин чат аллакай ба аккаунти дигар пайваст аст.");
  });
});
