// S11.02: all open orders, oldest first, and the finished ones. Each row says
// what the order waits for and opens the section where that is done.
import { ownerOrdersSchema, type OwnerOrder, type OwnerOrderView } from "@hsk-ai-shop/shared";
import { formatTjs, type Lang } from "../../locales";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";
import { ownerCommerceRecordPath } from "../queue-record";

const STAGES = {
  problem: "Муаммо бор, текширинг", quote: "Нарх ҳисоблаш керак", decision: "Мижоз жавоби кутилмоқда", payment: "Тўлов кутилмоқда",
  payment_review: "Тўловни текшириш керак", refund: "Пул қайтариш кутилмоқда", purchase: "Харид қилиш керак", cargo: "Карго кутилмоқда", transit: "Йўлда",
  handover: "Топшириш керак", completed: "Якунланган", cancelled: "Бекор қилинган", expired: "Муддати ўтган",
} as const;
export type OrderStage = keyof typeof STAGES;

export function orderStage(o: Pick<OwnerOrder, "order_status" | "payment_state" | "procurement_state" | "logistics_state">): OrderStage {
  if (o.order_status === "completed" || o.order_status === "cancelled" || o.order_status === "expired") return o.payment_state === "refund_pending" ? "refund" : o.order_status;
  if ([o.order_status, o.payment_state, o.procurement_state, o.logistics_state].includes("exception")) return "problem";
  if (o.payment_state === "refund_pending") return "refund";
  if (o.order_status === "inquiry_submitted" || o.order_status === "quote_pending") return "quote";
  if (o.order_status === "quote_ready") return "decision";
  if (o.payment_state === "pending_verification" || o.payment_state === "partially_paid") return "payment_review";
  if (o.order_status === "awaiting_payment") return "payment";
  if (o.procurement_state !== "purchased") return "purchase";
  if (o.logistics_state === "not_started") return "cargo";
  return o.logistics_state === "cargo_accepted" || o.logistics_state === "in_transit" ? "transit" : "handover";
}

function stagePath(stage: OrderStage, ref: string): string {
  if (stage === "refund") return "/admin/refunds";
  if (stage === "cargo" || stage === "transit" || stage === "handover") return "/admin/batches";
  return ownerCommerceRecordPath(stage === "payment" || stage === "payment_review" ? "payments" : stage === "purchase" ? "purchase" : "quotes", ref) ?? "/admin/quotes";
}

const day = new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Dushanbe" });
const waiting: readonly OrderStage[] = ["problem", "quote", "payment_review", "refund", "purchase", "handover"];

export function OrderRows({ orders, navigate }: { orders: readonly OwnerOrder[]; navigate?: ((path: string) => void) | undefined }) {
  return <ul>{orders.map((order) => {
    const stage = orderStage(order), path = stagePath(stage, order.order_ref);
    return <li key={order.order_ref} data-order-stage={stage}><a href={path} onClick={(event) => {
      if (!navigate || event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      event.preventDefault(); navigate(path);
    }} className="flex min-h-16 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-divider px-2 py-3">
      <span className="min-w-0 flex-1 basis-52"><strong className="line-clamp-2 [overflow-wrap:anywhere]">{order.label ?? order.order_ref}</strong>
        <span className="mt-0.5 block text-xs text-ink-secondary">{order.order_ref} · {order.quantity} дона · {day.format(new Date(order.created_at))}</span></span>
      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${waiting.includes(stage) ? "bg-gold-soft text-gold-ink" : "bg-card-surface text-ink-secondary"}`}>{STAGES[stage]}</span>
      <span className={`ml-auto text-right text-sm font-semibold tabular-nums sm:ml-0 sm:w-24 ${order.total_tjs_minor === null ? "hidden sm:block" : ""}`}>{order.total_tjs_minor === null ? "—" : formatTjs(order.total_tjs_minor)}</span>
    </a></li>;
  })}</ul>;
}

export function OrderList({ view, query, lang, navigate }: { view: OwnerOrderView; query: string; lang: Lang; navigate?: ((path: string) => void) | undefined }) {
  const state = useOwnerRead(`/api/v1/owner/orders?view=${view}`, ownerOrdersSchema, 12_000);
  if (state.status !== "ready") return <OwnerReadMessage lang={lang} state={state} rows={4} uzbek />;
  const needle = query.trim().toLowerCase();
  const orders = state.data.items.filter((order) => !needle || `${order.order_ref} ${order.label ?? ""}`.toLowerCase().includes(needle));
  return <>
    {orders.length ? <OrderRows orders={orders} navigate={navigate} />
      : <p className="px-2 py-5 text-sm text-ink-secondary">{needle ? "Бундай буюртма топилмади." : view === "active" ? "Ҳозир очиқ буюртма йўқ." : "Ҳали якунланган буюртма йўқ."}</p>}
    {state.data.has_more && <p className="mt-3 px-2 text-sm text-ink-secondary">{view === "active" ? "Энг эски 100 та буюртма кўрсатилди." : "Охирги 100 та буюртма кўрсатилди."}</p>}
  </>;
}
