import { useState, type ReactNode } from "react";
import type { Lang } from "../../locales";
import { accountVectors, type AccountIconName } from "./vectors";
import type { AccountNavigation, AccountReturnPath, ShopAccountPath } from "./routes";
import { signOutShopCustomer, type ShopCustomerSession } from "./session";

const COPY = {
  tj: {
    profile: "Профил", orders: "Фармоишҳо", favorites: "Писандидаҳо", returns: "Баргардонӣ",
    payments: "Пардохтҳо", support: "Кумак", addresses: "Суроғаҳо", settings: "Танзимот",
    auth: "Воридшавӣ", notifications: "Паёмҳо", account: "Ҳисоби ман", accountNote: "Маълумоти шахсӣ ва воридшавӣ",
    about: "Дар бораи мағоза", delete: "Нест кардани ҳисоби SHOP", channel: "Хабарҳои фармоиш",
    install: "Огоҳиномаҳо · iOS", back: "Бозгашт", recommendation: "Барои шумо",
    loading: "Боргирӣ…", retry: "Боз кӯшиш кунед", guest: "Барои дидани ин бахш ба ҳисоби HSK AI ворид шавед.",
    authUnavailable: "Воридшавӣ ба мағоза ҳоло дастрас нест.", unavailable: "Ин бахш ҳоло дастрас нест.",
    profileUnavailable: "Ҳолати ҳисобро санҷида натавонистем.", verified: "HSK AI  ·  Ҳисоби тасдиқшуда",
    restricted: "Танҳо хизматрасонии фармоишҳои қаблӣ дастрас аст.",
    providers: "Як ҳисоб барои ҳар ду", signInIntro: "Бо ҳисоби HSK AI ворид шавед. Баъд ба саҳифаи пешина бармегардед.",
    google: "Бо Google ворид шудан", telegram: "Бо Telegram ворид шудан", shop: "Бозгашт ба мағоза",
    noSubmit: "Воридшавӣ дархостро намефиристад.", language: "Забон", promo: "Паёмҳои рекламавӣ",
    privacy: "Махфият", terms: "Шартҳои харид", logout: "Баромадан", notConfigured: "Ҳоло дастрас нест",
    faq: "Саволҳои маъмул", contact: "Тамос дар Telegram", contactIntro: "Савол доред? Ба мо дар Telegram нависед.",
    all: "Ҳама", china: "Аз Чин", active: "Фаъол", history: "Таърих", payment: "Пардохт", refund: "Бозпас",
    offers: "Пешниҳодҳо", readAll: "Ҳамаро хондам", addAddress: "Илова кардани суроға", addressEdit: "Таҳрири суроға",
    iosTitle: "Хабарҳо дар iPhone", iosIntro: "Барои истифодаи мағоза аз экрани асосӣ, HSK AI SHOP-ро илова кунед.",
    iosSteps: ["Дар Safari тугмаи «Мубодила»-ро пахш кунед.", "«Ба экрани асосӣ»-ро интихоб кунед.", "Мағозаро аз экрани асосӣ кушоед."],
    legal: "Харид аз LakLak дар худи он анҷом меёбад. Барои фармоиш аз Чин нарх ва муҳлатро пеш аз пардохт санҷед.",
    deleteNote: "Танҳо ҳисоби SHOP. Ҳисоби омӯзишии HSK AI ва натиҷаҳои дарсҳоятон боқӣ мемонанд.",
    requestDeletion: "Дархости несткунӣ",
    faqItems: [
      ["Фармоишам куҷост?", "Аз бахши «Фармоишҳо» дархостҳои худ ва ҳолати дастрасро бинед."],
      ["Пардохтро чӣ гуна санҷам?", "Пешниҳодро дар дархости худ бинед. То тасдиқ пардохтро анҷомёфта ҳисоб накунед."],
      ["Молро чӣ гуна баргардонам?", "Баргардонии хариди LakLak дар худи LakLak анҷом меёбад."],
    ],
  },
  ru: {
    profile: "Профиль", orders: "Заказы", favorites: "Избранное", returns: "Возвраты",
    payments: "Платежи", support: "Поддержка", addresses: "Адреса", settings: "Настройки",
    auth: "Вход", notifications: "Сообщения", account: "Мой аккаунт", accountNote: "Личные данные и вход",
    about: "О магазине", delete: "Удалить аккаунт SHOP", channel: "Уведомления о заказах",
    install: "Уведомления · iOS", back: "Назад", recommendation: "Для вас",
    loading: "Загрузка…", retry: "Попробовать снова", guest: "Чтобы открыть этот раздел, войдите в аккаунт HSK AI.",
    authUnavailable: "Вход в магазин пока недоступен.", unavailable: "Этот раздел пока недоступен.",
    profileUnavailable: "Не удалось проверить состояние аккаунта.", verified: "HSK AI  ·  Подтверждённый аккаунт",
    restricted: "Доступно только обслуживание существующих заказов.",
    providers: "Один аккаунт для обоих", signInIntro: "Войдите с аккаунтом HSK AI. Затем вернитесь на предыдущую страницу.",
    google: "Войти через Google", telegram: "Войти через Telegram", shop: "Вернуться в магазин",
    noSubmit: "Вход не отправляет запрос.", language: "Язык", promo: "Рекламные сообщения",
    privacy: "Конфиденциальность", terms: "Условия покупки", logout: "Выйти", notConfigured: "Пока недоступно",
    faq: "Частые вопросы", contact: "Связаться в Telegram", contactIntro: "Есть вопросы? Напишите нам в Telegram.",
    all: "Все", china: "Из Китая", active: "Активные", history: "История", payment: "Оплата", refund: "Возврат",
    offers: "Предложения", readAll: "Отметить всё прочитанным", addAddress: "Добавить адрес", addressEdit: "Редактировать адрес",
    iosTitle: "Уведомления на iPhone", iosIntro: "Добавьте HSK AI SHOP на экран «Домой», чтобы открывать магазин с экрана.",
    iosSteps: ["В Safari нажмите «Поделиться».", "Выберите «На экран Домой».", "Откройте магазин с экрана «Домой»."],
    legal: "Покупки через LakLak оформляются в LakLak. Перед оплатой заказа из Китая проверяйте цену и срок.",
    deleteNote: "Только аккаунт SHOP. Учебный аккаунт HSK AI и результаты уроков сохранятся.",
    requestDeletion: "Запросить удаление",
    faqItems: [
      ["Где мой заказ?", "Посмотрите запросы и их доступный статус в разделе «Заказы»."],
      ["Как проверить оплату?", "Откройте предложение из своего запроса. До подтверждения платёж не считается завершённым."],
      ["Как вернуть товар?", "Возврат покупки через LakLak оформляется в LakLak."],
    ],
  },
} as const;

type Copy = typeof COPY[Lang];
const tiles = [
  ["orders", "/orders", "box"], ["favorites", "/favorites", "heart"], ["returns", "/returns", "undo"],
  ["payments", "/payments", "card"], ["support", "/support", "help"], ["addresses", "/addresses", "pin"],
] as const;
const parentByPath: Partial<Record<ShopAccountPath, ShopAccountPath>> = {
  "/addresses/new": "/addresses", "/settings/account": "/settings", "/settings/about": "/settings",
  "/settings/delete": "/settings", "/settings/notifications": "/settings", "/settings/install": "/settings/notifications",
};

export interface ShopAccountViewProps {
  path: ShopAccountPath;
  lang: Lang;
  session: ShopCustomerSession;
  navigate: AccountNavigation;
  changeLang: (lang: Lang) => void;
  refreshSession: () => void;
  back?: (fallback: AccountReturnPath | "/") => void;
  resume?: AccountReturnPath;
  recommendations?: ReactNode;
  inbox?: ReactNode;
  returnHistory?: ReactNode;
  payments?: ReactNode;
  /** Only pass a verified official Shop bot deep link. No production default. */
  telegramContactHref?: string;
}

function Icon({ name, className }: { name: AccountIconName; className?: string }) {
  const icon = accountVectors[name];
  return <svg viewBox={icon.viewBox} aria-hidden="true" fill="none" className={className ?? "size-6 shrink-0"}>
    {icon.paths.map((path) => <path key={path.d} d={path.d} stroke="currentColor" strokeWidth={path.width} strokeLinecap="round" strokeLinejoin="round" />)}
  </svg>;
}

function stateTitle(path: ShopAccountPath, t: Copy): string {
  switch (path) {
    case "/auth": return t.auth;
    case "/favorites": return t.favorites;
    case "/returns": return t.returns;
    case "/payments": return t.payments;
    case "/addresses": return t.addresses;
    case "/addresses/new": return t.addressEdit;
    case "/settings": return t.settings;
    case "/settings/account": return t.account;
    case "/settings/about": return t.about;
    case "/settings/delete": return t.delete;
    case "/settings/notifications": return t.channel;
    case "/settings/install": return t.install;
    case "/notifications": return t.notifications;
    case "/support": return t.support;
    default: return t.profile;
  }
}

function StatusPanel({ session, t, onSignIn, onRetry }: {
  session: ShopCustomerSession; t: Copy; onSignIn: () => void; onRetry: () => void;
}) {
  if (session.kind === "loading" || session.kind === "idle") return (
    <div role="status" className="space-y-3" data-account-status="loading">
      <span className="sr-only">{t.loading}</span>
      <div aria-hidden="true" className="h-[72px] rounded-md bg-card-surface" />
      <div aria-hidden="true" className="h-[72px] rounded-md bg-card-surface" />
    </div>
  );
  return <div role="status" data-account-status={session.kind} className="rounded-md border border-divider bg-card-surface p-4 text-[14px] leading-5 text-ink-secondary">
    {session.kind === "guest" ? t.guest : session.kind === "unavailable" ? t.profileUnavailable :
      session.kind === "customer" && session.status === "restricted" ? t.restricted : t.unavailable}
    {session.kind === "guest" && <button className="block min-h-11 text-cinnabar-dark" type="button" onClick={onSignIn}>{t.auth}</button>}
    {session.kind === "unavailable" && <button className="block min-h-11 text-cinnabar-dark" type="button" onClick={onRetry}>{t.retry}</button>}
  </div>;
}

function AccountFilters({ labels }: { labels: readonly string[] }) {
  const [active, select] = useState(0);
  return <div role="group" className="mb-4 flex flex-wrap gap-2">
    {labels.map((label, i) => <button key={label} aria-pressed={active === i}
      type="button" onClick={() => select(i)}
      className={active === i ? "min-h-11 rounded-full bg-ink px-4 text-sm text-paper-raised" : "min-h-11 rounded-full border border-divider px-4 text-sm"}>
      {label}</button>)}
  </div>;
}

function ActionRow({ icon, label, detail, run }: { icon: AccountIconName; label: string; detail?: string; run?: () => void }) {
  return <button type="button" disabled={!run} onClick={run}
    className="flex min-h-14 w-full items-center gap-3 py-2 text-left disabled:text-ink-secondary">
    <span className="grid size-10 shrink-0 place-items-center rounded-sm bg-card-surface"><Icon name={icon} /></span>
    <span className="min-w-0 flex-1 text-[16px] font-medium leading-[23px]">
      {label}{detail && <small className="block text-[13px] font-normal leading-[19px] text-ink-secondary">{detail}</small>}
    </span>
    {run && <Icon name="next" className="size-5 shrink-0" />}
  </button>;
}

export function ShopAccountView({
  path, lang, session, navigate, changeLang, refreshSession, telegramContactHref, recommendations, resume, back, inbox, returnHistory, payments,
}: ShopAccountViewProps) {
  const t = COPY[lang];
  const [logout, setLogout] = useState<"idle" | "pending" | "error">("idle");
  const profile = path === "/profile";
  const customer = session.kind === "customer";
  const [languageOpen, showLanguage] = useState(false);
  const isRecPage = ["/profile", "/favorites", "/addresses", "/payments", "/notifications", "/support"].includes(path);
  const future = (target: ShopAccountPath | "/orders") => navigate(target);
  const byPath = () => { if (back) back(resume ?? "/profile"); else navigate(resume ?? "/profile"); };
  const signIn = () => navigate("/auth", path === "/auth" ? "/profile" : path);
  const status = <StatusPanel session={session} t={t} onSignIn={signIn} onRetry={refreshSession} />;
  const safeTelegram = telegramContactHref && /^https:\/\/t\.me\/[A-Za-z0-9_]{5,32}\/?$/.test(telegramContactHref)
    ? telegramContactHref : undefined;
  let content: ReactNode;
  switch (path) {
    case "/profile":
      content = <>
        {customer ? <div className="mt-[18px] flex min-h-16 items-center gap-4" data-account-status={session.status}>
          <div className="grid size-16 shrink-0 place-items-center rounded-full bg-cinnabar-soft text-[24px] font-semibold text-cinnabar-dark" aria-hidden="true"><Icon name="user" className="size-8" /></div>
          <div><div className="text-[19px] font-semibold">{t.account}</div><div className="text-[13px] text-ink-secondary">{session.status === "active" ? t.verified : t.restricted}</div></div>
        </div> : <div className="mt-[18px] min-h-16">{status}</div>}
        <div className="mt-11 grid grid-cols-3 gap-3" data-account-grid="3x2">
          {tiles.map(([key, target, icon]) => <button type="button" key={key} onClick={() => future(target)}
            data-account-shortcut={key} className="flex min-h-[100px] min-w-0 flex-col items-center justify-center gap-2 rounded-md bg-card-surface px-1 text-center text-[14px] font-medium leading-[17.5px] hover:bg-cinnabar-soft">
            <Icon name={icon} /> <span className="break-words">{t[key]}</span>
          </button>)}
        </div>
      </>; break;
    case "/auth":
      content = <section className="mx-auto max-w-md pt-6 text-center">
        <div className="text-xl font-semibold">HSK AI</div><h2 className="mt-3 text-[22px] font-semibold">{t.providers}</h2>
        <p className="mx-3 mt-3 text-sm text-ink-secondary">{t.signInIntro}</p>
        <div className="mt-6 grid gap-3">
          {[t.google, t.telegram].map((label) => <button key={label} type="button" disabled className="min-h-12 rounded-md border border-divider bg-card-surface text-ink-secondary">{label}</button>)}
        </div>
        <p role="status" className="mt-3 text-sm text-ink-secondary">{t.authUnavailable}</p>
        <p className="mt-3 text-sm text-ink-secondary">{t.noSubmit}</p>
        <button type="button" onClick={byPath} className="mt-3 min-h-11 text-cinnabar-dark">{t.shop}</button>
      </section>; break;
    case "/settings":
      content = <div className="pt-2">
        <div className="mb-3 min-h-[72px]"><ActionRow icon="user" label={t.account} detail={t.accountNote} run={() => future("/settings/account")} /></div>
        <ActionRow icon="down" label={t.language + " · " + (lang === "tj" ? "Тоҷикӣ" : "Русский")} run={() => showLanguage(!languageOpen)} />
        {languageOpen && <div className="flex gap-3">{(["tj", "ru"] as const).map((language) => <button key={language}
          type="button" aria-pressed={lang === language} className="min-h-11 rounded-md border border-divider px-3"
          onClick={() => { changeLang(language); showLanguage(false); }}>{language === "tj" ? "Тоҷикӣ" : "Русский"}</button>)}</div>}
        <div className="mt-3 border-y border-divider py-3">
          <ActionRow icon="bell" label={t.channel} detail={t.notConfigured} run={() => future("/settings/notifications")} />
          <label className="flex min-h-14 items-center justify-between gap-2 text-ink-secondary">
            {t.promo}<input type="checkbox" role="switch" disabled aria-label={t.promo} className="size-5" />
          </label>
        </div>
        <div className="border-b border-divider py-2">
          <ActionRow icon="check" label={t.privacy} run={() => future("/settings/about")} />
          <ActionRow icon="card" label={t.terms} run={() => future("/settings/about")} />
          <ActionRow icon="help" label={t.about} run={() => future("/settings/about")} />
        </div>
        <ActionRow icon="undo" label={t.logout} {...(customer && logout !== "pending" ? {
          run: () => { setLogout("pending"); void signOutShopCustomer().then((ok) => {
            setLogout(ok ? "idle" : "error"); refreshSession(); if (ok) navigate("/profile");
          }); },
        } : {})} />
        {logout === "error" && <p role="alert" className="text-sm text-ink-secondary">{t.unavailable}</p>}
        <button type="button" onClick={() => future("/settings/delete")} className="mt-4 min-h-11 w-full text-cinnabar-dark">{t.delete}</button>
      </div>; break;
    case "/settings/about":
      content = <article className="rounded-md bg-card-surface p-4"><h2 className="text-lg font-semibold">HSK AI SHOP</h2><p className="mt-2 text-sm leading-5">{t.legal}</p></article>; break;
    case "/settings/delete":
      content = <><p className="mb-4 rounded-md bg-card-surface p-4 text-sm leading-5">{t.deleteNote}</p>{status}
        <button type="button" disabled className="mt-4 min-h-11 text-ink-secondary">{t.requestDeletion}</button></>; break;
    case "/settings/notifications":
      content = <>{status}<ActionRow icon="bell" label={t.install} run={() => future("/settings/install")} /></>; break;
    case "/settings/install":
      content = <section className="rounded-md bg-card-surface p-4"><h2 className="text-lg font-semibold">{t.iosTitle}</h2><p className="my-3 text-sm">{t.iosIntro}</p>
        <ol className="ml-5 list-decimal space-y-3 text-sm">{t.iosSteps.map((step) => <li key={step}>{step}</li>)}</ol><p className="mt-4 text-sm text-ink-secondary">{t.notConfigured}</p></section>; break;
    case "/settings/account": content = status; break;
    case "/favorites": content = <><AccountFilters labels={[t.all, "LakLak", t.china]} />{status}</>; break;
    case "/returns": content = returnHistory ?? <><AccountFilters labels={[t.active, t.history]} />{status}</>; break;
    case "/payments": content = payments ?? <><AccountFilters labels={[t.all, t.payment, t.refund]} />{status}</>; break;
    case "/addresses": content = <>{status}<button type="button" disabled className="mt-4 min-h-11 text-ink-secondary">{t.addAddress}</button></>; break;
    case "/notifications": content = inbox ?? <><AccountFilters labels={[t.all, t.orders, t.offers]} />{status}
      <button type="button" disabled className="mt-4 min-h-11 text-ink-secondary">{t.readAll}</button></>; break;
    case "/support":
      content = <><section className="rounded-md bg-card-surface p-4"><p className="mb-2 text-sm">{t.contactIntro}</p>
        {safeTelegram ? <a href={safeTelegram} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-cinnabar-dark">{t.contact}</a>
          : <p className="text-sm text-ink-secondary">{t.contact} · {t.notConfigured}</p>}
      </section><h2 className="mt-6 text-lg font-semibold">{t.faq}</h2>
      <div className="divide-y divide-divider">{t.faqItems.map(([question, answer]) => <details key={question} className="py-2">
        <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium">{question}</summary><p className="pb-3 text-sm text-ink-secondary">{answer}</p></details>)}</div></>; break;
    default: content = status;
  }

  return <div className="min-h-dvh bg-paper-raised text-ink" data-shop-account-board={path}>
    <main className="mx-auto min-h-dvh max-w-[560px] px-4 pb-24 pt-[env(safe-area-inset-top)]">
      <header className={profile ? "flex h-[70px] items-center justify-between" : "flex h-[70px] items-center gap-[6px]"}>
        {!profile && <button type="button" aria-label={t.back} className="-ml-2 grid size-11 shrink-0 place-items-center rounded-sm"
          onClick={path === "/auth" ? byPath : () => { const parent = parentByPath[path] ?? "/profile"; if (back) back(parent as AccountReturnPath); else navigate(parent); }}><Icon name="back" /></button>}
        <h1 className={profile ? "min-w-0 break-words text-[26px] font-semibold leading-[33px]" : "min-w-0 break-words text-[25px] font-semibold leading-8"}>{stateTitle(path, t)}</h1>
        {profile && <button type="button" aria-label={t.settings} className="-mr-2 grid size-12 place-items-center rounded-sm" onClick={() => future("/settings")}><Icon name="gear" /></button>}
      </header>
      {content}
      {isRecPage && recommendations && <section className="mt-10" aria-label={t.recommendation}><h2 className="mb-3 text-[21px] font-semibold">{t.recommendation}</h2>{recommendations}</section>}
    </main>
  </div>;
}
