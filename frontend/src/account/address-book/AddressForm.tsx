import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { customerPhoneSchema, type CustomerLocalityDirectory } from "@hsk-ai-shop/shared";
import { z } from "zod";
import type { Lang } from "../../locales";
import { withCustomerReadDeadline } from "../customerRead";
import { createCustomerWriter } from "../customerWrite";
import { readLocalityDirectory } from "./localityDirectory";

export interface EditableAddress {
  id: string; revision: number; label: string; recipient_name: string; street: string | null; is_default: boolean;
  locality: { id: string; label_tj: string; label_ru: string; available: boolean };
}

const COPY = {
  tj: {
    label: "Номи суроға", labelHint: "Масалан: Хона, Кор", recipient: "Номи қабулкунанда", phone: "Телефон", locality: "Шаҳр ё ноҳия",
    choose: "Интихоб кунед", street: "Кӯча ва хона", note: "Эзоҳ барои расонидан", optional: "ихтиёрӣ",
    pickup: "Барои гирифтани бор аз анбор танҳо шаҳр ё ноҳия лозим аст.",
    save: "Сабт кардан", saving: "Сабт мешавад…", makeDefault: "Асосӣ кардан", primary: "Ин суроғаи асосӣ аст.",
    remove: "Нест кардани суроға", removeAsk: "Суроғаро нест кунам?", yes: "Ҳа, нест кун", no: "Не",
    loading: "Суроға бор мешавад…", failed: "Маълумоти суроға бор нашуд.", retry: "Боз кӯшиш кунед",
    archived: "Ин шаҳр ё ноҳия дигар дастрас нест. Дигарашро интихоб кунед.",
    errors: {
      label: "Номи суроғаро нависед.", recipient_name: "Номи қабулкунандаро нависед.", contact_phone: "Рақами телефонро бо рамзи кишвар нависед.",
      locality_id: "Шаҳр ё ноҳияро интихоб кунед.",
    },
    conflict: "Суроға дар ҷои дигар тағйир ёфт. Саҳифаро аз нав кушоед.", limit: "То 50 суроға сабт кардан мумкин аст. Яке аз кӯҳнаҳоро нест кунед.",
    unknown: "Сабт тасдиқ нашуд. Боз пахш кунед: он ду бор сабт намешавад.", refused: "Сабт нашуд. Маълумотро санҷед.",
    signedOut: "Аввал ба ҳисоб ворид шавед.",
  },
  ru: {
    label: "Название адреса", labelHint: "Например: Дом, Работа", recipient: "Имя получателя", phone: "Телефон", locality: "Город или район",
    choose: "Выберите", street: "Улица и дом", note: "Комментарий к доставке", optional: "необязательно",
    pickup: "Для самовывоза со склада достаточно города или района.",
    save: "Сохранить", saving: "Сохранение…", makeDefault: "Сделать основным", primary: "Это основной адрес.",
    remove: "Удалить адрес", removeAsk: "Удалить этот адрес?", yes: "Да, удалить", no: "Нет",
    loading: "Загрузка адреса…", failed: "Не удалось загрузить данные адреса.", retry: "Повторить",
    archived: "Этот город или район больше недоступен. Выберите другой.",
    errors: {
      label: "Укажите название адреса.", recipient_name: "Укажите имя получателя.", contact_phone: "Укажите номер телефона с кодом страны.",
      locality_id: "Выберите город или район.",
    },
    conflict: "Адрес изменён в другом месте. Откройте страницу заново.", limit: "Можно сохранить до 50 адресов. Удалите один из старых.",
    unknown: "Сохранение не подтверждено. Нажмите ещё раз: запись не задвоится.", refused: "Не сохранено. Проверьте данные.",
    signedOut: "Сначала войдите в аккаунт.",
  },
} as const;

type Fields = { label: string; recipient_name: string; contact_phone: string; locality_id: string; street: string; delivery_note: string };
type Required = keyof (typeof COPY)["tj"]["errors"];
const contactSchema = z.object({ contact_phone: z.string(), delivery_note: z.string().nullable() });

export function firstAddressProblem(fields: Fields): Required | null {
  if (!fields.label.trim()) return "label";
  if (!fields.recipient_name.trim()) return "recipient_name";
  if (!customerPhoneSchema.safeParse(fields.contact_phone).success) return "contact_phone";
  return fields.locality_id ? null : "locality_id";
}

const inputClass = "mt-2 block min-h-12 w-full rounded-md border border-divider bg-paper-raised px-3 text-[16px] font-normal text-ink aria-invalid:border-cinnabar-dark";

export function AddressForm({ lang, address, onSaved, fetcher }: {
  lang: Lang; address?: EditableAddress | undefined; onSaved: () => void; fetcher?: typeof fetch;
}) {
  const t = COPY[lang];
  const id = address?.id;
  const [attempt, retry] = useState(0);
  const [loaded, setLoaded] = useState<{ attempt: number; directory?: CustomerLocalityDirectory }>();
  const [fields, setFields] = useState<Fields>({ label: address?.label ?? "", recipient_name: address?.recipient_name ?? "", contact_phone: "+992 ",
    locality_id: address?.locality.available ? address.locality.id : "", street: address?.street ?? "", delivery_note: "" });
  const [problem, setProblem] = useState<Required>();
  const [failure, setFailure] = useState<"conflict" | "limit" | "unknown" | "refused" | "signedOut">();
  const [busy, setBusy] = useState(false);
  const [asking, ask] = useState(false);
  const [write] = useState(() => createCustomerWriter(fetcher));
  useEffect(() => {
    const controller = new AbortController();
    const read = fetcher ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
    const start = setTimeout(() => void Promise.all([
      readLocalityDirectory(controller.signal, read),
      id === undefined ? null : withCustomerReadDeadline(controller.signal, async (signal) => {
        const response = await read(`/api/v1/customer/addresses/${encodeURIComponent(id)}/contact`, { credentials: "same-origin", cache: "no-store", signal });
        if (!response.ok) throw new Error("address_unavailable");
        return contactSchema.parse(await response.json());
      }),
    ]).then(([directory, contact]) => {
      if (controller.signal.aborted) return;
      if (contact) setFields((old) => ({ ...old, contact_phone: contact.contact_phone, delivery_note: contact.delivery_note ?? "" }));
      setLoaded({ attempt, directory });
    }).catch(() => { if (!controller.signal.aborted) setLoaded({ attempt }); }), 0);
    return () => { clearTimeout(start); controller.abort(); };
  }, [id, attempt, fetcher]);

  if (loaded?.attempt !== attempt) return <div role="status" aria-busy="true" className="grid gap-5"><span className="sr-only">{t.loading}</span>
    {[1, 2, 3, 4].map((row) => <span key={row} aria-hidden="true" className="h-[74px] rounded-md bg-card-surface motion-safe:animate-pulse" />)}</div>;
  if (!loaded.directory) return <p role="alert" className="rounded-md bg-card-surface p-4">{t.failed}
    <button type="button" onClick={() => retry((n) => n + 1)} className="block min-h-11 text-cinnabar-dark">{t.retry}</button></p>;

  const run = async (request: ReturnType<typeof write>) => {
    setBusy(true); setFailure(undefined);
    const result = await request;
    setBusy(false);
    if (result.kind === "done") return onSaved();
    setFailure(result.kind === "conflict" ? (address ? "conflict" : "limit") : result.kind === "signed-out" ? "signedOut" : result.kind);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const wrong = firstAddressProblem(fields);
    setProblem(wrong ?? undefined);
    if (wrong) { document.getElementById(`address-${wrong}`)?.focus(); return; }
    const body = { label: fields.label.trim(), recipient_name: fields.recipient_name.trim(), contact_phone: fields.contact_phone.trim(),
      locality_id: fields.locality_id, street: fields.street.trim() || null, delivery_note: fields.delivery_note.trim() || null };
    void run(address ? write("PUT", `addresses/${address.id}`, { ...body, expected_revision: address.revision }) : write("POST", "addresses", body));
  };
  const change = (name: keyof Fields) => (event: { target: { value: string } }) => {
    setFields((old) => ({ ...old, [name]: event.target.value }));
    setFailure(undefined); if (problem === name) setProblem(undefined);
  };
  const bind = (name: keyof Fields, max: number) => ({ id: `address-${name}`, name, value: fields[name], maxLength: max, disabled: busy, onChange: change(name), className: inputClass,
    "aria-invalid": problem === name || undefined, "aria-describedby": problem === name ? `address-${name}-error` : undefined });
  const field = (name: keyof Fields, label: string, control: ReactNode, optional = false) => <div>
    <label htmlFor={`address-${name}`} className="text-sm font-semibold">{label}{optional && <span className="font-normal text-ink-secondary"> · {t.optional}</span>}</label>
    {control}
    {problem === name && <p id={`address-${name}-error`} role="alert" className="mt-1.5 text-sm text-cinnabar-dark">{t.errors[name as Required]}</p>}
  </div>;
  const regions = new Map<string, CustomerLocalityDirectory["localities"]>();
  for (const row of loaded.directory.localities) {
    const region = lang === "ru" ? row.region_ru : row.region_tj;
    regions.set(region, [...(regions.get(region) ?? []), row]);
  }
  return <form onSubmit={submit} noValidate className="mx-auto grid max-w-[560px] gap-5" data-testid="address-form">
    {field("label", t.label, <input {...bind("label", 64)} placeholder={t.labelHint} autoComplete="off" />)}
    {field("recipient_name", t.recipient, <input {...bind("recipient_name", 120)} autoComplete="name" />)}
    {field("contact_phone", t.phone, <input {...bind("contact_phone", 32)} type="tel" inputMode="tel" autoComplete="tel" />)}
    {field("locality_id", t.locality, <select {...bind("locality_id", 64)} >
      <option value="">{t.choose}</option>
      {[...regions].map(([region, rows]) => <optgroup key={region} label={region}>
        {rows.map((row) => <option key={row.id} value={row.id}>{lang === "ru" ? row.label_ru : row.label_tj}</option>)}
      </optgroup>)}
    </select>)}
    {address && !address.locality.available && <p role="status" className="-mt-3 text-sm text-gold-ink">{t.archived}</p>}
    {field("street", t.street, <input {...bind("street", 240)} autoComplete="street-address" />, true)}
    {field("delivery_note", t.note, <input {...bind("delivery_note", 240)} autoComplete="off" />, true)}
    <p className="text-sm leading-5 text-ink-secondary">{t.pickup}</p>
    {failure && <p role="alert" className="text-sm text-cinnabar-dark">{t[failure]}</p>}
    <button type="submit" disabled={busy} aria-busy={busy || undefined}
      className="min-h-12 w-full rounded-md bg-cinnabar-dark text-[16px] font-semibold text-paper-raised disabled:opacity-60">{busy ? t.saving : t.save}</button>
    {address && <div className="grid gap-1 border-t border-divider pt-3 text-center">
      {address.is_default ? <p className="py-2 text-sm text-jade-ink">{t.primary}</p>
        : <button type="button" disabled={busy || !address.locality.available} onClick={() => void run(write("POST", `addresses/${address.id}/default`, { expected_revision: address.revision }))}
          className="min-h-11 font-semibold disabled:opacity-60">{t.makeDefault}</button>}
      {asking ? <div role="group" aria-label={t.removeAsk} className="grid gap-2 rounded-md bg-card-surface p-3">
        <p className="text-sm">{t.removeAsk}</p>
        <div className="flex justify-center gap-3">
          <button type="button" disabled={busy} onClick={() => void run(write("DELETE", `addresses/${address.id}?revision=${address.revision}`))}
            className="min-h-11 rounded-md border border-cinnabar-dark px-4 font-semibold text-cinnabar-dark disabled:opacity-60">{t.yes}</button>
          <button type="button" disabled={busy} onClick={() => ask(false)} className="min-h-11 rounded-md border border-divider bg-paper-raised px-4">{t.no}</button>
        </div>
      </div> : <button type="button" disabled={busy} onClick={() => ask(true)} className="min-h-11 text-cinnabar-dark disabled:opacity-60">{t.remove}</button>}
    </div>}
  </form>;
}
