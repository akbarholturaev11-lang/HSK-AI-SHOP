// What the owner and a buyer hear because time has passed, not because somebody
// wrote something (PLAN S16.02a, S07.01i). The hourly turn asks; every answer
// has its own name, so nothing is said twice in one window. Counted from the
// records themselves: no AI, and no number the Shop does not know.
import { summarizeLedger } from "../finance/ledger";
import { emitCommittedCustomerNotification } from "../notifications/events";
import { readOverview } from "../overview";
import type { OwnerNotice } from "../parent/owner-notices";

const HOUR = 3_600_000, DAY = 24 * HOUR, DUSHANBE = 5 * HOUR;
const MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"] as const;
const iso = (ms: number) => new Date(ms).toISOString();
const somoni = (minor: number) => `${(minor / 100).toFixed(minor % 100 === 0 ? 0 : 2).replace(".", ",")} сомони`;
// The Shop's day starts at midnight in Dushanbe (UTC+5, no daylight saving).
const local = (ms: number) => new Date(ms + DUSHANBE);
const dayName = (ms: number) => `${local(ms).getUTCDate()} ${MONTHS[local(ms).getUTCMonth()] ?? ""}`;

interface Period { ref: string; title: string; from: number; to: number; daily: boolean }

// The morning after a day, the two days after a week, the three days after a month.
function duePeriods(now: Date): Period[] {
  const here = local(now.getTime()), hour = here.getUTCHours();
  if (hour < 9 || hour > 21) return [];
  const today = Date.UTC(here.getUTCFullYear(), here.getUTCMonth(), here.getUTCDate()) - DUSHANBE;
  const key = (ms: number) => local(ms).toISOString().slice(0, 10).replaceAll("-", "");
  const due: Period[] = [];
  if (hour < 12) due.push({ ref: `report_day_${key(today - DAY)}`, title: `Кеча, ${dayName(today - DAY)}`, from: today - DAY, to: today, daily: true });
  const sinceMonday = (here.getUTCDay() + 6) % 7, monday = today - sinceMonday * DAY;
  if (sinceMonday < 2) due.push({ ref: `report_week_${key(monday)}`, title: `Ўтган ҳафта, ${dayName(monday - 7 * DAY)} – ${dayName(monday - DAY)}`, from: monday - 7 * DAY, to: monday, daily: false });
  if (here.getUTCDate() <= 3) {
    const start = Date.UTC(here.getUTCFullYear(), here.getUTCMonth() - 1, 1) - DUSHANBE, end = Date.UTC(here.getUTCFullYear(), here.getUTCMonth(), 1) - DUSHANBE;
    due.push({ ref: `report_month_${key(start).slice(0, 6)}`, title: `Ўтган ой, ${MONTHS[local(start).getUTCMonth()] ?? ""}`, from: start, to: end, daily: false });
  }
  return due;
}

async function report(db: D1Database, p: Period, now: Date): Promise<OwnerNotice | null> {
  const [made, money] = await Promise.all([
    db.prepare(`SELECT (SELECT count(*) FROM orders WHERE created_at >= ?1 AND created_at < ?2) AS orders,
      (SELECT count(*) FROM warehouse_releases WHERE handed_over_at >= ?1 AND handed_over_at < ?2) AS handed_over`).bind(iso(p.from), iso(p.to)).first<{ orders: number; handed_over: number }>(),
    summarizeLedger(db, { currency: "TJS", fromEffectiveAt: iso(p.from), toEffectiveAt: iso(p.to - 1) }),
  ]);
  const lines: string[] = [];
  const say = (label: string, value: number, text = String(value)) => { if (value !== 0) lines.push(`${label}: ${text}`); };
  say("Янги буюртма", made?.orders ?? 0);
  say("Топширилган буюртма", made?.handed_over ?? 0);
  say("Тушган пул", money.actual_cash_inflows_minor, somoni(money.actual_cash_inflows_minor));
  say("Чиққан пул", money.actual_cash_outflows_minor, somoni(money.actual_cash_outflows_minor));
  say("Соф фойда", money.net_profit_minor, somoni(money.net_profit_minor));
  if (p.daily) {
    const [overview, stale] = await Promise.all([readOverview(db, now),
      db.prepare("SELECT count(DISTINCT sku_id) AS n FROM offers WHERE status = 'PUBLISHED' AND expires_at < ?").bind(iso(now.getTime() + DAY)).first<{ n: number }>()]);
    const counts = Object.assign({}, ...overview.sections.map((s) => s.counts ?? {})) as Record<string, number | undefined>;
    say("Сизни кутаётган иш", ["payments_to_confirm", "refunds_due", "to_purchase", "to_quote", "support_open"].reduce((sum, name) => sum + (counts[name] ?? 0), 0));
    say("Нархи бугун эскирадиган товар", stale?.n ?? 0);
    if ((stale?.n ?? 0) > 0) lines.push("Агентга «нархларни текшир» деб ёзинг, акс ҳолда улар сайтдан йўқолади.");
    // A day without anything to tell is not told.
    if (lines.length === 0) return null;
  } else if (lines.length === 0) lines.push("Буюртма бўлмади.");
  return { ref: p.ref, text: [p.title, ...lines].join("\n") };
}

// Nobody has come for the order for three days; a parcel has missed its day.
const AGED = [
  `SELECT 'pickup72_' || w.id AS ref, 'Мижоз буюртмасини 3 кундан бери олиб кетмади: ' || w.order_ref AS text FROM warehouse_releases w
    WHERE w.status = 'ready_for_pickup' AND w.handover_mode = 'self_pickup' AND w.updated_at <= ?1 AND w.updated_at >= ?2`,
  `SELECT 'late_' || p.id || '_' || replace(substr(p.eta_at, 1, 10), '-', '') AS ref, 'Юк муддатида келмади: ' || p.order_ref AS text FROM cargo_parcels p
    WHERE p.dispatched_at IS NOT NULL AND p.arrived_at IS NULL AND p.custody_state <> 'held_disputed' AND p.eta_at <= ?1 AND p.eta_at >= ?2`,
];

export async function timedOwnerNotices(db: D1Database, now: Date, told: (refs: readonly string[]) => Promise<ReadonlySet<string>>): Promise<OwnerNotice[]> {
  const ms = now.getTime(), [waits, late] = AGED;
  const aged = (await db.batch<OwnerNotice>([
    db.prepare(waits ?? "").bind(iso(ms - 3 * DAY), iso(ms - 30 * DAY)),
    db.prepare(late ?? "").bind(iso(ms - DAY), iso(ms - 60 * DAY)),
  ])).flatMap((r) => r.results);
  const periods = duePeriods(now), known = await told([...aged.map((n) => n.ref), ...periods.map((p) => p.ref)]);
  const reports = await Promise.all(periods.filter((p) => !known.has(p.ref)).map((p) => report(db, p, now)));
  return [...aged.filter((n) => !known.has(n.ref)), ...reports.filter((n) => n !== null)];
}

const WAITS_FOR_YOU = {
  titleTj: "Фармоиши шумо дар анбор интизор аст", bodyTj: "Фармоишро аз нуқтаи супориш гирифта баред. Суроғаро дар мағоза бинед.",
  titleRu: "Ваш заказ ждёт вас на складе", bodyRu: "Заберите заказ в пункте выдачи. Адрес — в магазине.",
};

// S07.01i: one reminder, a day after the order became ready. By day only.
export async function remindBuyersToCollect(db: D1Database, now: Date): Promise<number> {
  const ms = now.getTime(), hour = local(ms).getUTCHours();
  if (hour < 9 || hour > 20) return 0;
  const { results } = await db.prepare(`SELECT w.id, w.order_ref, w.authorized_customer_ref AS customer_id FROM warehouse_releases w
    WHERE w.status = 'ready_for_pickup' AND w.handover_mode = 'self_pickup' AND w.updated_at <= ?1 AND w.updated_at >= ?2
      AND (NOT EXISTS (SELECT 1 FROM reviewed_warehouse_pickup m0 WHERE m0.release_id = w.id)
        OR EXISTS (SELECT 1 FROM supported_reviewed_pickup_releases m WHERE m.release_id = w.id))
      AND NOT EXISTS (SELECT 1 FROM operation_journal j WHERE j.operation_key = 'notice.pickup24.' || w.id) ORDER BY w.updated_at, w.id LIMIT 25`)
    .bind(iso(ms - DAY), iso(ms - 30 * DAY)).all<{ id: string; order_ref: string; customer_id: string }>();
  let reminded = 0;
  for (const w of results) {
    const notice = await emitCommittedCustomerNotification(db, {
      operationKey: `notice.pickup24.${w.id}`, actor: "system", customerId: w.customer_id, eventType: "order.ready_for_pickup",
      resourceType: "order", resourceId: w.order_ref, targetRoute: `/orders/${w.order_ref}`, copy: WAITS_FOR_YOU,
    }, now);
    if (notice.ok) reminded++;
  }
  return reminded;
}
