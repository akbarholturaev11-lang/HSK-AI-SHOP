import type { Lang } from "./index";

export const DUSHANBE_TZ = "Asia/Dushanbe";

const TJ_MONTHS = ["январ", "феврал", "март", "апрел", "май", "июн", "июл", "август", "сентябр", "октябр", "ноябр", "декабр"] as const;

// Some deployed WebKit/Chromium builds do not carry Tajik month data and
// otherwise silently fall back to the OS language. Only use numeric parts.
function tajikParts(iso: string) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: DUSHANBE_TZ, day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const map = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  const month = TJ_MONTHS[Number(map.month) - 1] ?? "";
  return { day: Number(map.day), month, year: map.year, time: `${map.hour}:${map.minute}` };
}
const russian = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("ru-RU", { ...options, timeZone: DUSHANBE_TZ }).format(new Date(iso));
const valid = (iso: string) => Number.isFinite(Date.parse(iso));

export function formatDushanbeTime(iso: string, lang: Lang): string {
  if (!valid(iso)) return "—";
  if (lang === "ru") return russian(iso, { dateStyle: "long", timeStyle: "short" });
  const { day, month, year, time } = tajikParts(iso);
  return `${day} ${month}и ${year}, соати ${time}`;
}

export function formatDushanbeDate(iso: string, lang: Lang): string {
  if (!valid(iso)) return "—";
  if (lang === "ru") return russian(iso, { dateStyle: "long" });
  const { day, month, year } = tajikParts(iso);
  return `${day} ${month}и ${year}`;
}

/** A heading for one month of records, and the short day inside it. */
export function formatDushanbeMonth(iso: string, lang: Lang): string {
  if (!valid(iso)) return "—";
  if (lang === "ru") return russian(iso, { year: "numeric", month: "long" });
  const { month, year } = tajikParts(iso);
  return `${month}и ${year}`;
}
export function formatDushanbeDay(iso: string, lang: Lang): string {
  if (!valid(iso)) return "—";
  if (lang === "ru") return russian(iso, { month: "short", day: "numeric" });
  const { day, month } = tajikParts(iso);
  return `${day} ${month}`;
}

/** Tajik writes numbers as Russian does (1 400,50), but its own locale is
 * missing from the same browsers, which would print 1,400.50. */
export const customerNumberFormat = (options?: Intl.NumberFormatOptions) => new Intl.NumberFormat("ru", options);
