// Step 7.15: C14.5 channel selector UI and state machine tests.
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  C145ChannelSelector,
  beginChannelVerification,
  confirmChannelVerified,
  createChannelSelectorState,
  evaluateSubmissionGate,
  markChannelDenied,
  markChannelFailed,
  markChannelTimedOut,
  resumeDraftAfterChannelVerified,
  retryPendingChannel,
  returnFromC145Back,
  revokeActiveChannel,
  startReplaceChannel,
  type PreservedSubmissionDraft,
} from "../src/account/channel";

const SAMPLE_DRAFT: PreservedSubmissionDraft = {
  kind: "custom_inquiry",
  draft: {
    description: "HSK 4 practice workbook set",
    quantity: 2,
    preferences: "2026 edition",
  },
};

describe("7.15 C14.5 channel selector UI and state", () => {
  it("denies new submission with neither route verified, has no Later bypass, and preserves draft on Back", () => {
    const initial = createChannelSelectorState({
      preservedDraft: SAMPLE_DRAFT,
      returnPath: "/order/custom",
    });

    const gate = evaluateSubmissionGate(initial);
    expect(gate.allowed).toBe(false);
    expect(gate.requiresC145).toBe(true);
    expect(gate.autoSubmitted).toBe(false);
    expect(initial.promotionalConsent).toBe(false);

    // Back preserves the draft without bypassing the channel requirement.
    const back = returnFromC145Back(initial);
    expect(back.preservedDraft).toEqual(SAMPLE_DRAFT);
    expect(back.submissionAllowed).toBe(false);
    expect(back.returnPath).toBe("/order/custom");

    const tjHtml = renderToString(
      <C145ChannelSelector locale="tj" state={initial} onBack={() => undefined} />,
    );
    const ruHtml = renderToString(
      <C145ChannelSelector locale="ru" state={initial} onBack={() => undefined} />,
    );

    // Zero Later/Skip bypass button in rendered markup.
    expect(tjHtml).not.toContain('data-c145-action="later"');
    expect(tjHtml).not.toContain('data-c145-action="skip"');
    expect(tjHtml).toContain('data-c145-promo-consent="off"');
    expect(tjHtml).toContain('data-c145-submission-allowed="false"');
    expect(tjHtml).toContain('data-c145-action="select_web_push"');
    expect(tjHtml).toContain('data-c145-action="select_telegram_bot"');
    expect(tjHtml).toContain('data-c145-action="back"');
    expect(tjHtml).not.toMatch(/[ўЎʻʼ]/);
    expect(ruHtml).not.toMatch(/[ўЎʻʼ]/);
  });

  it("resumes the exact same draft when either ONE route verifies (Web Push or Telegram) without auto-purchase", () => {
    // Path A: Web Push only
    const pushStart = beginChannelVerification(
      createChannelSelectorState({ preservedDraft: SAMPLE_DRAFT, returnPath: "/checkout" }),
      "web_push",
      { userGesture: true },
    );
    const pushVerified = confirmChannelVerified(pushStart, "web_push", 1);
    const pushResume = resumeDraftAfterChannelVerified(pushVerified);

    expect(pushResume.allowed).toBe(true);
    expect(pushResume.activeChannel).toBe("web_push");
    expect(pushResume.draft).toEqual(SAMPLE_DRAFT);
    expect(pushResume.autoSubmitted).toBe(false);
    expect(pushResume.requiresExplicitSubmit).toBe(true);
    expect(pushVerified.promotionalConsent).toBe(false);

    const pushHtml = renderToString(<C145ChannelSelector locale="tj" state={pushVerified} />);
    expect(pushHtml).toContain('data-c145-active-card="web_push"');
    expect(pushHtml).toContain('data-c145-action="resume_draft"');
    expect(pushHtml).toContain('data-c145-action="replace"');
    expect(pushHtml).toContain('data-c145-action="revoke"');
    expect(pushHtml).not.toMatch(/[ўЎʻʼ]/);

    // Path B: Telegram bot only
    const tgStart = beginChannelVerification(
      createChannelSelectorState({ preservedDraft: SAMPLE_DRAFT, returnPath: "/checkout" }),
      "telegram_bot",
    );
    const tgVerified = confirmChannelVerified(tgStart, "telegram_bot", 2);
    const tgResume = resumeDraftAfterChannelVerified(tgVerified);

    expect(tgResume.allowed).toBe(true);
    expect(tgResume.activeChannel).toBe("telegram_bot");
    expect(tgResume.draft).toEqual(SAMPLE_DRAFT);
    expect(tgResume.autoSubmitted).toBe(false);
    expect(tgVerified.promotionalConsent).toBe(false);
  });

  it("surfaces denial, timeout, failure, retry and prevents browser prompt loops without losing drafts", () => {
    const s0 = createChannelSelectorState({ preservedDraft: SAMPLE_DRAFT });
    const s1 = beginChannelVerification(s0, "web_push", { userGesture: true });
    expect(s1.pushPromptCount).toBe(1);

    const denied = markChannelDenied(s1, "web_push");
    expect(denied.preservedDraft).toEqual(SAMPLE_DRAFT);
    expect(denied.pushPermissionDenied).toBe(true);
    expect(evaluateSubmissionGate(denied).allowed).toBe(false);

    // Anti-prompt-loop: non-explicit re-entry does NOT increment pushPromptCount.
    const noLoop = beginChannelVerification(denied, "web_push", {
      userGesture: true,
      explicitRetry: false,
    });
    expect(noLoop.pushPromptCount).toBe(1);
    expect(noLoop.pendingStatus).toBe("denied");

    // Explicit user retry increments prompt count and moves to verifying.
    const retried = retryPendingChannel(denied);
    expect(retried.pushPromptCount).toBe(2);
    expect(retried.pendingStatus).toBe("verifying");

    // Timeout and failure both preserve draft.
    const timedOut = markChannelTimedOut(retried, "web_push");
    expect(timedOut.preservedDraft).toEqual(SAMPLE_DRAFT);
    expect(timedOut.lastErrorReason).toBe("verification_timeout");

    const failed = markChannelFailed(timedOut, "web_push");
    expect(failed.preservedDraft).toEqual(SAMPLE_DRAFT);
    expect(failed.lastErrorReason).toBe("verification_failed");

    const deniedHtml = renderToString(<C145ChannelSelector locale="ru" state={denied} />);
    expect(deniedHtml).toContain('role="alert"');
    expect(deniedHtml).toContain('data-c145-alert="permission_denied"');
    expect(deniedHtml).toContain('data-c145-action="retry"');
    expect(deniedHtml).toContain('data-c145-action="switch_alternative"');
    expect(deniedHtml).not.toMatch(/[ўЎʻʼ]/);
  });

  it("preserves prior active route on failed replace, revokes cleanly keeping Inbox available, and keeps TJ/RU copy Uzbek-free", () => {
    const activePush = confirmChannelVerified(
      beginChannelVerification(
        createChannelSelectorState({ preservedDraft: SAMPLE_DRAFT }),
        "web_push",
        { userGesture: true },
      ),
      "web_push",
      3,
    );

    // Failed replacement keeps Web Push active.
    const replacing = startReplaceChannel(activePush, "telegram_bot");
    const failedReplace = markChannelTimedOut(replacing, "telegram_bot");
    expect(failedReplace.activeChannel).toBe("web_push");
    expect(failedReplace.activeBindingRevision).toBe(3);
    expect(evaluateSubmissionGate(failedReplace).allowed).toBe(true);

    // Revoke blocks NEW submissions while keeping Inbox, existing orders, and draft intact.
    const revoked = revokeActiveChannel(failedReplace);
    expect(revoked.activeChannel).toBeNull();
    expect(revoked.activeStatus).toBe("revoked");
    expect(revoked.inboxAvailable).toBe(true);
    expect(revoked.existingOrdersAccessible).toBe(true);
    expect(revoked.preservedDraft).toEqual(SAMPLE_DRAFT);
    expect(revoked.promotionalConsent).toBe(false);
    expect(evaluateSubmissionGate(revoked).allowed).toBe(false);

    for (const locale of ["tj", "ru"] as const) {
      const html = renderToString(<C145ChannelSelector locale={locale} state={revoked} />);
      expect(html).toContain('data-c145-alert="channel_revoked"');
      expect(html).toContain('data-c145-inbox-available="true"');
      expect(html).toContain('data-c145-promo-consent="off"');
      expect(html).not.toMatch(/[ўЎʻʼ]/);
    }
  });
});
