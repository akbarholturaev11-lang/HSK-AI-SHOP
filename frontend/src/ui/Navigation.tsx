// Step 6.1: Canonical customer navigation (S03.02) and safe-area header.
// Strictly three destinations: Home / Order / Profile — no cart tab.
// Phone/tablet (<1024px): fixed bottom bar above safe-area-inset-bottom.
// Desktop (>=1024px): same three items in the top header next to the logo.
import type { ReactNode } from "react";
import { getMessages, toggleLang, type Lang } from "../locales";
import { IconButton } from "./Button";
import { Logo } from "./Logo";
import { CANONICAL_TABS, type NavTab } from "./sessionState";

export interface LocaleSwitchProps {
  lang: Lang;
  onChange: (next: Lang) => void;
  className?: string;
}

export function LocaleSwitch({ lang, onChange, className = "" }: LocaleSwitchProps) {
  const t = getMessages(lang);
  const next = toggleLang(lang);
  return (
    <button
      type="button"
      data-testid="locale-switch"
      aria-label={t.locale.switchToOther}
      onClick={() => onChange(next)}
      className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-divider bg-paper-raised px-3 text-sm font-semibold text-ink active:bg-card-surface ${className}`}
    >
      {t.locale.label}
    </button>
  );
}

function TabIcon({ tab, active }: { tab: NavTab; active: boolean }) {
  const stroke = active ? 2.2 : 1.8;
  if (tab === "home") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth={stroke}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9.5Z" />
      </svg>
    );
  }
  if (tab === "order") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth={stroke}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M4 7.5 12 3l8 4.5v9L12 21l-8-4.5v-9Z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M4 7.5 12 12l8-4.5M12 12v9" />
      </svg>
    );
  }
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth={stroke}>
      <circle cx="12" cy="8" r="3.5" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 20a7 7 0 0 1 14 0" />
    </svg>
  );
}

function tabLabel(lang: Lang, tab: NavTab): string {
  const nav = getMessages(lang).nav;
  if (tab === "home") return nav.home;
  if (tab === "order") return nav.order;
  return nav.profile;
}

export interface CustomerNavProps {
  activeTab: NavTab;
  lang: Lang;
  onSelectTab: (tab: NavTab) => void;
  onChangeLang: (lang: Lang) => void;
  trailing?: ReactNode;
  desktop?: boolean;
  mobile?: boolean;
}

export function CustomerNav({ activeTab, lang, onSelectTab, onChangeLang, trailing, desktop = true, mobile = true }: CustomerNavProps) {
  const t = getMessages(lang);

  return (
    <>
      {/* Desktop top navigation (>=1024px): logo + 3 canonical destinations + locale switch */}
      {desktop && <header
        data-testid="desktop-nav"
        className="hidden border-b border-divider bg-paper-raised pt-[env(safe-area-inset-top)] lg:block"
      >
        <div className="shop-buyer-frame mx-auto flex min-h-20 max-w-[1200px] items-center justify-between gap-4 px-8">
          <div className="flex items-center gap-6">
            <div className="flex items-center gap-2.5">
              <Logo size={32} />
              <span className="text-base font-semibold text-ink">HSK AI SHOP</span>
            </div>
            <nav aria-label={t.nav.ariaLabel} className="shop-desktop-nav-links flex items-center gap-2">
              {CANONICAL_TABS.map((tab) => {
                const active = tab === activeTab;
                return (
                  <button
                    key={tab}
                    type="button"
                    data-testid={`nav-tab-desktop-${tab}`}
                    aria-current={active ? "page" : undefined}
                    onClick={() => onSelectTab(tab)}
                    className={`inline-flex min-h-11 items-center gap-2 rounded-md px-3.5 py-2 text-sm font-medium whitespace-normal leading-tight transition-colors motion-reduce:transition-none ${
                      active ? "bg-cinnabar-soft text-cinnabar-dark" : "text-ink-secondary hover:bg-card-surface hover:text-ink"
                    }`}
                  >
                    <TabIcon tab={tab} active={active} />
                    <span>{tabLabel(lang, tab)}</span>
                  </button>
                );
              })}
            </nav>
          </div>
          <div className="flex items-center gap-2">
            {trailing}
            <LocaleSwitch lang={lang} onChange={onChangeLang} />
          </div>
        </div>
      </header>}

      {/* Phone & tablet bottom navigation (<1024px): exactly 3 destinations above safe area */}
      {mobile && <nav
        data-testid="mobile-nav"
        aria-label={t.nav.ariaLabel}
        className="fixed inset-x-0 bottom-0 z-30 border-t border-divider bg-paper-raised pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <div className="grid grid-cols-3 gap-1 px-2 py-1">
          {CANONICAL_TABS.map((tab) => {
            const active = tab === activeTab;
            return (
              <button
                key={tab}
                type="button"
                data-testid={`nav-tab-${tab}`}
                aria-current={active ? "page" : undefined}
                onClick={() => onSelectTab(tab)}
                className={`flex min-h-12 min-w-0 flex-col items-center justify-center gap-1 rounded-md px-1.5 py-1.5 text-center text-xs font-medium leading-tight whitespace-normal active:bg-card-surface ${
                  active ? "text-cinnabar-dark" : "text-ink-secondary"
                }`}
              >
                <TabIcon tab={tab} active={active} />
                <span className="max-w-full break-words">{tabLabel(lang, tab)}</span>
              </button>
            );
          })}
        </div>
      </nav>}
    </>
  );
}

export interface PageHeaderProps {
  title: string;
  lang: Lang;
  onBack?: () => void;
  onChangeLang?: (lang: Lang) => void;
  trailing?: ReactNode;
  showLogo?: boolean;
}

export function PageHeader({ title, lang, onBack, onChangeLang, trailing, showLogo = false }: PageHeaderProps) {
  const t = getMessages(lang);
  return (
    <header
      data-testid="page-header"
      className="sticky top-0 z-20 border-b border-divider bg-paper-raised pt-[env(safe-area-inset-top)]"
    >
      <div className="mx-auto flex min-h-14 max-w-[1200px] items-center justify-between gap-2 px-4 py-2 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-2">
          {onBack && (
            <IconButton label={t.nav.back} data-testid="header-back" onClick={onBack}>
              <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19 8 12l7-7" />
              </svg>
            </IconButton>
          )}
          {showLogo && <Logo size={28} />}
          <h1 className="min-w-0 break-words text-base font-semibold leading-snug text-ink">{title}</h1>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {trailing}
          {onChangeLang && <LocaleSwitch lang={lang} onChange={onChangeLang} />}
        </div>
      </div>
    </header>
  );
}
