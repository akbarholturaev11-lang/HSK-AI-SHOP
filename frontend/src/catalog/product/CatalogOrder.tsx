// The order screen of goods the Shop buys in China for the customer (S01.03,
// S04.03a, owner decision 2026-12-29). It sends the same request as «Заказ из
// Китая», already filled in; the exact price, the fee and the terms come later,
// before payment.
import { useState } from "react";
import type { PublicProductDetailResponse } from "@hsk-ai-shop/shared";
import { CheckoutFrame } from "../../inquiry/CheckoutFrame";
import { sendCustomerRequest, type CustomerRequestReceipt } from "../../inquiry/requests-api";
import { formatTemplate, formatTjs, getMessages, type Lang } from "../../locales";
import { Button, OfflineBanner } from "../../ui";
import { rememberCatalogDraft, type CatalogDraft } from "./catalog-draft";
import { productGallery } from "./photos";
import type { ProductRouteAvailability } from "./ProductRouteState";

// The agent finds the seller's page by this address, on whatever host it was sent.
const SHOP_ADDRESS = "https://shop.hskai.app";

const COPY = {
  tj: {
    title: "Фармоиш аз Чин", pack: "{n}-донагӣ", quantity: "Миқдор", about: "Нархи тахминӣ", delivery: "Расонидан", days: "тақрибан {min}–{max} рӯз",
    note: "Хизматрасонӣ ва карго алоҳида. Ҳоло пардохт лозим нест.",
    order: "Фармоиш додан", sending: "Фиристода мешавад…", signIn: "Ворид шуда фармоиш додан", retry: "Боз кӯшиш кардан",
    checking: "Мол санҷида мешавад", none: "Аввал молро дар каталог интихоб кунед.", failed: "Мол санҷида нашуд.", gone: "Ин мол ҳоло дастрас нест.",
    session: "Ҳисоб санҷида нашуд.", closed: "Аз ин ҳисоб ҳоло фармоиш додан мумкин нест.",
    unsure: "Ҷавоб нарасид. Боз як бор пахш кунед.", error: "Фиристода нашуд. Боз кӯшиш кунед.",
  },
  ru: {
    title: "Заказ из Китая", pack: "по {n} шт.", quantity: "Количество", about: "Примерная цена", delivery: "Доставка", days: "примерно {min}–{max} дней",
    note: "Услуга и карго отдельно. Сейчас платить не нужно.",
    order: "Заказать", sending: "Отправляем…", signIn: "Войти и заказать", retry: "Повторить",
    checking: "Проверяем товар", none: "Сначала выберите товар в каталоге.", failed: "Не удалось проверить товар.", gone: "Этого товара сейчас нет.",
    session: "Не удалось проверить аккаунт.", closed: "С этого аккаунта пока нельзя заказать.",
    unsure: "Ответ не пришёл. Нажмите ещё раз.", error: "Не отправилось. Попробуйте ещё раз.",
  },
} as const;

export type CatalogOrderAccount = { state: "checking" | "guest" | "closed" | "unavailable" } | { state: "ready"; ownerKey: string };

export function CatalogOrder({ draft, product, loadingState, lang, offline, account, onBack, onRetry, onSignIn, onRetryAccount, onSent }: {
  draft: CatalogDraft | null; product: PublicProductDetailResponse | null;
  loadingState: ProductRouteAvailability | "ready"; lang: Lang; offline: boolean; account: CatalogOrderAccount;
  onBack: () => void; onRetry: () => void; onSignIn: () => void; onRetryAccount: () => void;
  onSent: (ownerKey: string, receipt: CustomerRequestReceipt) => void;
}) {
  const t = COPY[lang], ru = lang === "ru";
  // The exact request of an earlier attempt: repeating it can never order twice.
  const [attempt, setAttempt] = useState(draft?.attempt);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const sku = product?.product_id === draft?.productId ? product?.skus.find((s) => s.sku_id === draft?.skuId) : undefined;
  const offer = sku?.offers.find((o) => o.channel === "china" && o.action?.kind === "preorder" && o.price_tjs_minor !== null);
  // The variant's own first photo, at the address the product page has it.
  const photo = product && sku?.media.length ? productGallery(product, sku)[0] : undefined;
  // A single piece needs no word about its pack.
  const variant = sku ? [...Object.entries(sku.attributes).map(([key, value]) => sku.names?.[key]?.[lang] ?? value), ...(sku.pack_qty > 1 ? [formatTemplate(t.pack, { n: String(sku.pack_qty) })] : [])] : [];
  const loading = draft !== null && loadingState === "loading";

  const send = async (ownerKey: string) => {
    if (!draft || !product || !sku || sending) return;
    const request = attempt?.ownerKey === ownerKey ? attempt : {
      ownerKey, key: crypto.randomUUID(), sourceUrl: `${SHOP_ADDRESS}/p/${product.slug}?sku=${sku.sku_id}`,
      query: [ru ? product.title_ru : product.title_tj, ...variant].join(" · "),
    };
    setAttempt(request);
    // Before the request: a reload during it can also lose the answer.
    rememberCatalogDraft({ ...draft, attempt: request });
    setSending(true);
    setProblem(null);
    try {
      const receipt = await sendCustomerRequest({ query: request.query, quantity: draft.quantity, notes: "", sourceUrl: request.sourceUrl, updatedAt: Date.now() }, request.key, ownerKey);
      onSent(ownerKey, receipt);
    } catch (err) {
      const code = err instanceof Error ? err.message : "request_unavailable";
      setProblem(code);
      setSending(false);
      if (code === "submission_timeout" || code === "receipt_unconfirmed") return;
      setAttempt(undefined);
      rememberCatalogDraft({ ...draft, attempt: undefined });
      if (code === "state_conflict" || code === "unauthorized") onRetryAccount();
    }
  };

  const action = !offer ? null
    : account.state === "guest" ? { label: t.signIn, run: onSignIn }
    : account.state === "unavailable" ? { label: t.retry, run: onRetryAccount }
    : { label: sending ? t.sending : t.order, run: account.state === "ready" ? () => { void send(account.ownerKey); } : undefined };
  const message = problem === "submission_timeout" || problem === "receipt_unconfirmed" ? t.unsure
    : account.state === "unavailable" ? t.session : account.state === "closed" ? t.closed : problem !== null ? t.error : null;

  return <CheckoutFrame lang={lang} title={t.title} back={onBack}>
    {offline && <OfflineBanner lang={lang} />}
    <div data-testid="catalog-order" aria-busy={loading || sending} className="flex min-h-[calc(100dvh-70px-env(safe-area-inset-top))] flex-col pb-[max(1rem,env(safe-area-inset-bottom))] pt-5">
      {loading ? <>
        <p className="sr-only" role="status">{t.checking}</p>
        <div aria-hidden="true" data-testid="catalog-order-skeleton" className="flex gap-4 motion-safe:animate-pulse">
          <div className="size-20 shrink-0 rounded-md bg-card-surface" />
          <div className="flex min-w-0 flex-1 flex-col gap-3 pt-1"><div className="h-5 w-4/5 rounded-sm bg-card-surface" /><div className="h-4 w-1/2 rounded-sm bg-card-surface" /></div>
        </div>
      </> : !draft || !product || !sku || !offer ? <div className="grid justify-items-start gap-4">
        <p role="status" className="text-base text-ink-secondary">{!draft ? t.none : loadingState === "error" ? t.failed : t.gone}</p>
        {draft && loadingState === "error" && <Button disabled={offline} onClick={onRetry}>{t.retry}</Button>}
      </div> : <>
        <div className="flex items-center gap-4">
          {photo && <img className="size-20 shrink-0 rounded-md bg-card-surface object-cover" width={80} height={80} src={photo.url} alt={ru ? photo.alt_ru : photo.alt_tj} />}
          <div className="min-w-0">
            <h2 className="break-words text-base font-semibold">{ru ? product.title_ru : product.title_tj}</h2>
            <p className="mt-1 break-words text-sm text-ink-secondary">{variant.join(" · ")}</p>
          </div>
        </div>
        <dl className="mt-6 grid gap-4 border-t border-divider pt-5 text-sm">
          <div className="flex justify-between gap-4"><dt className="text-ink-secondary">{t.quantity}</dt><dd className="font-semibold tabular-nums" data-testid="catalog-order-quantity">{draft.quantity}</dd></div>
          {offer.eta_min_days !== null && offer.eta_max_days !== null && <div className="flex justify-between gap-4"><dt className="text-ink-secondary">{t.delivery}</dt>
            <dd className="text-right font-semibold">{formatTemplate(t.days, { min: String(offer.eta_min_days), max: String(offer.eta_max_days) })}</dd></div>}
          <div className="flex items-baseline justify-between gap-4"><dt className="text-ink-secondary">{t.about}</dt>
            <dd className="text-xl font-bold tabular-nums" data-testid="catalog-order-price">{formatTemplate(getMessages(lang).offer.priceFrom, { price: formatTjs((offer.price_tjs_minor ?? 0) * draft.quantity) })}</dd></div>
        </dl>
        <p className="mt-5 text-sm text-ink-secondary">{t.note}</p>
        <div className="mt-auto pt-8">
          {message !== null && <p role="status" data-testid="catalog-order-message" className="mb-3 text-center text-sm text-cinnabar-dark">{message}</p>}
          {action && <Button variant="primary" data-testid="catalog-order-action" className="min-h-12 w-full rounded-xl text-base font-semibold"
            disabled={offline || sending || action.run === undefined} onClick={() => action.run?.()}>{action.label}</Button>}
        </div>
      </>}
    </div>
  </CheckoutFrame>;
}
