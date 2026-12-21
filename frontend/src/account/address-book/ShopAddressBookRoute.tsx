import { withCustomerReadDeadline } from "../customerRead";
import { useEffect, useState, type ReactNode } from "react";
import { z } from "zod";
import { getMessages, type Lang } from "../../locales";
import { Button, IconButton } from "../../ui";

const localitySchema = z.object({ id: z.string(), label_tj: z.string(), label_ru: z.string() });
const entrySchema = z.object({
  id: z.string(), label: z.string(), recipient_name: z.string(), masked_phone: z.string().regex(/^\+?\d{2,5} \*{4} \d{2}$|^\*{3}$/),
  locality: localitySchema.extend({ available: z.boolean() }), street: z.string().nullable(), is_default: z.boolean(),
});
const directorySchema = z.object({
  addresses: z.array(entrySchema).max(50),
  has_more: z.boolean().default(false),
  default_locality: localitySchema.nullable(),
  default_locality_unavailable: z.boolean(),
});
type Directory = z.infer<typeof directorySchema>;
type Entry = z.infer<typeof entrySchema>;
type AddressSession = { status: "loading" | "guest" | "error" } | { status: "signed-in"; ownerKey: string };

export interface ShopAddressBookRouteProps {
  lang: Lang;
  session: AddressSession;
  editId?: string | null;
  onBack: () => void;
  onOpenAddress: (id: string) => void;
  onSignIn?: () => void;
  onRetrySession?: () => void;
  recommendations?: ReactNode;
  navigation?: ReactNode;
}

const text = {
  tj: {
    title: "Суроғаҳо", details: "Суроғаи сабтшуда", primary: "Асосӣ", add: "Илова кардани суроға",
    unavailable: "Тағйир додани суроға ҳоло дастрас нест.", see: "Дидан", remove: "Нест кардан",
    label: "Номи суроға", recipient: "Қабулкунанда", phone: "Телефон", locality: "Шаҳр ё ноҳия",
    street: "Суроға барои расонидан ба хона", save: "Сабт кардан", missing: "Ин суроға дастрас нест.", restricted: "Суроғаҳои сабтшуда барои ин ҳисоб дастрас нестанд.",
    defaultLocality: "Шаҳр ё ноҳияи асосӣ", archived: "Ин шаҳр ё ноҳия дигар дастрас нест.",
    pickup: "Барои гирифтани бор аз анбор танҳо шаҳр ё ноҳияро нишон диҳед.",
    loading: "Суроғаҳо бор мешаванд", sessionLoading: "Ҳисоб санҷида мешавад",
    sessionError: "Ҳисоб санҷида нашуд.", error: "Суроғаҳо бор нашуданд.", retry: "Аз нав кӯшиш кардан",
    more: "50 суроғаи охирин нишон дода мешаванд.",
    empty: "Ҳанӯз суроғаи сабтшуда нест.", signin: "Ворид шудан",
    guest: "Барои дидани суроғаҳо ба ҳисоби худ ворид шавед.",
  },
  ru: {
    title: "Адреса", details: "Сохранённый адрес", primary: "Основной", add: "Добавить адрес",
    unavailable: "Изменение адресов пока недоступно.", see: "Открыть", remove: "Удалить",
    label: "Название адреса", recipient: "Получатель", phone: "Телефон", locality: "Город или район",
    street: "Адрес доставки на дом", save: "Сохранить", missing: "Этот адрес недоступен.", restricted: "Сохранённые адреса недоступны для этого аккаунта.",
    defaultLocality: "Основной город или район", archived: "Этот город или район больше недоступен.",
    pickup: "Для самовывоза со склада достаточно указать город или район.",
    loading: "Загружаем адреса", sessionLoading: "Проверяем аккаунт",
    sessionError: "Не удалось проверить аккаунт.", error: "Не удалось загрузить адреса.", retry: "Повторить",
    more: "Показаны последние 50 адресов.",
    empty: "Сохранённых адресов пока нет.", signin: "Войти",
    guest: "Войдите в аккаунт, чтобы просмотреть адреса.",
  },
} as const;
type Copy = typeof text[Lang];

function Skeleton({ label }: { label: string }) {
  return <div className="grid min-h-40 content-start gap-4 rounded-[16px] bg-card-surface p-4" role="status" data-testid="address-book-skeleton">
    <span className="sr-only">{label}</span>
    <span aria-hidden="true" className="h-5 w-28 rounded bg-divider motion-safe:animate-pulse" />
    <span aria-hidden="true" className="h-4 w-2/3 rounded bg-divider motion-safe:animate-pulse" />
    <span aria-hidden="true" className="mt-3 h-4 w-36 rounded bg-divider motion-safe:animate-pulse" />
  </div>;
}

const localityName = (item: z.infer<typeof localitySchema>, lang: Lang) => lang === "ru" ? item.label_ru : item.label_tj;

function Preview({ address, t, lang }: { address: Entry; t: Copy; lang: Lang }) {
  const fields = [
    [t.label, address.label], [t.recipient, address.recipient_name], [t.phone, address.masked_phone],
    [t.locality, localityName(address.locality, lang)], [t.street, address.street ?? "—"],
  ];
  return <>
    <dl className="grid gap-6" data-testid="address-preview">
      {fields.map(([label, value]) => <div key={label} className="grid gap-1.5">
        <dt className="text-sm font-semibold">{label}</dt>
        <dd className="flex min-h-12 items-center break-words rounded-md bg-card-surface px-3.5 py-2 text-[15px] [overflow-wrap:anywhere]">{value}</dd>
      </div>)}
    </dl>
    {!address.locality.available && <p className="mt-4 text-gold-ink" role="status">{t.archived}</p>}
    <p className="mt-6 text-sm text-ink-secondary">{t.pickup}</p>
    <div className="mt-6 [&>div]:w-full">
      <Button id="address-save" className="w-full" variant="primary" disabled disabledReason={t.unavailable}>{t.save}</Button>
    </div>
  </>;
}

type FetchState =
  | { kind: "loading" | "error" | "unauthorized" | "unavailable" }
  | { kind: "ready"; data: Directory };

function AddressRecords({ lang, editId, t, onOpenAddress, onSignIn }: {
  lang: Lang; editId: string | null; t: Copy; onOpenAddress: (id: string) => void; onSignIn?: () => void;
}) {
  const [state, setState] = useState<FetchState>({ kind: "loading" });
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void withCustomerReadDeadline(controller.signal, async (signal) => {
        const response = await fetch("/api/v1/customer/addresses", { cache: "no-store", credentials: "same-origin", signal });
        if (response.status === 401) {
          if (!signal.aborted) setState({ kind: "unauthorized" });
          return;
        }
        if (response.status === 404) {
          if (!signal.aborted) setState({ kind: "unavailable" });
          return;
        }
        if (!response.ok) throw new Error("addresses_unavailable");
        const data = directorySchema.parse(await response.json());
        if (!signal.aborted) setState({ kind: "ready", data });
      }).catch(() => {
        if (!controller.signal.aborted) setState({ kind: "error" });
      });
    }, 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [retry]);

  if (state.kind === "loading") return <Skeleton label={t.loading} />;
  if (state.kind === "unauthorized") return <div className="space-y-3 rounded-[16px] bg-card-surface p-4">
    <p>{t.guest}</p>{onSignIn && <Button onClick={onSignIn} variant="primary">{t.signin}</Button>}
  </div>;
  if (state.kind === "unavailable") return <p role="status" className="rounded-[16px] bg-card-surface p-4">{t.restricted}</p>;
  if (state.kind !== "ready") return <div className="space-y-3 rounded-[16px] bg-card-surface p-4">
    <p role="alert">{t.error}</p><Button onClick={() => { setState({ kind: "loading" }); setRetry((value) => value + 1); }}>{t.retry}</Button>
  </div>;

  if (editId) {
    const current = state.data.addresses.find((entry) => entry.id === editId);
    return current ? <Preview address={current} t={t} lang={lang} /> : <p role="status" className="rounded-[16px] bg-card-surface p-4">{t.missing}</p>;
  }

  const { addresses, default_locality, default_locality_unavailable, has_more } = state.data;
  return <>
    {addresses.length > 0 ? <ul className="grid gap-3" data-testid="address-book-list">
      {addresses.map((item) => <li key={item.id} className="flex min-h-40 min-w-0 flex-col gap-2 rounded-[16px] bg-card-surface p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="break-words text-lg font-bold [overflow-wrap:anywhere]">{item.label}</h2>
          {item.is_default && <span className="text-sm font-semibold text-jade-ink">{t.primary}</span>}
        </div>
        <p className="text-[15px] [overflow-wrap:anywhere]">{localityName(item.locality, lang)}{item.street ? ` · ${item.street}` : ""}</p>
        <p className="text-sm text-ink-secondary [overflow-wrap:anywhere]">{item.recipient_name} · {item.masked_phone}</p>
        {!item.locality.available && <p className="text-sm text-gold-ink">{t.archived}</p>}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
          <button type="button" className="min-h-11 font-semibold text-cinnabar-dark" onClick={() => onOpenAddress(item.id)}>{t.see}</button>
          <button type="button" className="min-h-11 text-sm text-ink-secondary disabled:opacity-65" disabled aria-describedby="address-add-reason">{t.remove}</button>
        </div>
      </li>)}
    </ul> : <p role="status" className="rounded-[16px] bg-card-surface p-4">{t.empty}</p>}
    <div className="mt-8 [&>div]:w-full">
    {has_more && <p className="mt-2 text-xs text-ink-secondary">{t.more}</p>}

      <Button id="address-add" className="w-full" variant="primary" disabled disabledReason={t.unavailable}>{t.add}</Button>
    </div>
    {default_locality && <p className="mt-4 text-sm text-ink-secondary">{t.defaultLocality}: {localityName(default_locality, lang)}</p>}
    {default_locality_unavailable && <p className="mt-4 text-sm text-gold-ink">{t.archived}</p>}
  </>;
}

export function ShopAddressBookRoute({ lang, session, editId = null, onBack, onOpenAddress, onSignIn, onRetrySession, recommendations, navigation }: ShopAddressBookRouteProps) {
  const t = text[lang];
  return <div data-testid="address-book" className="min-h-dvh bg-paper-raised text-ink">
    <header className="sticky top-0 z-20 bg-paper-raised pt-[env(safe-area-inset-top)]">
      <div className="shop-buyer-frame shop-buyer-detail-heading mx-auto flex min-h-[72px] max-w-[1000px] items-center gap-1.5 px-1.5 sm:px-5">
        <IconButton label={getMessages(lang).nav.back} onClick={onBack} data-testid="address-book-back" className="shop-buyer-back">
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.8"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19 8 12l7-7" /></svg>
          <span className="hidden lg:inline" aria-hidden="true">{getMessages(lang).nav.back}</span>
        </IconButton>
        <h1 className="text-[22px] font-bold leading-tight">{editId ? t.details : t.title}</h1>
      </div>
    </header>
    <main className={`shop-buyer-frame mx-auto max-w-[1000px] px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:px-8 ${editId ? "pt-4" : "pt-5"}`}>
      {session.status === "signed-in" ? <AddressRecords key={session.ownerKey} lang={lang} editId={editId} t={t} onOpenAddress={onOpenAddress} {...(onSignIn ? { onSignIn } : {})} />
        : session.status === "loading" ? <Skeleton label={t.sessionLoading} />
        : session.status === "guest" ? <div className="space-y-3 rounded-[16px] bg-card-surface p-4"><p>{t.guest}</p>{onSignIn && <Button variant="primary" onClick={onSignIn}>{t.signin}</Button>}</div>
        : <div className="space-y-3 rounded-[16px] bg-card-surface p-4"><p role="alert">{t.sessionError}</p>{onRetrySession && <Button onClick={onRetrySession}>{t.retry}</Button>}</div>}
      {!editId && recommendations && <section className="mt-8">{recommendations}</section>}
    </main>
    {!editId && navigation}
  </div>;
}
