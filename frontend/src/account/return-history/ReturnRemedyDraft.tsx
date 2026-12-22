import { useEffect, useRef } from "react";
import type { CustomerOrderRecord } from "@hsk-ai-shop/shared";
import type { Lang } from "../../locales";
import { Button } from "../../ui";
import { ReturnHeading } from "./ReturnHistoryFrame";
import { remedyMayNeedPhoto, remedyNoteLimit, remedyReasons, selectRemedyReason, type RemedyDraft } from "./remedyDraft";

const COPY = {
  tj: {
    title: "Дархости баргардонӣ", draft: "Пешнавис", reason: "Сабабро интихоб кунед", note: "Шарҳ",
    order: "Фармоиш", qty: "Миқдор", optional: "Ихтиёрӣ",
    reasons: { delay: "Таъхир ё нарасидани мол", change_of_mind: "Мол дигар лозим нест", damaged: "Мол осеб дидааст",
      defective: "Мол нуқсон дорад", wrong_or_missing: "Моли нодуруст ё нопурра", other: "Дигар" },
    questions: { delay: "Кадом муҳлатро интизор будед?", change_of_mind: "Агар хоҳед, сабабро шарҳ диҳед.", damaged: "Мол дар куҷо осеб дидааст?",
      defective: "Кадом нуқсонро пай бурдед?", wrong_or_missing: "Кадом мол нодуруст аст ё намерасад?", other: "Сабабро шарҳ диҳед." },
    photoHelp: "Агар акс дошта бошед, метавонед онро баъдтар ба дастгирӣ пешниҳод кунед.",
    cannotTakePhoto: "Акс гирифта наметавонам",
    noPhotoSupport: "Шумо метавонед бе акс ҳам ба дастгирӣ муроҷиат кунед.",
    boundary: "Пешнавис фиристода нашудааст. Барои сабти муроҷиат ба дастгирӣ муроҷиат кунед.",
    privacy: "Рақами корт, рамз ё дигар маълумоти ҳассосро нанависед.",
    support: "Кумак дар бораи муроҷиат", close: "Бозгашт ба фармоиш",
    lifetime: "Матн танҳо ҳангоми кушода будани ин фармоиш нигоҳ дошта мешавад.",
  },
  ru: {
    title: "Запрос на возврат", draft: "Черновик", reason: "Выберите причину", note: "Комментарий",
    order: "Заказ", qty: "Количество", optional: "Необязательно",
    reasons: { delay: "Задержка или недоставка", change_of_mind: "Товар больше не нужен", damaged: "Товар повреждён",
      defective: "Товар с дефектом", wrong_or_missing: "Не тот товар или неполный заказ", other: "Другое" },
    questions: { delay: "На какой срок рассчитывали?", change_of_mind: "Если хотите, поясните причину.", damaged: "Где повреждён товар?",
      defective: "Какой дефект заметили?", wrong_or_missing: "Какого товара не хватает или какой товар не тот?", other: "Поясните причину." },
    photoHelp: "Если есть фото, его можно позже показать поддержке.",
    cannotTakePhoto: "Не могу сделать фото",
    noPhotoSupport: "Связаться с поддержкой можно и без фото.",
    boundary: "Черновик не отправлен. Чтобы зарегистрировать обращение, свяжитесь с поддержкой.",
    privacy: "Не пишите номер карты, коды и другие чувствительные данные.",
    support: "Помощь с обращением", close: "Вернуться к заказу",
    lifetime: "Текст сохраняется только пока открыт этот заказ.",
  },
} as const;

export function ReturnRemedyDraft({ order, lang, draft, update, onBack, onSupport }: {
  order: CustomerOrderRecord; lang: Lang; draft: RemedyDraft; update: (value: RemedyDraft) => void; onBack: () => void; onSupport: () => void;
}) {
  const t = COPY[lang];
  const heading = useRef<HTMLHeadingElement>(null);
  const reasons = remedyReasons(order.logistics);
  const reason = draft.reason && reasons.includes(draft.reason) ? draft.reason : null;
  const photoRelevant = remedyMayNeedPhoto(reason);
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
    heading.current?.focus({ preventScroll: true });
  }, []);
  return <main data-testid="shop-remedy-draft" className="mx-auto min-h-dvh max-w-[560px] bg-paper-raised px-4 pb-8 pt-[env(safe-area-inset-top)]">
    <ReturnHeading lang={lang} title={t.title} onBack={onBack} heading={heading} />
    <p className="mb-3 text-sm font-semibold text-cinnabar-dark">{t.draft}</p>
    <section className="flex min-h-20 items-center gap-4">
      <span aria-hidden="true" className="grid size-20 shrink-0 place-items-center rounded-xl bg-card-surface text-ink-secondary">
        <svg viewBox="0 0 24 24" className="size-7" fill="none" stroke="currentColor" strokeWidth={1.5}><path d="m3 7 9-4 9 4v10l-9 4-9-4V7Zm0 0 9 4 9-4m-9 4v10M7 5l9 4"/></svg>
      </span>
      <div className="min-w-0">
        <h2 className="break-words font-semibold">{lang === "ru" ? order.title_ru : order.title_tj}</h2>
        <p className="mt-1 break-all text-sm text-ink-secondary">{t.order} {order.ref} · {t.qty}: {order.quantity}</p>
      </div>
    </section>
    <fieldset className="mt-7 grid gap-2">
      <legend className="mb-3 text-xl font-semibold">{t.reason}</legend>
      {reasons.map((choice) => <label key={choice} className={`flex min-h-12 items-center gap-3 rounded-xl px-3 ${choice === reason ? "bg-cinnabar-soft" : "bg-card-surface"}`}>
        <input type="radio" name="remedy-draft-reason" checked={choice === reason} className="size-5 shrink-0 accent-cinnabar-dark"
          onChange={() => update(selectRemedyReason(order.logistics, draft, choice))} />
        <span className="min-w-0 break-words">{t.reasons[choice]}</span>
      </label>)}
    </fieldset>
    {reason && <section className="mt-5 space-y-3">
      <p id="remedy-draft-question" className="font-semibold">{t.questions[reason]}</p>
      <label className="block text-sm font-semibold" htmlFor="remedy-draft-note">{t.note} · {t.optional}</label>
      <textarea id="remedy-draft-note" aria-describedby="remedy-draft-question remedy-draft-privacy" maxLength={remedyNoteLimit}
        value={draft.note} onChange={(e) => update({ ...draft, note: e.target.value })} className="min-h-24 w-full rounded-xl bg-card-surface p-3 text-base" />
      <p id="remedy-draft-privacy" className="text-sm text-ink-secondary">{t.privacy}</p>
      {photoRelevant && <div className="rounded-xl bg-card-surface p-3 text-sm">
        <p>{t.photoHelp}</p>
        <label className="mt-2 flex min-h-11 items-center gap-2">
          <input type="checkbox" checked={draft.photoUnavailable} onChange={(e) => update({ ...draft, photoUnavailable: e.target.checked })}
            className="size-5 shrink-0 accent-cinnabar-dark" />
          {t.cannotTakePhoto}
        </label>
        {draft.photoUnavailable && <p role="status" className="text-ink-secondary">{t.noPhotoSupport}</p>}
      </div>}
    </section>}
    <section className="mt-7 space-y-2 rounded-xl bg-card-surface p-4">
      <p role="status" className="font-medium">{t.boundary}</p>
      <p className="text-sm text-ink-secondary">{t.lifetime}</p>
      <a data-testid="shop-remedy-support" href={lang === "ru" ? "/ru/support" : "/support"}
        onClick={(event) => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          onSupport();
        }}
        className="inline-flex min-h-11 items-center font-semibold text-cinnabar-dark">{t.support}</a>
    </section>
    <Button className="mt-4 min-h-12 w-full" variant="secondary" onClick={onBack}>{t.close}</Button>
  </main>;
}
