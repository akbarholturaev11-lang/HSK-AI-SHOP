import type { ReactNode } from "react";
import type { Lang } from "../../locales";

const copy = {
  tj: {
    intro: "Дар мағоза лавозимоти омӯзиши забони чиниро интихоб кунед ё аз Чин нарх пурсед.",
    terms: "Шартҳои харид", termsNote: "Харид аз LakLak дар худи он анҷом меёбад. Барои фармоиш аз Чин нарх ва муҳлатро пеш аз пардохт санҷед.",
    privacy: "Махфият", privacyNote: "Маълумоти тамос барои иҷрои фармоиш истифода мешавад. Розигӣ барои реклама алоҳида аст.",
    legal: "Ин шарҳи кӯтоҳ аст, на матни пурраи шартҳои харид ё сиёсати махфият.",
    back: "Бозгашт", headline: "Хабарҳо дар iPhone", install: "Барои кушодани мағоза аз экрани асосӣ, HSK AI SHOP-ро ба он илова кунед.",
    steps: ["Дар Safari тугмаи «Мубодила»-ро пахш кунед.", "«Ба экрани асосӣ»-ро интихоб кунед.", "Аз экрани асосӣ HSK AI SHOP-ро кушоед.", "Хабарҳои санҷишӣ ҳоло фиристода намешаванд."],
    channel: "Каналҳои хабар", blocked: "Санҷиши расонидани хабар дастрас нест",
  },
  ru: {
    intro: "Выберите материалы для изучения китайского или запросите цену на товар из Китая.",
    terms: "Условия покупки", termsNote: "Покупки через LakLak оформляются в LakLak. Перед оплатой заказа из Китая проверяйте цену и срок.",
    privacy: "Конфиденциальность", privacyNote: "Контактные данные нужны для выполнения заказа. Согласие на рекламу даётся отдельно.",
    legal: "Это краткое описание, а не полный текст условий покупки или политики конфиденциальности.",
    back: "Назад", headline: "Уведомления на iPhone", install: "Добавьте HSK AI SHOP на экран «Домой», чтобы открывать магазин с этого экрана.",
    steps: ["В Safari нажмите «Поделиться».", "Выберите «На экран Домой».", "Откройте HSK AI SHOP с экрана «Домой».", "Тестовые уведомления пока не отправляются."],
    channel: "Каналы уведомлений", blocked: "Проверка доставки недоступна",
  },
} as const;
const primary = "flex min-h-12 w-full items-center justify-center rounded-xl bg-cinnabar-dark px-4 text-[16px] font-semibold text-paper-raised";
const frame = "flex min-h-[calc(100dvh-150px-env(safe-area-inset-top))] flex-col";

export function ShopAboutGuide({ lang, goBack }: { lang: Lang; goBack: () => void }) {
  const t = copy[lang];
  const blocks = [
    { label: "HSK AI SHOP", body: t.intro, cls: "min-h-[169px] border-b border-divider pt-[24px]" },
    { label: t.terms, body: t.termsNote, cls: "min-h-[175px] pt-[34px]" },
    { label: t.privacy, body: t.privacyNote, cls: "min-h-[167px] pt-[35px]" },
  ];
  return <article className={frame} data-testid="shop-about-guide">
    {blocks.map(({ label, body, cls }) => <section className={cls} key={label}>
      <h2 className="text-[20px] font-bold leading-[29px]">{label}</h2><p className="mt-[14px] text-[15px] leading-6 text-ink-secondary">{body}</p>
    </section>)}
    <p className="mt-7 rounded-lg bg-card-surface px-3 py-2 text-sm text-ink-secondary">{t.legal}</p>
    <div className="mt-auto pt-8"><button type="button" className={primary} onClick={goBack}>{t.back}</button></div>
  </article>;
}

export function ShopIosGuide({ lang, bell, openChannels }: { lang: Lang; bell: ReactNode; openChannels: () => void }) {
  const t = copy[lang];
  return <section className={frame} data-testid="shop-ios-guide">
    <div className="mt-[34px] grid size-16 place-items-center rounded-2xl bg-cinnabar-soft text-cinnabar-dark" aria-hidden="true">{bell}</div>
    <h2 className="mt-[28px] text-[24px] font-bold leading-[33px]">{t.headline}</h2>
    <p className="mt-3 min-h-[58px] text-[15px] leading-6 text-ink-secondary">{t.install}</p>
    <ol className="mt-[35px] list-none space-y-3">
      {t.steps.map((step, index) => <li key={step} className="flex min-h-[66px] items-start gap-4">
        <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-card-surface font-bold text-cinnabar-dark">{index + 1}</span>
        <span className="pt-1 text-[15px] leading-6">{step}</span>
      </li>)}
    </ol>
    <div className="mt-auto space-y-3 pt-5">
      <button type="button" className="min-h-12 w-full rounded-xl border border-divider px-4 font-semibold" onClick={openChannels}>{t.channel}</button>
      <p className="flex min-h-12 items-center justify-center rounded-xl bg-card-surface px-4 text-center text-sm text-ink-secondary">{t.blocked}</p>
    </div>
  </section>;
}
