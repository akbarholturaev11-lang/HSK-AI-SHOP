import { lazy, useState, type ReactNode } from "react";
import { RouteLoadBoundary } from "../../ui/RouteLoadBoundary";
import { CustomerHelpPanel } from "../../support/customer-help";
import type { Lang } from "../../locales";
import { Logo } from "../../ui/Logo";
import { EntryLayout, ProviderButton } from "../entry/EntryLayout";
import { ShopAboutGuide, ShopIosGuide } from "./AccountGuides";
import { accountVectors, type AccountIconName } from "./vectors";
import type { SignInNotice } from "./notice";
import type { AccountNavigation, AccountReturnPath, ShopAccountPath } from "./routes";
import { signOutShopCustomer, type ShopCustomerSession } from "./session";
import { AccountChannelDetails, AccountSettingsDetails, ShopSettingsSnapshot, settingsChannelLabel, useSettingsPreview } from "./settingsPreview";

const ShopSignIn = lazy(() => import("./SignIn").then((module) => ({ default: module.ShopSignIn })));
const LegalDocument = lazy(() => import("./LegalDocument").then((module) => ({ default: module.LegalDocument })));
const SupportMessages = lazy(() => import("../../support/customer-help/SupportMessages").then((module) => ({ default: module.SupportMessages })));
const DeletionStatus = lazy(() => import("./DeletionStatus").then((module) => ({ default: module.DeletionStatus })));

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
    signInTitle: "Ворид шудан", google: "Бо Google идома додан", telegram: "Бо Telegram идома додан", shop: "Бозгашт ба мағоза",
    language: "Забон", promo: "Паёмҳои рекламавӣ", saveFailed: "Танзимот сабт нашуд. Боз кӯшиш кунед.",
    privacy: "Махфият", terms: "Шартҳои харид", useTerms: "Шартҳои истифода", logout: "Баромадан", notConfigured: "Ҳоло дастрас нест",
    all: "Ҳама", china: "Аз Чин", active: "Фаъол", history: "Таърих", payment: "Пардохт", refund: "Бозпас",
    offers: "Пешниҳодҳо", addressEdit: "Таҳрири суроға",
    deleteNote: "Танҳо ҳисоби SHOP. Ҳисоби омӯзишии HSK AI ва натиҷаҳои дарсҳоятон боқӣ мемонанд.",
    deletionOffline: "Пайвасти интернет нест.", deletionAssetFailed: "Саҳифаи ҳолати дархост бор нашуд.",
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
    signInTitle: "Вход", google: "Продолжить с Google", telegram: "Продолжить с Telegram", shop: "Вернуться в магазин",
    language: "Язык", promo: "Рекламные сообщения", saveFailed: "Настройка не сохранена. Попробуйте снова.",
    privacy: "Конфиденциальность", terms: "Условия покупки", useTerms: "Условия использования", logout: "Выйти", notConfigured: "Пока недоступно",
    all: "Все", china: "Из Китая", active: "Активные", history: "История", payment: "Оплата", refund: "Возврат",
    offers: "Предложения", addressEdit: "Редактировать адрес",
    deleteNote: "Только аккаунт SHOP. Учебный аккаунт HSK AI и результаты уроков сохранятся.",
    deletionOffline: "Нет подключения к интернету.", deletionAssetFailed: "Не удалось загрузить страницу статуса.",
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
  "/legal/terms": "/settings", "/legal/privacy": "/settings",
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
  /** The order the buyer came from: their question stays tied to it. */
  supportOrderRef?: string | undefined;
  offline?: boolean;
  /** Why the last sign-in came back without a session. */
  authNotice?: SignInNotice | undefined;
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
    case "/legal/terms": return t.useTerms;
    case "/legal/privacy": return t.privacy;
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
  if (session.kind === "guest") return <div role="status" data-account-status="guest"
    className="flex flex-wrap items-center gap-3 rounded-[16px] border border-divider p-4">
    <span className="shrink-0 overflow-hidden rounded-[10px]"><Logo size={40} /></span>
    <p className="min-w-[150px] flex-1 text-[14px] leading-5 text-ink-secondary">{t.guest}</p>
    <button type="button" onClick={onSignIn} className="min-h-11 grow rounded-full bg-cinnabar-dark px-5 text-[15px] font-medium text-paper-raised sm:grow-0">{t.signInTitle}</button>
  </div>;
  return <div role="status" data-account-status={session.kind} className="rounded-md border border-divider bg-card-surface p-4 text-[14px] leading-5 text-ink-secondary">
    {session.kind === "unavailable" ? t.profileUnavailable :
      session.kind === "customer" && session.status === "restricted" ? t.restricted : t.unavailable}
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
  path, lang, session, navigate, changeLang, refreshSession, supportOrderRef, offline, recommendations, resume, back, inbox, returnHistory, payments, authNotice,
}: ShopAccountViewProps) {
  const t = COPY[lang];
  const [logout, setLogout] = useState<"idle" | "pending" | "error">("idle");
  const profile = path === "/profile";
  const customer = session.kind === "customer";
  const [languageOpen, showLanguage] = useState(false);
  const settings = useSettingsPreview(path === "/settings" || path === "/settings/notifications", session, offline ?? false);
  const doLogout = (everywhere = false) => {
    if (!customer || logout === "pending" || offline) return;
    setLogout("pending");
    void signOutShopCustomer(undefined, everywhere).then((ok) => {
      setLogout(ok ? "idle" : "error"); refreshSession(); if (ok) navigate("/profile");
    });
  };
  const isRecPage = ["/profile", "/favorites", "/addresses", "/payments", "/notifications", "/support"].includes(path);
  const future = (target: ShopAccountPath | "/orders") => navigate(target);
  const byPath = () => { if (back) back(resume ?? "/profile"); else navigate(resume ?? "/profile"); };
  const signIn = () => navigate("/auth", path === "/auth" ? "/profile" : path);
  const signInDocuments = session.kind === "guest" || session.kind === "customer" ? session.signIn : undefined;
  const lazyPage = (page: ReactNode) => <RouteLoadBoundary
    loading={<div role="status" aria-busy="true" className="min-h-40 rounded-md bg-card-surface p-4 motion-safe:animate-pulse"><span className="sr-only">{t.loading}</span></div>}
    failed={<div role="alert" className="min-h-28 rounded-md bg-card-surface p-4">
      <p>{t.unavailable}</p><button type="button" onClick={() => window.location.reload()} className="min-h-11 text-cinnabar-dark">{t.retry}</button>
    </div>}>{page}</RouteLoadBoundary>;
  const status = <StatusPanel session={session} t={t} onSignIn={signIn} onRetry={refreshSession} />;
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
    case "/legal/terms": case "/legal/privacy": {
      const terms = path === "/legal/terms";
      content = session.kind === "loading" || session.kind === "idle" ? status : lazyPage(<LegalDocument lang={lang} document={terms ? "terms" : "privacy"}
        requiredVersion={terms ? signInDocuments?.termsVersion : signInDocuments?.privacyVersion}
        onBack={() => back ? back("/settings") : navigate("/settings")} />);
      break;
    }
    case "/auth":
      content = signInDocuments && !(session.kind === "customer" && session.documentsAccepted) ? lazyPage(<ShopSignIn
        key={`${session.kind}:${signInDocuments.termsVersion}:${signInDocuments.privacyVersion}`} lang={lang}
        documents={signInDocuments} knownOwner={session.kind === "customer"} notice={authNotice}
        returnPath={(lang === "ru" ? "/ru" : "") + (resume ?? "/profile")} refreshSession={refreshSession} />)
        : session.kind === "loading" || session.kind === "idle" ? status
        : customer ? <section className="mx-auto max-w-md pt-6 text-center">
          <p role="status" className="text-lg font-semibold">{session.status === "active" ? t.verified : t.restricted}</p>
          <button type="button" onClick={byPath} className="mt-3 min-h-11 text-cinnabar-dark">{t.shop}</button>
        </section> : <EntryLayout title={t.signInTitle} note={t.authUnavailable}>
          <div className="grid gap-3">
            <ProviderButton provider="google" label={t.google} disabled /><ProviderButton provider="telegram" label={t.telegram} disabled />
          </div>
          <button type="button" onClick={byPath} className="mt-5 min-h-11 w-full text-[15px] font-medium text-cinnabar-dark">{t.shop}</button>
        </EntryLayout>; break;
    case "/settings":
      content = <div className="pt-2">
        {offline && <p role="status" className="mb-3 rounded-md bg-card-surface p-3 text-sm text-ink-secondary">{lang === "ru" ? "Нет интернета. Состояние уведомлений неизвестно." : "Интернет нест. Ҳолати огоҳиномаҳо номаълум аст."}</p>}
        <div className="mb-3 min-h-[72px]"><ActionRow icon="user" label={t.account} detail={t.accountNote} run={() => future("/settings/account")} /></div>
        <ActionRow icon="down" label={t.language + " · " + (lang === "tj" ? "Тоҷикӣ" : "Русский")} run={() => showLanguage(!languageOpen)} />
        {languageOpen && <div className="flex gap-3">{(["tj", "ru"] as const).map((language) => <button key={language}
          type="button" aria-pressed={lang === language} className="min-h-11 rounded-md border border-divider px-3"
          onClick={() => { if (language !== lang) settings.save({ locale: language }); changeLang(language); showLanguage(false); }}>{language === "tj" ? "Тоҷикӣ" : "Русский"}</button>)}</div>}
        <div className="mt-3 border-y border-divider py-3">
          <ActionRow icon="bell" label={t.channel} detail={settingsChannelLabel(lang, settings.state)} run={() => future("/settings/notifications")} />
          <label className="flex min-h-14 items-center justify-between gap-2">
            {t.promo}{settings.state.kind === "ready" ?
              <input type="checkbox" role="switch" disabled={settings.saving === "busy"} checked={settings.promo}
                onChange={(event) => settings.save({ promotional_notifications_enabled: event.target.checked })} aria-label={t.promo} className="size-5 accent-cinnabar-dark" /> :
              <span className="text-xs text-ink-secondary" aria-label={settingsChannelLabel(lang, settings.state)}>—</span>}
          </label>
          {settings.saving === "failed" && <p role="alert" className="pb-2 text-sm text-cinnabar-dark">{t.saveFailed}</p>}
          <ShopSettingsSnapshot lang={lang} state={settings.state} retry={settings.retry} />
        </div>
        <div className="border-b border-divider py-2">
          <ActionRow icon="check" label={t.privacy} run={() => future(signInDocuments ? "/legal/privacy" : "/settings/about")} />
          <ActionRow icon="card" label={signInDocuments ? t.useTerms : t.terms} run={() => future(signInDocuments ? "/legal/terms" : "/settings/about")} />
          <ActionRow icon="help" label={t.about} run={() => future("/settings/about")} />
        </div>
        <ActionRow icon="undo" label={t.logout} {...(customer && logout !== "pending" && !offline ? {
          run: () => doLogout(),
        } : {})} />
        {logout === "error" && <p role="alert" className="text-sm text-ink-secondary">{t.unavailable}</p>}
        <button type="button" onClick={() => future("/settings/delete")} className="mt-4 min-h-11 w-full text-cinnabar-dark">{t.delete}</button>
      </div>; break;
    case "/settings/about":
      content = <ShopAboutGuide lang={lang} goBack={() => back ? back("/settings") : navigate("/settings")} />; break;
    case "/settings/delete":
      content = <><p className="mb-4 rounded-md bg-card-surface p-4 text-sm leading-5">{t.deleteNote}</p>
        {offline ? <p role="status" className="min-h-28 rounded-md bg-card-surface p-4">{t.deletionOffline}</p>
          : session.kind === "customer" && session.ownerKey ? <RouteLoadBoundary
            loading={<div role="status" aria-busy="true" className="min-h-40 rounded-md bg-card-surface p-4 motion-safe:animate-pulse"><span className="sr-only">{t.loading}</span></div>}
            failed={<div role="alert" className="min-h-28 rounded-md bg-card-surface p-4">
              <p>{t.deletionAssetFailed}</p><button type="button" onClick={() => window.location.reload()} className="min-h-11 text-cinnabar-dark">{t.retry}</button>
            </div>}>
            <DeletionStatus key={session.ownerKey} owner={session.ownerKey} lang={lang} navigate={navigate} onDeleted={() => { refreshSession(); navigate("/"); }} />
          </RouteLoadBoundary> : status}
      </>; break;
    case "/settings/notifications":
      content = <>{!customer && status}{offline && <p role="status" className="mt-2 text-sm text-ink-secondary">{lang === "ru" ? "Нет интернета." : "Интернет нест."}</p>}<AccountChannelDetails lang={lang} state={settings.state} retry={settings.retry} ownerKey={session.kind === "customer" ? session.ownerKey : undefined} />
        <ActionRow icon="bell" label={t.install} run={() => future("/settings/install")} /></>; break;
    case "/settings/install":
      content = <ShopIosGuide lang={lang} bell={<Icon name="bell" />} openChannels={() => future("/settings/notifications")} />; break;
    case "/settings/account": content = <>
      {!customer && status}
      <AccountSettingsDetails lang={lang} logout={doLogout} busy={logout === "pending"} enabled={customer && !offline} />
      {logout === "error" && <p role="alert" className="mt-2 text-sm text-ink-secondary">{t.unavailable}</p>}
    </>; break;
    case "/favorites": content = <><AccountFilters labels={[t.all, "LakLak", t.china]} />{status}</>; break;
    case "/returns": content = returnHistory ?? <><AccountFilters labels={[t.active, t.history]} />{status}</>; break;
    case "/payments": content = payments ?? <><AccountFilters labels={[t.all, t.payment, t.refund]} />{status}</>; break;
    case "/notifications": content = inbox ?? <><AccountFilters labels={[t.all, t.orders, t.offers]} />{status}</>; break;
    case "/support":
      content = <CustomerHelpPanel lang={lang} navigate={navigate} offline={offline ?? false}
        onSignIn={session.kind === "guest" && session.signIn ? signIn : undefined}
        messages={session.kind === "loading" || session.kind === "idle"
          ? <div role="status" aria-busy="true" className="mt-4 h-40 rounded-md bg-card-surface motion-safe:animate-pulse"><span className="sr-only">{t.loading}</span></div>
          : session.kind === "customer" && session.ownerKey ? lazyPage(<SupportMessages key={session.ownerKey} lang={lang} orderRef={supportOrderRef} />) : undefined}
        {...("telegramContact" in session && session.telegramContact ? { telegramBotHref: session.telegramContact } : {})} />; break;
    default: content = status;
  }

  return <div className="min-h-dvh bg-paper-raised text-ink" data-shop-account-board={path}>
    <main className="shop-account-frame mx-auto min-h-dvh max-w-[560px] px-4 pb-24 pt-[env(safe-area-inset-top)]">
      {!(path === "/returns" && returnHistory) && <header className={profile ? "flex h-[70px] items-center justify-between" : "shop-buyer-detail-heading flex h-[70px] items-center gap-[6px]"}>
        {!profile && <button type="button" aria-label={t.back} className="shop-buyer-back -ml-2 grid size-11 shrink-0 place-items-center rounded-sm"
          onClick={path === "/auth" ? byPath : () => { const parent = parentByPath[path] ?? "/profile"; if (back) back(parent as AccountReturnPath); else navigate(parent); }}><Icon name="back" /><span aria-hidden="true" className="hidden lg:inline">{t.back}</span></button>}
        <h1 className={path === "/auth" ? "sr-only" : profile ? "min-w-0 break-words text-[26px] font-semibold leading-[33px]" : "min-w-0 break-words text-[25px] font-semibold leading-8"}>{stateTitle(path, t)}</h1>
        {profile && <button type="button" aria-label={t.settings} className="-mr-2 grid size-12 place-items-center rounded-sm" onClick={() => future("/settings")}><Icon name="gear" /></button>}
      </header>}
      {path === "/payments" && <p className="shop-desktop-payments-intro mb-5 hidden text-sm leading-6 text-ink-secondary lg:block">{lang === "ru" ? "История платежей и возвратов по вашим заказам." : "Таърихи пардохтҳо ва бозпасдиҳӣ барои фармоишҳои шумо."}</p>}
      {content}
      {isRecPage && recommendations && <section className="mt-10" aria-label={t.recommendation}><h2 className="mb-3 text-[21px] font-semibold">{t.recommendation}</h2>{recommendations}</section>}
    </main>
  </div>;
}
