// Shares the existing checkout locality directory; the selection is a
// pre-consent draft, not an issued offer, address, or bank operation.
import { useEffect, useState, type ReactNode } from "react";
import { z } from "zod";
import type { CustomerLocalityDirectory } from "@hsk-ai-shop/shared";
import { matchesLocality, readLocalityDirectory } from "../account/address-book/localityDirectory";
import { withCustomerReadDeadline } from "../account/customerRead";
import { formatTjs, type Lang } from "../locales";
import { formatDushanbeTime } from "../locales/dushanbe-time";

const localId = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const integer = z.number().int().safe();
const revision = integer.positive();
const pickupScope = z.object({
  ref: z.string(), quoteRevision: revision, boundCity: localId, sessionScope: z.string().regex(/^[a-f0-9]{64}$/),
});
const pickupState = pickupScope.extend({ locality: localId }).strict();
type PickupScope = z.infer<typeof pickupScope>;
const HISTORY_KEY = "shopPickupPreview";

export function readPickupDraft(scope: PickupScope | undefined, boundCity: string): string {
  if (!scope) return boundCity;
  try {
    const stored = pickupState.safeParse(window.history.state?.[HISTORY_KEY]);
    if (!stored.success) return boundCity;
    const entry = stored.data;
    return entry.ref === scope.ref && entry.quoteRevision === scope.quoteRevision && entry.boundCity === scope.boundCity &&
      entry.sessionScope === scope.sessionScope ? entry.locality : boundCity;
  } catch { return boundCity; }
}

export function savePickupDraft(scope: PickupScope | undefined, locality: string): void {
  if (!scope) return;
  try {
    // Checkout has already verified the current owner and quote. The history
    // entry is only a city hint, not proof of ownership or consent. Do not
    // store identity, credentials, recipient/contact, price or policy text.
    // The public draft-only scope cannot authenticate a request.
    const state: Record<string, unknown> = { ...window.history.state };
    if (locality === scope.boundCity) delete state.shopPickupPreview;
    else state[HISTORY_KEY] = { ...scope, locality };
    window.history.replaceState(state, "");
  } catch { /* Navigation/privacy settings cannot block the current draft. */ }
}

const copy = {
  tj: {
    change: "Шаҳри гирифтани молро иваз кунед", city: "Шаҳри гирифтани мол", filter: "Ҷустуҷӯи шаҳр",
    selected: "Шаҳри интихобшуда", wait: "Масир ва нарх санҷида мешаванд…", restore: "Бозгашт ба масири пешниҳод",
    unavailable: "Барои шаҳри интихобшуда ҳоло масир ё нархи тасдиқшаванда нест. Пардохт накунед.",
    choice: "Барои ин шаҳр чанд масир ҳаст. Пеш аз идома бо дастгирӣ масири дақиқро муайян кунед.",
    error: "Масирро санҷида натавонистем. Аз нав санҷед.", retry: "Аз нав санҷидан",
    preview: "Ҳисоби пешакӣ барои шаҳри интихобшуда", hold: "Ин пешниҳоди нав нест. Соҳиби мағоза бояд шартҳои ҳамин масирро тасдиқ кунад. Пардохт накунед.",
    point: "Нуқтаи гирифтани мол", until: "Муҳлати ҳисобшуда", supplier: "Арзиши мол", service: "Ҳаққи хизмат",
    direct: "Расонидан, алоҳида ба боркашон", deposit: "Расонидан ба маблағи мағоза дохил аст",
    total: "Ҷамъ барои мағоза", terms: "Шартҳои ҷорӣ", recipient: "Қабулкунанда", selectRecipient: "Қабулкунандаро интихоб кунед",
    noRecipient: "Барои ин шаҳр қабулкунандаи сабтшуда нест.", support: "Тамос бо дастгирӣ",
  },
  ru: {
    change: "Изменить город получения", city: "Город получения", filter: "Поиск города",
    selected: "Выбранный город", wait: "Проверяем маршрут и стоимость…", restore: "Вернуться к маршруту предложения",
    unavailable: "Для выбранного города пока нет подтверждённого маршрута или расчёта. Не оплачивайте.",
    choice: "Для города есть несколько маршрутов. Уточните подходящий маршрут в поддержке.",
    error: "Не удалось проверить маршрут. Попробуйте снова.", retry: "Проверить снова",
    preview: "Предварительный расчёт для выбранного города", hold: "Это не новое предложение. Владелец магазина должен подтвердить условия этого маршрута. Не оплачивайте.",
    point: "Пункт получения", until: "Расчётный срок", supplier: "Стоимость товара", service: "Плата за услугу",
    direct: "Доставка, отдельно перевозчику", deposit: "Доставка включена в сумму магазина",
    total: "Расчётная сумма магазина", terms: "Действующие условия", recipient: "Получатель", selectRecipient: "Выберите получателя",
    noRecipient: "Для этого города нет сохранённого получателя.", support: "Связаться с поддержкой",
  },
} as const;

export function CheckoutPickupChoice({ lang, selected, current, currentLabel, disabled, fetcher, choose, aside }: {
  lang: Lang; selected: string; current: string; currentLabel: string; disabled: boolean;
  fetcher: typeof fetch; choose: (id: string) => void; aside?: ReactNode;
}) {
  const t = copy[lang];
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<{ attempt: number; data: CustomerLocalityDirectory | null }>();
  const directory = result?.attempt === attempt ? result.data : undefined;
  useEffect(() => {
    if (!open || directory !== undefined) return;
    const controller = new AbortController();
    void readLocalityDirectory(controller.signal, fetcher)
      .then((data) => { if (!controller.signal.aborted) setResult({ attempt, data }); })
      .catch(() => { if (!controller.signal.aborted) setResult({ attempt, data: null }); });
    return () => controller.abort();
  }, [open, attempt, directory, fetcher]);
  const label = (row: CustomerLocalityDirectory["localities"][number]) => lang === "ru" ? row.label_ru : row.label_tj;
  const known = directory?.localities.find((row) => row.id === selected);
  const shown = (directory?.localities ?? []).filter((row) => row.id !== current && (row.id === selected || matchesLocality(row, filter)));
  return <div className="space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-x-5"><button type="button" disabled={disabled} aria-expanded={open} data-testid="checkout-pickup-open"
      className="min-h-11 text-sm font-medium text-cinnabar-dark disabled:opacity-65" onClick={() => setOpen((old) => !old)}>{t.change}</button>{aside}</div>
    {selected !== current && <p role="status" data-testid="checkout-pickup-selection" data-locality={selected} className="text-sm text-ink-secondary">
      {t.selected}{known ? `: ${label(known)}` : ""}</p>}
    {open && <div className="space-y-2 rounded-lg border border-divider p-3">
      {directory === undefined && <p role="status" className="text-sm">{t.wait}</p>}
      {directory === null && <p role="alert" className="text-sm">{t.error} <button type="button" className="min-h-11 text-cinnabar-dark" onClick={() => retry((x) => x + 1)}>{t.retry}</button></p>}
      {directory && <>
        <label className="block text-sm">{t.filter}<input type="search" value={filter} disabled={disabled}
          onChange={(event) => setFilter(event.target.value)} className="mt-2 min-h-11 w-full rounded-md border border-divider px-2 text-base" /></label>
        <label className="block text-sm font-semibold">{t.city}<select data-testid="checkout-pickup-locality" value={selected} disabled={disabled}
          onChange={(event) => choose(event.target.value)} className="mt-2 min-h-12 w-full rounded-md border border-divider bg-paper-raised px-2 text-base">
          <option value={current}>{currentLabel}</option>
          {selected !== current && !known && <option value={selected}>{t.selected}</option>}
          {shown.map((city) => <option key={city.id} value={city.id}>{label(city)}</option>)}
        </select></label>
      </>}
    </div>}
    {selected !== current && <button type="button" disabled={disabled} className="min-h-11 text-sm text-cinnabar-dark"
      data-testid="checkout-pickup-restore" onClick={() => { setFilter(""); choose(current); }}>{t.restore}</button>}
  </div>;
}

const previewShape = z.discriminatedUnion("state", [
  z.object({ state: z.literal("unavailable"), locality_id: localId }).strict(),
  z.object({ state: z.literal("choice_required"), locality_id: localId }).strict(),
  z.object({ state: z.literal("review_required"), order_revision: revision, quote_revision: revision, policy_version: revision,
    seller_legal_name: z.string(), terms_tj: z.string().min(1).max(10000), terms_ru: z.string().min(1).max(10000), locality_id: localId,
    locality_tj: z.string(), locality_ru: z.string(), pickup_point_name: z.string(), pickup_point_address: z.string(),
    earliest_delivery_days: revision, latest_delivery_days: revision, delivery_deadline_at: z.string().datetime(), currency: z.literal("TJS"),
    exact_total_minor: revision, service_fee_minor: integer.nonnegative(), supplier_tjs_minor: revision, freight_tjs_minor: revision,
    freight_deposit_minor: integer.nonnegative(), freight_mode: z.enum(["carrier_direct", "entrusted_agency_funds"]),
    recipients: z.array(z.object({ id: z.string(), revision, name: z.string(), masked_phone: z.string(), is_default: z.boolean() }).strict()).max(50),
  }).strict(),
]);

type Preview = z.infer<typeof previewShape>;
export function CheckoutPickupPreview({ lang, path, locality, orderRevision, quoteRevision, support, fetcher }: {
  lang: Lang; path: string; locality: string; orderRevision: number; quoteRevision: number;
  support: () => void; fetcher: typeof fetch;
}) {
  const t = copy[lang];
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<{ key: string; value: Preview | "error" }>();
  const [recipient, setRecipient] = useState("");
  const query = new URLSearchParams({ pickup_preview: locality, order_revision: String(orderRevision), quote_revision: String(quoteRevision) });
  const url = `${path}?${query}`;
  const key = `${url}:${attempt}`;
  const value = result?.key === key ? result.value : null;
  useEffect(() => {
    const controller = new AbortController();
    void withCustomerReadDeadline(controller.signal, async (signal) => {
      const response = await fetcher(url, {cache:"no-store", credentials:"same-origin", signal});
      if (!response.ok) throw new Error("pickup_preview_unavailable");
      const data = previewShape.parse(await response.json());
      if (data.locality_id !== locality || (data.state === "review_required" &&
        (data.order_revision !== orderRevision || data.quote_revision !== quoteRevision))) throw new Error("pickup_preview_identity");
      return data;
    }).then((data) => { if (!controller.signal.aborted) setResult({ key, value: data }); })
      .catch(() => { if (!controller.signal.aborted) setResult({ key, value: "error" }); });
    return () => controller.abort();
  }, [fetcher, key, url, locality, orderRevision, quoteRevision]);
  const mode = value && value !== "error" ? value.state : value ?? "loading";
  return <section data-testid="checkout-pickup-preview" data-state={mode} className="space-y-4">
    {!value ? <p role="status">{t.wait}</p> : value === "error" ? <p role="alert">{t.error}</p>
      : value.state === "unavailable" ? <p role="status">{t.unavailable}</p>
      : value.state === "choice_required" ? <p role="status">{t.choice}</p>
      : <>
        <h3 className="text-lg font-semibold">{t.preview}</h3>
        <p role="status" className="rounded-lg bg-card-surface p-3 text-sm">{t.hold}</p>
        <dl className="grid gap-3 text-sm">
          <div><dt className="font-semibold">{t.point}</dt><dd>{lang === "ru" ? value.locality_ru : value.locality_tj} · {value.pickup_point_name}</dd><dd>{value.pickup_point_address}</dd></div>
          <div><dt className="font-semibold">{t.until}</dt><dd><time dateTime={value.delivery_deadline_at}>{formatDushanbeTime(value.delivery_deadline_at, lang)}</time></dd></div>
          <div><dt>{t.supplier}</dt><dd>{formatTjs(value.supplier_tjs_minor)}</dd></div>
          <div><dt>{t.service}</dt><dd>{formatTjs(value.service_fee_minor)}</dd></div>
          <div><dt>{value.freight_mode === "carrier_direct" ? t.direct : t.deposit}</dt><dd data-testid="checkout-pickup-preview-freight">{formatTjs(value.freight_tjs_minor)}</dd></div>
          <div><dt className="font-semibold">{t.total}</dt><dd className="font-semibold" data-testid="checkout-pickup-preview-total">{formatTjs(value.exact_total_minor)}</dd></div>
        </dl>
        {value.recipients.length ? <label className="block text-sm font-semibold">{t.recipient}
          <select data-testid="checkout-pickup-preview-recipient" value={recipient}
            onChange={(e) => setRecipient(e.target.value)} className="mt-2 min-h-12 w-full rounded-md border border-divider bg-paper-raised px-2 text-base">
            <option value="">{t.selectRecipient}</option>
            {value.recipients.map((person) => <option key={person.id} value={person.id}>{person.name} · {person.masked_phone}</option>)}
          </select>
        </label> : <p className="text-sm">{t.noRecipient}</p>}
        <details className="text-sm"><summary className="cursor-pointer py-2 font-semibold">{t.terms} · {value.seller_legal_name} · №{value.policy_version}</summary>
          <p className="whitespace-pre-wrap break-words">{lang === "ru" ? value.terms_ru : value.terms_tj}</p>
        </details>
      </>}
    {value === "error" && <button type="button" onClick={() => retry((n) => n + 1)} className="min-h-11 text-cinnabar-dark">{t.retry}</button>}
    <button type="button" onClick={support} className="min-h-11 text-cinnabar-dark">{t.support}</button>
  </section>;
}
