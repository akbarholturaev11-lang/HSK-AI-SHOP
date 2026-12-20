import type { Lang } from "./index";

export const DUSHANBE_TZ = "Asia/Dushanbe";

const TJ_MONTHS = ["январ", "феврал", "март", "апрел", "май", "июн", "июл", "август", "сентябр", "октябр", "ноябр", "декабр"] as const;

export function formatDushanbeTime(iso: string, lang: Lang): string {
  const instant = new Date(iso);
  if (!Number.isFinite(instant.getTime())) return "—";
  const timeZone = DUSHANBE_TZ;
  if (lang === "ru") return new Intl.DateTimeFormat("ru-RU", { dateStyle: "long", timeStyle: "short", timeZone }).format(instant);
  // Some deployed WebKit/Chromium builds do not carry Tajik month data and
  // otherwise silently fall back to the OS language. Only use numeric parts.
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone, day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(instant);
  const map = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  const month = TJ_MONTHS[Number(map.month) - 1];
  return month ? `${Number(map.day)} ${month}и ${map.year}, соати ${map.hour}:${map.minute}` : "—";
}
