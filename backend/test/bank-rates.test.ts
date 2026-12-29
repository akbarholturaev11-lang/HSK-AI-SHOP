// The banks' own rates instead of one the owner types (owner decision
// 2026-12-29). The pages here have the shape the banks served that day.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { chooseRate, readAlif, readDushanbeCity, readNationalBank, updateBankRates } from "../src/pricing/bank-rates";
import { getLatestVerifiedFxRate } from "../src/pricing/quote";
import { recoverableFxGate } from "../src/quotes/checkout-fx-gate";
import { applyMigrations, localD1 } from "./helpers";

const kind = (buy: string, sell: string) => `\\"buy\\":\\"${buy}\\",\\"sell\\":\\"${sell}\\"`;
const alif = (cny = "1.4087", usd = "9.2500") => `<html><script>self.x=[1,"{\\"USD\\":{\\"createdAt\\":\\"2026-12-29 14:26:35\\",\\"title\\":\\"USD\\",\\"nbtValue\\":\\"9.2489\\",\\"moneyTransfer\\":{${kind("9.1500", usd)}},\\"nonCash\\":{${kind("9.1500", usd)}},\\"standard\\":{${kind("9.1500", "9.9999")}}},\\"CNY\\":{\\"createdAt\\":\\"2026-12-29 14:26:37\\",\\"title\\":\\"CNY\\",\\"nbtValue\\":\\"1.3836\\",\\"moneyTransfer\\":{${kind("1.3442", "1.1111")}},\\"nonCash\\":{${kind("1.3442", cny)}}}}"]</script></html>`;
const line = (code: string, buy: string, sell: string) => `<div class="kurspublish_leftside__body_items"> <span class="kurspublish_leftside__body_items_info-code"><span class="disnone">(</span>${code}<span class="disnone">)</span></span> </div>
  <span class="kurspublish_leftside__body_items-buy "> ${buy} TJS </span> <span class="kurspublish_leftside__body_items-sell"> ${sell} TJS </span> </div>`;
const dc = (cny = "1.4000", usd = "9.2600") => `<div id="rateList">${line("CNY", "1.3600", cny)}${line("USD", "9.1800", usd)}</div>`;
const nbt = (cny = "1.3836", usd = "9.2489") => `<ValCurs>${[["USD", "US Dollar", usd], ["CNY", "Chinese Yuan", cny]].map(([c, n, v]) => `<Valute ID="1">\n <CharCode>${String(c)}</CharCode>\n <Nominal>1</Nominal>\n <Name>${String(n)}</Name>\n <Value>${String(v)}</Value>\n</Valute>`).join("")}</ValCurs>`;

it("reads what each bank shows, and nothing from a changed page", () => {
  expect(readAlif(alif())).toEqual({ CNY: 1_408_700, USD: 9_250_000 });
  expect(readDushanbeCity(dc())).toEqual({ CNY: 1_400_000, USD: 9_260_000 });
  expect(readNationalBank(nbt())).toEqual({ CNY: 1_383_600, USD: 9_248_900 });
  for (const read of [readAlif, readDushanbeCity, readNationalBank]) expect(read("<html>CNY 1.40</html>")).toEqual({});
  // A currency without its own number never borrows the next one's.
  expect(readAlif(alif().replace(`\\"nonCash\\":{${kind("9.1500", "9.2500")}},`, ""))).toEqual({ CNY: 1_408_700 });
  expect(readDushanbeCity(dc().replace(" 1.4000 TJS ", " — "))).toEqual({ USD: 9_260_000 });
  expect(readNationalBank(nbt().replace("<Nominal>1</Nominal>\n <Name>Chinese", "<Nominal>10</Nominal>\n <Name>Chinese"))).toEqual({ USD: 9_248_900 });
});

it("takes Alif first, Dushanbe City next, and no number that nobody confirms", () => {
  const seen = (a?: number, d?: number, n?: number) => ({ alif: a ? { CNY: a } : {}, dc: d ? { CNY: d } : {}, nbt: n ? { CNY: n } : {} });
  expect(chooseRate(seen(1_408_700, 1_400_000, 1_383_600), undefined, "CNY")).toEqual({ bank: "alif", rate: 1_408_700 });
  expect(chooseRate(seen(undefined, 1_400_000, 1_383_600), undefined, "CNY")).toEqual({ bank: "dc", rate: 1_400_000 });
  expect(chooseRate(seen(14_087_000, 1_400_000, 1_383_600), undefined, "CNY")).toEqual({ bank: "dc", rate: 1_400_000 });
  expect(chooseRate(seen(1_408_700), 1_395_000, "CNY")).toEqual({ bank: "alif", rate: 1_408_700 });
  expect(chooseRate(seen(1_408_700), undefined, "CNY")).toBeNull();
  expect(chooseRate(seen(undefined, undefined, 1_383_600), 1_395_000, "CNY")).toBeNull();
});

describe("in the Shop", () => {
  let mf: Miniflare, db: D1Database;
  beforeEach(async () => { ({ mf, db } = await localD1()); await applyMigrations(db); });
  afterEach(async () => { await mf?.dispose(); });
  const T = Date.parse("2026-12-29T10:00:00.000Z"), at = (hours: number) => new Date(T + hours * 3_600_000);
  const asked: string[] = [];
  const banks = (pages: { alif?: string; dc?: string; nbt?: string }) => (async (input: RequestInfo | URL) => {
    const url = String(input); asked.push(url);
    const page = url.includes("alif.tj") ? pages.alif : url.includes("dc.tj") ? pages.dc : pages.nbt;
    if (page === undefined) throw new Error("no answer");
    return new Response(page);
  }) as typeof fetch;
  const all = { alif: alif(), dc: dc(), nbt: nbt() };
  const rows = async () => (await db.prepare("SELECT base_currency AS c, rate_micros AS r, source_name AS bank FROM fx_rates ORDER BY observed_at, base_currency").all()).results;

  it("keeps a rate with every bank's answer behind it, good enough for a price", async () => {
    await updateBankRates(db, { now: at(0), fetch: banks(all) });
    expect(await rows()).toEqual([{ c: "CNY", r: 1_408_700, bank: "alif" }, { c: "USD", r: 9_250_000, bank: "alif" }]);
    expect(asked.at(-1)).toMatch(/date=2026-12-29$/);
    const rate = await getLatestVerifiedFxRate(db, "CNY", at(1));
    expect(rate).toMatchObject({ rate_micros: 1_408_700, expires_at: at(96).toISOString() });
    const trusted = (id: string | undefined) => db.prepare(`SELECT 1 AS yes FROM fx_rates f WHERE f.id = ? AND ${recoverableFxGate("f")}`).bind(id ?? "").first("yes");
    expect(await trusted(rate?.id)).toBe(1);
    expect(JSON.parse((await db.prepare("SELECT result FROM operation_journal WHERE operation_key = ?").bind(rate?.evidence_ref ?? "").first<string>("result")) ?? "")).toEqual({ alif: 1_408_700, dc: 1_400_000, nbt: 1_383_600 });
    // A row that only calls itself a bank's is not one.
    await db.prepare(`INSERT INTO fx_rates (id, base_currency, rate_micros, source_name, evidence_ref, observed_at, expires_at, recorded_by, last_operation_key)
      VALUES ('fx_forged', 'CNY', 1000000, 'alif', ?, ?, ?, 'service:bank-rates', 'forged-rate-0001')`).bind(rate?.evidence_ref ?? "", at(1).toISOString(), at(90).toISOString()).run();
    expect(await trusted("fx_forged")).toBeNull();
  });

  it("writes only what changed, or once in twelve hours to stay in force", async () => {
    await updateBankRates(db, { now: at(0), fetch: banks(all) });
    await updateBankRates(db, { now: at(1), fetch: banks(all) });
    expect(await rows()).toHaveLength(2);
    await updateBankRates(db, { now: at(2), fetch: banks({ ...all, alif: alif("1.4101") }) });
    expect((await rows()).slice(2)).toEqual([{ c: "CNY", r: 1_410_100, bank: "alif" }]);
    await updateBankRates(db, { now: at(15), fetch: banks({ ...all, alif: alif("1.4101") }) });
    expect(await rows()).toHaveLength(5);
  });

  it("goes on without a bank, and tells the owner once when none answers for a day", async () => {
    const alerts = async () => (await db.prepare("SELECT title, state FROM owner_alerts").all()).results;
    await updateBankRates(db, { now: at(0), fetch: banks({ dc: dc(), nbt: nbt() }) });
    expect((await rows())[0]).toEqual({ c: "CNY", r: 1_400_000, bank: "dc" });
    await updateBankRates(db, { now: at(20), fetch: banks({}) });
    expect(await alerts()).toEqual([]);
    expect((await getLatestVerifiedFxRate(db, "CNY", at(20)))?.rate_micros).toBe(1_400_000);
    for (const hour of [25, 26]) await updateBankRates(db, { now: at(hour), fetch: banks({ nbt: nbt() }) });
    expect(await alerts()).toEqual([{ title: "Валюта курси янгиланмаяпти", state: "OPEN" }]);
    await updateBankRates(db, { now: at(27), fetch: banks(all) });
    expect(await alerts()).toEqual([{ title: "Валюта курси янгиланмаяпти", state: "RESOLVED" }]);
  });
});
