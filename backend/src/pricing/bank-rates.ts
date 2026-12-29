// How many somoni one yuan or dollar costs now, read from the banks' own public
// pages (owner decision 2026-12-29): the owner types no rate. Alif's selling
// rate is used, Dushanbe City's when Alif does not answer. The National Bank's
// official rate never sets a price; it shows whether a bank's number is sound.
// Every rate kept says which bank it came from and what the others showed.
import { digestToken } from "../auth/credentials";
import { runCreate } from "../operations";

export const BANK_RATES = "service:bank-rates";
export const BANK_RATE_ACTION = "fx.record_bank";
const PAGES = {
  alif: "https://alif.tj/",
  dc: "https://dc.tj/",
  nbt: "https://nbt.tj/en/kurs/export_xml.php?export=xmlout&date=",
} as const;
type Source = keyof typeof PAGES;
type Bank = Exclude<Source, "nbt">;
type Currency = "CNY" | "USD";
type Rates = Partial<Record<Currency, number>>;
const CURRENCIES: readonly Currency[] = ["CNY", "USD"];

const TIMEOUT_MS = 6000;
const MAX_PAGE = 2_000_000;
// A price prepared today may go out within three days and stay open for one.
const LIFE_MS = 96 * 3_600_000;
// The same number is written again only to keep it in force.
const REPEAT_MS = 12 * 3_600_000;
// Selling and official rates differ by a few percent; more is a misread page.
const SOUND_PERCENT = 6;
// A rate asked for right after another look needs no new one.
const RECENT_MS = 60_000;

const micros = (text: string | undefined): number | undefined => {
  const value = /^\d{1,3}(?:\.\d{1,6})?$/.test(text ?? "") ? Math.round(Number(text) * 1e6) : 0;
  return value >= 10_000 && value <= 1_000_000_000 ? value : undefined;
};
const pick = (read: (currency: Currency) => string | undefined): Rates =>
  Object.fromEntries(CURRENCIES.flatMap((c) => { const v = micros(read(c)); return v === undefined ? [] : [[c, v]]; }));

// "CNY":{"createdAt":…,"nonCash":{"buy":"1.3442","sell":"1.4087"},… in the page's data.
export function readAlif(page: string): Rates {
  const text = page.replaceAll('\\"', '"');
  return pick((c) => new RegExp(`"${c}":\\{"createdAt"(?:(?!"createdAt").){0,600}?"nonCash":\\{"buy":"[\\d.]+","sell":"([\\d.]+)"`, "s").exec(text)?.[1]);
}
// One line of the page's table: the currency's code, then buying and selling.
export function readDushanbeCity(page: string): Rates {
  return pick((c) => new RegExp(`info-code">(?:<[^>]*>|\\()*${c}(?:(?!info-code).){0,500}?items-sell[^>]*>\\s*([\\d.]+)\\s*TJS`, "s").exec(page)?.[1]);
}
export function readNationalBank(xml: string): Rates {
  return pick((c) => new RegExp(`<CharCode>${c}</CharCode>\\s*<Nominal>1</Nominal>(?:(?!<CharCode>).){0,120}?<Value>([\\d.]+)</Value>`, "s").exec(xml)?.[1]);
}

async function look(fetcher: typeof fetch, url: string, read: (text: string) => Rates): Promise<Rates> {
  try {
    const answer = await fetcher(url, { headers: { "User-Agent": "HSK-AI-Shop/1.0 (+https://shop.hskai.app)", Accept: "text/html,application/xml" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!answer.ok) return {};
    const text = await answer.text();
    return text.length > MAX_PAGE ? {} : read(text);
  } catch { return {}; }
}

const near = (a: number, b: number | undefined) => b !== undefined && Math.abs(a - b) * 100 <= b * SOUND_PERCENT;
// The first bank whose number at least one other source confirms.
export function chooseRate(seen: Record<Source, Rates>, last: number | undefined, currency: Currency): { bank: Bank; rate: number } | null {
  for (const bank of ["alif", "dc"] as const) {
    const rate = seen[bank][currency];
    const others = [seen.nbt[currency], seen[bank === "alif" ? "dc" : "alif"][currency], last];
    if (rate !== undefined && others.some((other) => near(rate, other))) return { bank, rate };
  }
  return null;
}

let lastLook = 0;
// Reads the banks and keeps what changed. It never throws: a price then uses
// the rate already kept, or says that there is none.
export async function updateBankRates(db: D1Database, options: { now?: Date; fetch?: typeof fetch } = {}): Promise<void> {
  const now = options.now ?? new Date();
  if (options.fetch === undefined && Math.abs(now.getTime() - lastLook) < RECENT_MS) return;
  lastLook = now.getTime();
  try {
    const get = options.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
    const [alif, dc, nbt] = await Promise.all([
      look(get, PAGES.alif, readAlif), look(get, PAGES.dc, readDushanbeCity),
      look(get, PAGES.nbt + new Date(now.getTime() + 5 * 3_600_000).toISOString().slice(0, 10), readNationalBank),
    ]);
    const seen = { alif, dc, nbt };
    for (const currency of CURRENCIES) await keep(db, now, currency, seen);
  } catch { console.error("bank rate turn failed"); }
}

async function keep(db: D1Database, now: Date, currency: Currency, seen: Record<Source, Rates>): Promise<void> {
  const old = await db.prepare("SELECT rate_micros, observed_at, recorded_by, source_name FROM fx_rates WHERE base_currency = ? AND observed_at <= ? ORDER BY observed_at DESC, id DESC LIMIT 1")
    .bind(currency, now.toISOString()).first<{ rate_micros: number; observed_at: string; recorded_by: string; source_name: string }>();
  const age = old === null ? Infinity : now.getTime() - Date.parse(old.observed_at);
  const chosen = chooseRate(seen, age < LIFE_MS ? old?.rate_micros : undefined, currency);
  if (chosen === null) {
    if (currency === "CNY" && age > 24 * 3_600_000) await tellOwner(db, now);
    return;
  }
  const at = now.toISOString();
  if (old?.recorded_by === BANK_RATES && old.rate_micros === chosen.rate && old.source_name === chosen.bank && age < REPEAT_MS) return;
  const key = `fxbank_${currency}_${at.replace(/\D/g, "")}`;
  const shown = Object.fromEntries((Object.keys(PAGES) as Source[]).map((s) => [s, seen[s][currency] ?? null]));
  await runCreate(db, {
    table: "fx_rates", id: `fx_${crypto.randomUUID().replaceAll("-", "").slice(0, 22)}`, resourceType: "offer", credentialId: null,
    operation: { key, actor: BANK_RATES, action: BANK_RATE_ACTION, payloadHash: await digestToken(JSON.stringify([currency, chosen, shown])) },
    values: {
      base_currency: currency, quote_currency: "TJS", rate_micros: chosen.rate, source_name: chosen.bank, evidence_ref: key,
      observed_at: at, expires_at: new Date(now.getTime() + LIFE_MS).toISOString(), recorded_by: BANK_RATES,
    },
    audit: { base_currency: currency.toLowerCase(), rate_micros: chosen.rate },
    result: shown,
  });
  if (currency === "CNY") {
    await db.prepare("UPDATE owner_alerts SET state = 'RESOLVED', resolved_by = ?, resolved_at = ?, updated_at = ? WHERE dedupe_key = 'bank_rates' AND state <> 'RESOLVED'").bind(BANK_RATES, at, at).run();
  }
}

// Once, while it lasts: no bank has answered for a day.
async function tellOwner(db: D1Database, now: Date): Promise<void> {
  const at = now.toISOString();
  await db.prepare(`INSERT INTO owner_alerts (id, dedupe_key, category, severity, channel, title, summary, canonical_action_path, state, cooldown_until, created_at, updated_at)
    SELECT ?, 'bank_rates', 'source_degraded', 'material', 'telegram', 'Валюта курси янгиланмаяпти', 'Банклар бир кундан бери жавоб бермаяпти. Хитой нархи учун курсни «Молия»да ўзингиз ёзинг.', '/admin/finance', 'OPEN', ?, ?, ?
    WHERE NOT EXISTS (SELECT 1 FROM owner_alerts WHERE dedupe_key = 'bank_rates' AND state <> 'RESOLVED')`)
    .bind(`alt_${crypto.randomUUID().replaceAll("-", "").slice(0, 20)}`, at, at, at).run();
}

// The bank's answer behind a rate, instead of the owner's picture of it.
export const bankRateGate = (alias: string) => `(${alias}.recorded_by = '${BANK_RATES}' AND EXISTS (SELECT 1 FROM operation_journal bank
  WHERE bank.operation_key = ${alias}.evidence_ref AND bank.actor = '${BANK_RATES}' AND bank.action = '${BANK_RATE_ACTION}' AND bank.resource_id = ${alias}.id))`;
