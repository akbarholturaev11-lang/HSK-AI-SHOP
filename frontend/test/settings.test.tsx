// Step 8.2: Frontend tests for C14.1 Settings, C14.2 Account Deletion Confirmation,
// and C14.3 Pending/Completed Deletion Status (TJ + RU, light-mode only, zero Uzbek chars).
import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import {
  C141Settings,
  C142AccountDeletion,
  C143DeletionStatus,
} from "../src/settings";

const UZBEK_ONLY_CHARS = /[ўЎʻʼ]/;

describe("8.2 Settings & Account Deletion UI (C14.1, C14.2, C14.3)", () => {
  it("C14.1 routes to channel, install, HSK AI login, and distinct session/deletion controls without dark mode or recommendations", () => {
    const htmlTj = renderToString(
      <C141Settings
        locale="tj"
        account={{
          displayName: "Алишер",
          verified: true,
          deliveryChannel: "telegram_bot_chat",
        }}
        preferences={{
          locale: "tj",
          orderNotificationsEnabled: true,
          promotionalNotificationsEnabled: false,
        }}
      />,
    );

    expect(htmlTj).toContain('data-c141-settings="true"');
    expect(htmlTj).toContain('data-light-mode-only="true"');
    expect(htmlTj).toContain('data-c141-route="c145-channel-selector"');
    expect(htmlTj).toContain('data-c141-route="c146-install-guide"');
    expect(htmlTj).toContain('data-c141-route="hsk-ai-login-methods"');
    expect(htmlTj).toContain('data-c141-toggle="order-notifications"');
    expect(htmlTj).toContain('data-c141-toggle="promotional-notifications"');
    expect(htmlTj).toContain('data-c141-action="sign-out-local"');
    expect(htmlTj).toContain('data-c141-action="sign-out-everywhere"');
    expect(htmlTj).toContain('data-c141-action="delete-shop-account"');
    // Promotional toggle defaults to OFF
    expect(htmlTj).toContain('data-c141-toggle="promotional-notifications" aria-checked="false"');
    // Strict exclusions: no dark mode, no recommendations, no personalization toggle
    expect(htmlTj.toLowerCase()).not.toContain("dark-mode");
    expect(htmlTj.toLowerCase()).not.toContain("recommendation");
    expect(htmlTj.toLowerCase()).not.toContain("personalization");
    expect(UZBEK_ONLY_CHARS.test(htmlTj)).toBe(false);

    const htmlRu = renderToString(
      <C141Settings
        locale="ru"
        account={{
          displayName: "Алишер",
          verified: true,
          deliveryChannel: "none",
        }}
        preferences={{
          locale: "ru",
          orderNotificationsEnabled: true,
          promotionalNotificationsEnabled: false,
        }}
      />,
    );
    expect(htmlRu).toContain("Настройки");
    expect(htmlRu).toContain("Выйти на всех устройствах");
    expect(htmlRu).toContain("Удалить аккаунт магазина");
    expect(UZBEK_ONLY_CHARS.test(htmlRu)).toBe(false);
  });

  it("C14.2 discloses Shop-only scope (parent HSK AI & PRO untouched) and lawful minimal retention", () => {
    const htmlTj = renderToString(
      <C142AccountDeletion locale="tj" hasActiveObligations={true} />,
    );
    expect(htmlTj).toContain('data-c142-deletion-confirm="true"');
    expect(htmlTj).toContain('data-c142-parent-untouched="true"');
    expect(htmlTj).toContain('data-c142-retention-notice="true"');
    expect(htmlTj).toContain("HSK AI PRO");
    expect(htmlTj).toContain('data-c142-action="cancel"');
    expect(htmlTj).toContain('data-c142-action="confirm-delete"');
    expect(UZBEK_ONLY_CHARS.test(htmlTj)).toBe(false);

    const htmlRu = renderToString(
      <C142AccountDeletion locale="ru" hasActiveObligations={false} />,
    );
    expect(htmlRu).toContain("Удаление аккаунта магазина");
    expect(htmlRu).toContain("HSK AI PRO");
    expect(UZBEK_ONLY_CHARS.test(htmlRu)).toBe(false);
  });

  it("C14.3 renders pending-obligations restricted view with open refund and completed deletion state", () => {
    const pendingHtml = renderToString(
      <C143DeletionStatus
        locale="tj"
        status="pending_obligations"
        requestedAt="2026-12-19T10:00:00Z"
        obligations={[{ kind: "pending_refund", refId: "ref_1001" }]}
      />,
    );
    expect(pendingHtml).toContain('data-c143-deletion-status="pending_obligations"');
    expect(pendingHtml).toContain('data-c143-obligation="pending_refund"');
    expect(pendingHtml).toContain("ref_1001");
    expect(pendingHtml).toContain('data-c143-minimal-access="true"');
    expect(pendingHtml).toContain('data-c143-action="orders"');
    expect(pendingHtml).toContain('data-c143-action="inbox"');
    expect(pendingHtml).toContain('data-c143-action="support"');
    expect(UZBEK_ONLY_CHARS.test(pendingHtml)).toBe(false);

    const completedHtml = renderToString(
      <C143DeletionStatus
        locale="ru"
        status="completed"
        requestedAt="2026-12-19T10:00:00Z"
        completedAt="2026-12-19T12:30:00Z"
      />,
    );
    expect(completedHtml).toContain('data-c143-deletion-status="completed"');
    expect(completedHtml).toContain('data-c143-completed-retention="true"');
    expect(completedHtml).toContain("2026-12-19T12:30:00Z");
    expect(completedHtml).not.toContain('data-c143-minimal-access="true"');
    expect(UZBEK_ONLY_CHARS.test(completedHtml)).toBe(false);
  });
});
