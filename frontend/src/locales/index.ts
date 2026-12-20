// Step 6.1: Canonical TJ-first, RU-second locale registry and formatting helpers.
import { ru } from "./ru";
import { tj, type LocaleMessages } from "./tj";

export type Lang = "tj" | "ru";

export const DEFAULT_LANG: Lang = "tj";
export const LANGS: readonly Lang[] = ["tj", "ru"];
export const LANG_STORAGE_KEY = "hsk_shop_lang";

export const MESSAGES: Record<Lang, LocaleMessages> = { tj, ru };

export type { LocaleMessages };

export function getMessages(lang: Lang): LocaleMessages {
  return MESSAGES[lang];
}

// TJ first (owner decision 2026-12-17); device language is non-private and
// survives sign-out or user switch.
export function languageStorage(): Storage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

export function initialLang(storage: Pick<Storage, "getItem"> | undefined): Lang {
  try {
    return storage?.getItem(LANG_STORAGE_KEY) === "ru" ? "ru" : "tj";
  } catch {
    return DEFAULT_LANG;
  }
}

export function saveLang(storage: Pick<Storage, "setItem"> | undefined, lang: Lang): void {
  try {
    storage?.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // A blocked store must not prevent switching the current page.
  }
}

export function toggleLang(lang: Lang): Lang {
  return lang === "tj" ? "ru" : "tj";
}

export function htmlLang(lang: Lang): "tg" | "ru" {
  return MESSAGES[lang].locale.htmlLang;
}

export function formatTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, key: string) => vars[key] ?? `{${key}}`);
}

// Formats minor TJS units (diram) into compact TJS display. Whole TJS values
// omit trailing ".00" per the approved boards (e.g. "29 TJS", "29.50 TJS").
export function formatTjs(minor: number): string {
  if (!Number.isFinite(minor) || minor < 0) return "—";
  const rounded = Math.round(minor);
  const whole = Math.floor(rounded / 100);
  const frac = rounded % 100;
  return frac === 0 ? `${whole} TJS` : `${whole}.${String(frac).padStart(2, "0")} TJS`;
}
