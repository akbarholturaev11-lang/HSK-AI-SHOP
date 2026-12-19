import { z } from "zod";
import type { Lang } from "./access/copy";
import { useOwnerRead } from "./OwnerReadSections";

const quoteSchema = z.object({ items: z.array(z.object({
  order_ref: z.string(), label: z.string(), quantity: z.number().int(), quote_revision: z.number().int(),
  quote_status: z.string().nullable(), currency: z.string().nullable(), total_minor: z.number().nullable(),
  expires_at: z.string().nullable(), draft_status: z.string().nullable(), cost_verified: z.number().nullable(),
}).strict()).max(50) }).strict();
const paymentSchema = z.object({ items: z.array(z.object({
  order_ref: z.string(), currency: z.string(), due_minor: z.number(), payment_state: z.string(),
  verified_minor: z.number().nullable(),
}).strict()).max(50) }).strict();
const refundSchema = z.object({ items: z.array(z.object({
  row_ref: z.string(), order_ref: z.string(), currency: z.string(), amount_minor: z.number(), status: z.string(),
}).strict()).max(50) }).strict();

type Area = "quotes" | "payments" | "refunds";
const copy = {
  ru: {
    quotes: "Предложения по запросам",
    payments: "Проверенные сведения об оплате",
    refunds: "Записи о возвратах",
    note: "Только просмотр сохранённых данных.",
    empty: "Пока нет сохранённых записей.",
    fail: "Не удалось загрузить данные.",
    loading: "Загрузка…",
    pending: "Предложение ещё не выдано",
    expired: "Срок предложения истёк",
    draft: "Черновик сохранён",
    due: "Сумма по инструкции",
    verified: "Подтверждено банком",
    unknown: "Нет подтверждения",
    verifiedRefund: "Перевод подтверждён",
    pendingRefund: "Перевод не подтверждён",
  },
  tj: {
    quotes: "Пешниҳодҳо аз рӯи дархостҳо",
    payments: "Далелҳои пардохт",
    refunds: "Сабтҳои баргардониш",
    note: "Танҳо дидани маълумоти сабтшуда.",
    empty: "Ҳоло сабт мавҷуд нест.",
    fail: "Маълумот бор нашуд.",
    loading: "Боргирӣ…",
    pending: "Пешниҳод ҳоло омода нест",
    expired: "Мӯҳлати пешниҳод ба охир расид",
    draft: "Лоиҳа нигоҳ дошта шуд",
    due: "Маблағ аз рӯи дастур",
    verified: "Бонк тасдиқ кард",
    unknown: "Тасдиқ нашудааст",
    verifiedRefund: "Интиқол тасдиқ шуд",
    pendingRefund: "Интиқол тасдиқ нашудааст",
  },
} as const;
const amount = (value: number, currency: string) => `${(value / 100).toFixed(2)} ${currency}`;

function Quotes({ lang }: { lang: Lang }) {
  const state = useOwnerRead("/api/v1/owner/custom-commerce/quotes", quoteSchema);
  const t = copy[lang];
  return <ReadSection lang={lang} area="quotes" state={state.status} count={state.status === "ready" ? state.data.items.length : 0}>
    {state.status === "ready" && state.data.items.map((row) => {
      const expiry = row.expires_at === null ? NaN : Date.parse(row.expires_at);
      const expired = row.quote_status === "expired" || (Number.isFinite(expiry) && expiry <= Date.now());
      const valid = (row.quote_status === "issued" || row.quote_status === "accepted") &&
        !expired && row.currency === "TJS" && row.total_minor !== null && Number.isFinite(expiry);
      return <li key={row.order_ref} className="rounded-lg border border-divider p-4">
        <strong>{row.label}</strong><p>{row.order_ref} · {row.quantity}</p>
        {valid && row.currency !== null && row.total_minor !== null
          ? <p>{amount(row.total_minor, row.currency)} · v{row.quote_revision} · {row.expires_at}</p>
          : <p>{expired ? t.expired : row.draft_status ? t.draft : t.pending}</p>}
      </li>;
    })}
  </ReadSection>;
}

function Payments({ lang }: { lang: Lang }) {
  const state = useOwnerRead("/api/v1/owner/custom-commerce/payments", paymentSchema);
  const t = copy[lang];
  return <ReadSection lang={lang} area="payments" state={state.status} count={state.status === "ready" ? state.data.items.length : 0}>
    {state.status === "ready" && state.data.items.map((row) => <li key={row.order_ref} className="rounded-lg border border-divider p-4">
      <strong>{row.order_ref}</strong>
      <p>{t.due}: {amount(row.due_minor, row.currency)}</p>
      <p>{t.verified}: {row.verified_minor === null ? t.unknown : amount(row.verified_minor, row.currency)}</p>
    </li>)}
  </ReadSection>;
}

function Refunds({ lang }: { lang: Lang }) {
  const state = useOwnerRead("/api/v1/owner/custom-commerce/refunds", refundSchema);
  const t = copy[lang];
  return <ReadSection lang={lang} area="refunds" state={state.status} count={state.status === "ready" ? state.data.items.length : 0}>
    {state.status === "ready" && state.data.items.map((row) => <li key={row.row_ref} className="rounded-lg border border-divider p-4">
      <strong>{row.order_ref}</strong><p>{amount(row.amount_minor, row.currency)}</p>
      <p>{row.status === "verified_refund" ? t.verifiedRefund : t.pendingRefund}</p>
    </li>)}
  </ReadSection>;
}

function ReadSection({ lang, area, state, count, children }: {
  lang: Lang; area: Area; state: "loading" | "failed" | "ready"; count: number; children: React.ReactNode;
}) {
  const t = copy[lang];
  return <section data-testid={`custom-commerce-${area}`} className="space-y-4">
    <header><h2 className="text-lg font-semibold">{t[area]}</h2><p className="text-sm text-muted">{t.note}</p></header>
    {state === "loading" ? <p role="status">{t.loading}</p>
      : state === "failed" ? <p role="alert">{t.fail}</p>
      : count === 0 ? <p>{t.empty}</p>
      : <ul className="space-y-2">{children}</ul>}
  </section>;
}

export function CustomCommerceEvidence({ lang, area }: { lang: Lang; area: Area }) {
  return area === "quotes" ? <Quotes lang={lang} /> : area === "payments" ? <Payments lang={lang} /> : <Refunds lang={lang} />;
}
