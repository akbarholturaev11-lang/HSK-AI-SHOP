import { useState, type ReactNode } from "react";
import type { Lang } from "../../locales";
import { helpVectors } from "./vectors";

type Route = "/orders" | "/payments" | "/returns" | "/order";
type Faq = {
  id: string; question: string; answer: string; icon: "box" | "card" | "undo";
  next?: Route;
};
type FaqState = "ready" | "loading" | "unavailable";

const COPY = {
  tj: {
    intro: "Савол доред? Ба мо нависед.",
    contact: "Тамос дар Telegram", signIn: "Ворид шуда навиштан", signInNote: "Ҷавоб ба ҳисоби шумо меояд.",
    contactOff: "Ҳоло аз ин ҷо паём фиристодан дастрас нест.",
    faq: "Саволҳои маъмул", loading: "Боргирии саволҳо…", error: "Саволҳо бор нашуданд.",
    retry: "Боз кӯшиш кунед", empty: "Ба ин ҷустуҷӯ савол мувофиқ нест.",
    reset: "Ҳамаи саволҳо", offline: "Интернет нест. Саволҳои маъмулро хонда метавонед.",
    open: "Кушодан",
    questions: [
      { id: "orders", question: "Фармоишам куҷост?", answer: "Дар бахши «Фармоишҳо» дархост ва ҳолати дастрасро бинед. Муҳлат аз пешниҳоди тасдиқшуда вобаста аст.", icon: "box", next: "/orders" },
      { id: "payments", question: "Пардохтро чӣ гуна санҷам?", answer: "Дар бахши «Пардохтҳо» амалиёти тасдиқшудаи SHOP нишон дода мешавад. Бор кардани расид худ аз худ пардохтро тасдиқ намекунад.", icon: "card", next: "/payments" },
      { id: "returns", question: "Молро чӣ гуна баргардонам?", answer: "Хариди LakLak дар худи LakLak баргардонда мешавад. Барои хариди SHOP бахши «Баргардонӣ»-ро бинед.", icon: "undo", next: "/returns" },
    ],
    extra: [
      { id: "delivery", question: "Молҳо ба Тоҷикистон дар чанд рӯз мерасанд?", answer: "Муҳлати расонидан аз мавҷудият, минтақа ва масир вобаста аст. Пеш аз пардохт муҳлати пешниҳоди тасдиқшударо бинед.", icon: "box" },
      { id: "currency", question: "Нархҳо бо кадом асъор нишон дода мешаванд?", answer: "Нархи тасдиқшудаи фармоиш бо сомонӣ (TJS) пеш аз пардохт нишон дода мешавад.", icon: "card" },
      { id: "custom", question: "Чӣ тавр моли дилхоҳро аз Чин фармоиш диҳам?", answer: "Дар бахши «Фармоиш додан» ном ё пайванди молро фиристед.", icon: "box", next: "/order" },
    ],
  },
  ru: {
    intro: "Есть вопросы? Напишите нам.",
    contact: "Связаться в Telegram", signIn: "Войти и написать", signInNote: "Ответ придёт в ваш аккаунт.",
    contactOff: "Отправить сообщение отсюда пока нельзя.",
    faq: "Частые вопросы", loading: "Загрузка вопросов…", error: "Не удалось загрузить вопросы.",
    retry: "Повторить", empty: "По этому запросу ничего не найдено.",
    reset: "Все вопросы", offline: "Нет интернета. Частые вопросы можно читать офлайн.",
    open: "Открыть",
    questions: [
      { id: "orders", question: "Где мой заказ?", answer: "Откройте «Заказы», чтобы увидеть запрос и доступный статус. Срок зависит от подтверждённого предложения.", icon: "box", next: "/orders" },
      { id: "payments", question: "Как проверить платёж?", answer: "В разделе «Платежи» показаны подтверждённые операции SHOP. Загрузка чека сама по себе не подтверждает платёж.", icon: "card", next: "/payments" },
      { id: "returns", question: "Как вернуть товар?", answer: "Возврат покупки через LakLak оформляется в LakLak. Для покупки в SHOP откройте «Возвраты».", icon: "undo", next: "/returns" },
    ],
    extra: [
      { id: "delivery", question: "Сколько занимает доставка в Таджикистан?", answer: "Срок зависит от наличия, региона и маршрута. Посмотрите срок в подтверждённом предложении до оплаты.", icon: "box" },
      { id: "currency", question: "В какой валюте указаны цены?", answer: "Подтверждённая цена заказа показана в сомони (TJS) до оплаты.", icon: "card" },
      { id: "custom", question: "Как заказать нужный товар из Китая?", answer: "Отправьте название или ссылку в разделе «Заказать».", icon: "box", next: "/order" },
    ],
  },
} as const satisfies Record<Lang, {
  intro: string; contact: string; signIn: string; signInNote: string; contactOff: string; faq: string; loading: string; error: string;
  retry: string; empty: string; reset: string; offline: string; open: string;
  questions: readonly Faq[]; extra: readonly Faq[];
}>;

export function filterCustomerHelpFaq(lang: Lang, query = ""): readonly Faq[] {
  const t = COPY[lang];
  const terms = query.normalize("NFKC").toLocaleLowerCase(lang === "ru" ? "ru" : "tg").match(/[\p{L}\p{N}]+/gu) ?? [];
  if (terms.length === 0) return t.questions;
  return [...t.questions, ...t.extra].filter(({ question, answer }) => {
    const text = (question + " " + answer).normalize("NFKC").toLocaleLowerCase(lang === "ru" ? "ru" : "tg");
    return terms.every((term) => text.includes(term));
  });
}

function Icon({ name, className = "size-6" }: { name: keyof typeof helpVectors; className?: string }) {
  const vector = helpVectors[name];
  return <svg aria-hidden="true" viewBox={vector.viewBox} fill="none" className={className}>
    {vector.paths.map((path) => <path key={path.d} d={path.d} fill="none" stroke="currentColor" strokeWidth={path.width}
      strokeLinecap="round" strokeLinejoin="round" />)}
  </svg>;
}

export function CustomerHelpPanel({ lang, navigate, telegramBotHref, messages, onSignIn, offline = false, state = "ready", query = "", onClearQuery, onRetry }: {
  lang: Lang; navigate: (route: Route) => void;
  /** Supply only verified Shop bot deployment configuration. No guessed default. */
  telegramBotHref?: string;
  /** The signed-in buyer's message form and earlier questions. */
  messages?: ReactNode;
  /** Only while sign-in is open: a guest's answer needs an account to reach. */
  onSignIn?: (() => void) | undefined;
  offline?: boolean; state?: FaqState; query?: string; onClearQuery?: () => void; onRetry?: () => void;
}) {
  const t = COPY[lang];
  const [open, setOpen] = useState<string>();
  const faq = filterCustomerHelpFaq(lang, query);
  const contactHref = !offline && telegramBotHref && /^https:\/\/t\.me\/[A-Za-z0-9_]{5,32}\/?$/.test(telegramBotHref)
    ? telegramBotHref : null;
  return <section data-shop-help={state} className="pt-2 text-ink" aria-busy={state === "loading"}>
    <p className="text-[16px] font-medium leading-[21px]">{t.intro}</p>
    {!offline && messages}
    {!offline && !messages && onSignIn && <div className="mt-4">
      <button type="button" onClick={onSignIn} className="min-h-12 w-full rounded-md bg-cinnabar-dark text-[16px] font-semibold text-paper-raised">{t.signIn}</button>
      <p className="mt-1.5 text-xs leading-4 text-ink-secondary">{t.signInNote}</p>
    </div>}
    {contactHref && <a href={contactHref} target="_blank" rel="noopener noreferrer" className={`mt-4 grid min-h-12 place-items-center rounded-md text-[16px] font-semibold ${
      messages || onSignIn ? "border border-divider bg-paper-raised text-ink" : "bg-cinnabar-dark text-paper-raised"}`}>{t.contact}</a>}
    {offline ? <p role="status" className="mt-2 text-sm text-ink-secondary">{t.offline}</p>
      : !contactHref && !messages && !onSignIn && <p className="mt-3 rounded-md bg-card-surface p-3 text-sm leading-5 text-ink-secondary">{t.contactOff}</p>}
    <h2 className="mb-3 mt-8 text-[22px] font-semibold leading-[29px]">{t.faq}</h2>
    {state === "loading" && <div role="status" className="grid gap-2"><span className="sr-only">{t.loading}</span>{[1, 2, 3].map((item) =>
      <div key={item} className="h-14 rounded-md bg-card-surface" aria-hidden="true" />)}</div>}
    {state === "unavailable" && <p role="alert" className="rounded-md bg-card-surface p-4 text-sm text-ink-secondary">{t.error}
      {onRetry && <button type="button" onClick={onRetry} className="block min-h-11 text-cinnabar-dark">{t.retry}</button>}</p>}
    {state === "ready" && (faq.length > 0 ? <div>{faq.map((row) => <div key={row.id}>
      <button type="button" aria-expanded={open === row.id} aria-controls={"shop-help-" + row.id}
        className="flex min-h-14 w-full min-w-0 items-center gap-3 text-left"
        onClick={() => setOpen(open === row.id ? undefined : row.id)}>
        <span className="grid size-10 shrink-0 place-items-center rounded-sm bg-card-surface text-ink"><Icon name={row.icon} /></span>
        <span className="min-w-0 flex-1 break-words text-[16px] font-medium leading-[23px]">{row.question}</span>
        <Icon name="next" className={open === row.id ? "size-5 shrink-0 rotate-90" : "size-5 shrink-0"} />
      </button>
      <div hidden={open !== row.id} id={"shop-help-" + row.id} className="pb-2 pl-[52px] pr-3 text-sm text-ink-secondary">
        <p>{row.answer}</p>
        {row.next && <button type="button" onClick={() => { if (row.next) navigate(row.next); }} className="min-h-11 text-cinnabar-dark">{t.open}</button>}
      </div>
    </div>)}</div> : <p role="status" className="rounded-md bg-card-surface p-4 text-sm text-ink-secondary">{t.empty}
      {onClearQuery && <button type="button" onClick={onClearQuery} className="block min-h-11 text-cinnabar-dark">{t.reset}</button>}</p>)}
  </section>;
}
