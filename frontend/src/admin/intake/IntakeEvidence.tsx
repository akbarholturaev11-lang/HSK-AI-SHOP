import { useCallback, useState, type MouseEvent } from "react";
import { intakeDraftSchema, intakeSearchProductSchema, jobIdSchema, type IntakeDraft } from "@hsk-ai-shop/shared";
import { z } from "zod";
import { Button } from "../../ui/Button";
import type { Lang } from "../access/copy";
import { AdminBackButton } from "../navigation/BackButton";
import { useNestedAdminReadBack } from "../navigation/nested";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";
const root = "/api/v1/owner/intake";
const listSchema = z.object({ drafts: z.array(intakeDraftSchema) }).strict();
const detailSchema = z.object({ draft: intakeDraftSchema }).strict();
const searchSchema = z.object({ products: z.array(intakeSearchProductSchema) }).strict();
const channel = (draft: IntakeDraft) => draft.channel === "china" ? "Хитой" : draft.channel === "laklak" ? "LakLak" : "Танланмаган";
const missing = {
  channel: "Канал", product: "Товар", pack_qty: "Тўплам миқдори", evidence: "Далил", source_url: "Манба ҳаволаси",
  source_identity: "Аниқ манба", non_discounted_price: "Чегирмасиз нарх", currency: "Валюта",
  availability: "Мавжудлиги", cargo_cost: "Карго ҳақи",
} as const;
type Navigate = ((path: string) => void) | undefined;

function ProductLink({ id, label, navigate }: { id: string; label: string; navigate?: Navigate }) {
  const path = `/admin/products?record=${encodeURIComponent(id)}`;
  const open = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!navigate || event.button || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    event.preventDefault(); navigate(path);
  };
  return <a href={path} onClick={open} className="inline-flex min-h-11 items-center break-words text-sm font-semibold text-cinnabar-dark">{label}</a>;
}

function Matches({ lang, query, navigate }: { lang: Lang; query: string; navigate?: Navigate }) {
  const state = useOwnerRead(`${root}/search?q=${encodeURIComponent(query)}`, searchSchema);
  if (state.status !== "ready") return <OwnerReadMessage lang={lang} state={state} rows={2} uzbek />;
  return state.data.products.length ? <ul className="mt-3 divide-y divide-divider">
    {state.data.products.map((item) => <li key={item.id}><ProductLink id={item.id} navigate={navigate} label={lang === "ru" ? item.title_ru : item.title_tj} /></li>)}
  </ul> : <p className="mt-3 text-sm text-ink-secondary" role="status">Мос товар топилмади.</p>;
}

function SavedIntake({ lang, id, navigate }: { lang: Lang; id: string; navigate?: Navigate }) {
  const state = useOwnerRead(`${root}/${encodeURIComponent(id)}`, detailSchema);
  if (state.status !== "ready") return <OwnerReadMessage lang={lang} state={state} rows={3} uzbek />;
  const draft = state.data.draft;
  if (draft.job_id !== id) return <p role="status">Бу қоралама тасдиқланмади.</p>;
  return <section data-private-evidence data-testid="owner-intake-draft" className="rounded-2xl bg-paper-raised p-5">
    <h2 className="text-xl font-bold">Сақланган маълумот</h2>
    <dl className="mt-3 divide-y divide-divider text-sm">
      {[
        ["Канал", channel(draft)], ["Манба", draft.source_url ?? "Киритилмаган"],
        ["Тўплам миқдори", draft.pack_qty ?? "Киритилмаган"], ["Далиллар сони", draft.evidence_ids.length],
      ].map(([label, value]) => <div key={label} className="flex min-h-11 flex-wrap justify-between gap-2 py-2">
        <dt>{label}</dt><dd className="min-w-0 font-semibold [overflow-wrap:anywhere]">{value}</dd>
      </div>)}
    </dl>
    {draft.missing_fields.length > 0 && <div className="mt-4">
      <h3 className="font-semibold">Етишмаётган маълумот</h3>
      <ul className="mt-2 flex flex-wrap gap-2">{draft.missing_fields.map((name)=>
        <li key={name} className="rounded-lg bg-card-surface px-2 py-1 text-sm">{missing[name]}</li>)}</ul>
    </div>}
    {draft.product_id && <ProductLink id={draft.product_id} label="Боғланган товарни очиш" navigate={navigate} />}
    <p className="mt-3 text-sm text-ink-secondary">Бу ерда сақланган маълумот кўринади; нарх, манба ва нашр ўзгартирилмайди.</p>
  </section>;
}

export function IntakeEvidence({ lang, navigate }: { lang: Lang; navigate?: Navigate }) {
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [selected, select] = useState<string | null>(null);
  const state = useOwnerRead(root, listSchema);
  const close = useCallback(() => select(null), []);
  const frames = useNestedAdminReadBack(true, selected ? "intake-draft" : "intake-list", selected ? 1 : 0, close);
  return <div ref={frames.bodyRef} data-testid="admin-intake">
    {selected && <AdminBackButton onBack={frames.back} />}
    <h1 className="mb-4 text-[29px] font-bold leading-[42px]">{selected ? "Қабул қораламаси" : "Товар қабул қилиш"}</h1>
    {selected ? <SavedIntake id={selected} lang={lang} navigate={navigate} /> : <div className="grid gap-4 lg:grid-cols-2">
      <section className="min-w-0 rounded-2xl bg-paper-raised p-5">
        <h2 className="text-xl font-bold">Қораламалар</h2>
        {state.status !== "ready" ? <OwnerReadMessage lang={lang} state={state} rows={3} uzbek />
          : state.data.drafts.length === 0 ? <p className="mt-3 text-sm text-ink-secondary" role="status">Ҳали қабул қораламаси йўқ.</p>
            : <ul className="mt-2 divide-y divide-divider">{state.data.drafts.map((draft)=>
              <li key={draft.job_id}><button type="button" className="flex min-h-12 w-full flex-wrap items-center justify-between gap-2 py-2 text-left font-semibold"
                onClick={() => { if (jobIdSchema.safeParse(draft.job_id).success) { frames.forward(); select(draft.job_id); } }}>
                <span className="break-words text-sm [overflow-wrap:anywhere]">{channel(draft)} · {draft.job_id}</span>
                <span className="text-xs text-ink-secondary">{draft.state === "SUCCEEDED" ? "Якунланган" : draft.blocker_code ? "Тўсиқ бор" : "Қоралама"}</span>
              </button></li>)}</ul>}
      </section>
      <section className="min-w-0 rounded-2xl bg-paper-raised p-5">
        <h2 className="text-xl font-bold">Мавжуд товар</h2>
        <form role="search" className="mt-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); setQuery(input.trim()); }}>
          <input type="search" aria-label="Мавжуд товарни қидириш" className="min-h-11 min-w-0 grow rounded-lg border border-divider bg-paper px-3 text-base" value={input} maxLength={160}
            onChange={(e) => { setInput(e.target.value); if (!e.target.value.trim()) setQuery(""); }} placeholder="Ном ёки код" />
          <Button type="submit" disabled={!input.trim()}>Қидириш</Button>
        </form>
        {query && <Matches query={query} lang={lang} navigate={navigate} />}
      </section>
    </div>}
  </div>;
}
