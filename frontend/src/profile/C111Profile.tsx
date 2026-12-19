// Step 8.1: C11.1 Profile screen (PLAN S04.01f).
// Compact marketplace layout: heading + settings gear, verified user header or
// single guest HSK AI sign-in CTA (with verified Telegram fallback note), exact
// six shortcuts in a 3x2 grid (no wallet), and contextual recommendations slot.
import type { ReactNode } from "react";
import type { Lang } from "../locales";
import {
  PROFILE_SHORTCUTS,
  resolveShortcutNavigation,
  type ProfileShortcutId,
  type ShortcutNavigationResolution,
} from "./shortcuts";

const C111_COPY: Record<
  Lang,
  {
    heading: string;
    settingsAria: string;
    verifiedBadge: string;
    guestTitle: string;
    guestSubtitle: string;
    signInCta: string;
    telegramFallbackNote: string;
    paymentsReadOnlyHint: string;
    recommendationsHeading: string;
    recommendationsEmpty: string;
  }
> = {
  tj: {
    heading: "Профил",
    settingsAria: "Танзимот",
    verifiedBadge: "Ҳисоби тасдиқшудаи HSK AI",
    guestTitle: "Ворид шудан ба ҳисоб",
    guestSubtitle: "Фармоишҳо, дӯстдоштаҳо ва суроғаҳои шумо дар як ҷо нигоҳ дошта мешаванд.",
    signInCta: "Ворид шудан бо HSK AI",
    telegramFallbackNote: "Инчунин вуруди тасдиқшуда тавассути Telegram дастрас аст.",
    paymentsReadOnlyHint: "Танҳо дидан",
    recommendationsHeading: "Тавсияҳо барои шумо",
    recommendationsEmpty: "Молҳои мувофиқ барои омӯзиши забони чинӣ ба зудӣ инҷо пайдо мешаванд.",
  },
  ru: {
    heading: "Профиль",
    settingsAria: "Настройки",
    verifiedBadge: "Подтверждённый аккаунт HSK AI",
    guestTitle: "Войдите в аккаунт",
    guestSubtitle: "Заказы, избранное и сохранённые адреса будут доступны в одном месте.",
    signInCta: "Войти через HSK AI",
    telegramFallbackNote: "Также доступен подтверждённый вход через Telegram.",
    paymentsReadOnlyHint: "Только просмотр",
    recommendationsHeading: "Рекомендации для вас",
    recommendationsEmpty: "Подходящие товары для изучения китайского появятся здесь.",
  },
};

export interface ProfileAccountSummary {
  isAuthenticated: boolean;
  displayName?: string | null;
  verified?: boolean;
  avatarInitials?: string | null;
}

export interface ProfileShortcutBadges {
  orders?: number;
  favorites?: number;
  returns?: number;
  addresses?: number;
}

export interface C111ProfileProps {
  locale: Lang;
  account: ProfileAccountSummary;
  badges?: ProfileShortcutBadges;
  recommendationsSlot?: ReactNode;
  onOpenSettings?: () => void;
  onSignIn?: () => void;
  onSelectShortcut?: (resolution: ShortcutNavigationResolution) => void;
}

export function C111Profile({
  locale,
  account,
  badges,
  recommendationsSlot,
  onOpenSettings,
  onSignIn,
  onSelectShortcut,
}: C111ProfileProps) {
  const t = C111_COPY[locale];

  const getBadgeCount = (id: ProfileShortcutId): number | undefined => {
    if (!account.isAuthenticated || !badges) return undefined;
    if (id === "orders") return badges.orders;
    if (id === "favorites") return badges.favorites;
    if (id === "returns") return badges.returns;
    if (id === "addresses") return badges.addresses;
    return undefined;
  };

  return (
    <section
      data-c111-profile={account.isAuthenticated ? "authenticated" : "guest"}
      data-c111-shortcuts={String(PROFILE_SHORTCUTS.length)}
      aria-label={t.heading}
      style={{
        background: "var(--color-paper)",
        color: "var(--color-ink)",
        border: "1px solid var(--color-divider)",
        borderRadius: "16px",
        padding: "20px",
      }}
    >
      <header
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: "16px",
        }}
      >
        <h1>{t.heading}</h1>
        <button
          type="button"
          aria-label={t.settingsAria}
          data-c111-action="settings"
          onClick={onOpenSettings}
          style={{
            background: "var(--color-card-surface)",
            color: "var(--color-ink)",
            border: "1px solid var(--color-divider)",
            borderRadius: "10px",
            padding: "8px 12px",
          }}
        >
          {t.settingsAria}
        </button>
      </header>

      {account.isAuthenticated ? (
        <div
          data-c111-account-card="authenticated"
          style={{
            background: "var(--color-paper-raised)",
            border: "1px solid var(--color-divider)",
            borderRadius: "12px",
            padding: "14px",
            marginBottom: "16px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <span
              aria-hidden="true"
              style={{
                background: "var(--color-jade-soft)",
                color: "var(--color-jade-ink)",
                borderRadius: "999px",
                padding: "8px 12px",
                fontWeight: 600,
              }}
            >
              {account.avatarInitials?.trim() || "HA"}
            </span>
            <div>
              <strong data-c111-display-name>{account.displayName || "HSK AI"}</strong>
              {account.verified !== false ? (
                <div
                  data-c111-verified="true"
                  style={{ color: "var(--color-jade-ink)", fontSize: "13px" }}
                >
                  {t.verifiedBadge}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : (
        <div
          data-c111-account-card="guest"
          style={{
            background: "var(--color-card-surface)",
            border: "1px solid var(--color-divider)",
            borderRadius: "12px",
            padding: "16px",
            marginBottom: "16px",
          }}
        >
          <h2>{t.guestTitle}</h2>
          <p style={{ color: "var(--color-ink-secondary)" }}>{t.guestSubtitle}</p>
          <button
            type="button"
            data-c111-action="signin"
            onClick={onSignIn}
            style={{
              background: "var(--color-cinnabar-dark)",
              color: "var(--color-paper-raised)",
              border: "none",
              borderRadius: "10px",
              padding: "10px 16px",
              fontWeight: 600,
            }}
          >
            {t.signInCta}
          </button>
          <p
            data-c111-telegram-fallback="true"
            style={{ color: "var(--color-ink-secondary)", fontSize: "13px", marginTop: "8px" }}
          >
            {t.telegramFallbackNote}
          </p>
        </div>
      )}

      <nav
        aria-label={t.heading}
        data-c111-shortcut-grid="3x2"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
          gap: "10px",
          marginBottom: "20px",
        }}
      >
        {PROFILE_SHORTCUTS.map((shortcut) => {
          const badge = getBadgeCount(shortcut.id);
          return (
            <button
              key={shortcut.id}
              type="button"
              data-c111-shortcut={shortcut.id}
              data-c111-requires-auth={shortcut.requiresAuth ? "true" : "false"}
              data-c111-read-only={shortcut.readOnly ? "true" : "false"}
              onClick={() =>
                onSelectShortcut?.(
                  resolveShortcutNavigation(shortcut.id, account.isAuthenticated),
                )
              }
              style={{
                background: "var(--color-paper-raised)",
                color: "var(--color-ink)",
                border: "1px solid var(--color-divider)",
                borderRadius: "12px",
                padding: "12px 10px",
                textAlign: "left",
              }}
            >
              <span>{shortcut.label[locale]}</span>
              {typeof badge === "number" && badge > 0 ? (
                <span
                  data-c111-badge={shortcut.id}
                  style={{
                    marginLeft: "6px",
                    background: "var(--color-gold-soft)",
                    color: "var(--color-gold-ink)",
                    borderRadius: "999px",
                    padding: "2px 6px",
                    fontSize: "12px",
                  }}
                >
                  {badge}
                </span>
              ) : null}
              {shortcut.readOnly ? (
                <div
                  style={{
                    color: "var(--color-ink-secondary)",
                    fontSize: "11px",
                    marginTop: "4px",
                  }}
                >
                  {t.paymentsReadOnlyHint}
                </div>
              ) : null}
            </button>
          );
        })}
      </nav>

      <section
        data-c111-recommendations="true"
        aria-label={t.recommendationsHeading}
        style={{
          background: "var(--color-card-surface)",
          border: "1px solid var(--color-divider)",
          borderRadius: "12px",
          padding: "14px",
        }}
      >
        <h2>{t.recommendationsHeading}</h2>
        {recommendationsSlot ?? (
          <p style={{ color: "var(--color-ink-secondary)" }}>{t.recommendationsEmpty}</p>
        )}
      </section>
    </section>
  );
}
