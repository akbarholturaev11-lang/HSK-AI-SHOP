import { useState } from "react";
import { skuMediaSchema } from "@hsk-ai-shop/shared";
import { z } from "zod";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";
import type { Lang } from "../access/copy";
import { Button } from "../../ui/Button";
import { MediaDraftForm } from "./MediaDraftForm";
import { MediaReviewForm } from "./MediaReviewForm";
import { ownerSkuId } from "../queue-record";

const schema = z.object({ media: z.array(skuMediaSchema) }).strict();
const rights = {
  UNKNOWN: "Номаълум", VERIFIED_OWNED: "Эгалик тасдиқланган", VERIFIED_SUPPLIER_LICENSE: "Етказиб берувчи рухсати тасдиқланган", DENIED: "Рухсат йўқ",
} as const;
const accuracy = { PENDING: "Текширилмаган", APPROVED: "Мос", MISMATCHED: "Мос эмас" } as const;
const reasons = {
  color_mismatch: "Ранг мос эмас", accessory_added: "Ортиқча буюм қўшилган", qty_mismatch: "Миқдор мос эмас",
  spec_mismatch: "Хусусият мос эмас", ai_altered_content: "Расм мазмуни ўзгартирилган",
} as const;

function ExactMediaEvidence({ lang, sku }: { lang: Lang; sku: string }) {
  const state = useOwnerRead(`/api/v1/owner/skus/${encodeURIComponent(sku)}/media`, schema);
  const [draft, setDraft] = useState(false);
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [saved, setSaved] = useState<"bound" | "approved" | "blocked" | null>(null);
  if (state.status !== "ready") return <OwnerReadMessage lang={lang} state={state} uzbek />;
  if (state.data.media.some((item) => item.sku_id !== sku)) return <p role="status">Бу товар турининг расм далили тасдиқланмади.</p>;
  return <>
    <div className="mb-4">
      {draft ? <MediaDraftForm sku={sku} close={() => setDraft(false)} saved={() => {
        setDraft(false); setSaved("bound"); state.retry();
      }} /> : <Button onClick={() => { setSaved(null); setDraft(true); }}>Расм далилини қўшиш</Button>}
      {saved && <p role="status" className="mt-3 text-sm">{saved === "bound" ? "Расм далили бириктирилди. Энди уни кўриб, тасдиқланг."
        : saved === "approved" ? "Расм тасдиқланди." : "Расм ёпилди. Мижозга кўринмайди."}</p>}
    </div>
    {!state.data.media.length && <p role="status">Бу товар турига расм далили бириктирилмаган.</p>}
    <ul className="grid gap-3 lg:grid-cols-2" data-private-evidence>
    {state.data.media.map((item) => {
      const permitted = ['VERIFIED_OWNED', 'VERIFIED_SUPPLIER_LICENSE'].includes(item.rights_state)
        && item.accuracy_state === "APPROVED" && item.status === "APPROVED" && item.public_renderable
        && item.webp_width !== null && item.webp_width === item.webp_height;
      return <li key={item.id} className="min-w-0 rounded-xl bg-card-surface p-4">
        <p className="font-semibold">{permitted ? "Кўрсатишга тасдиқланган" : "Оммавий кўриниш ёпиқ"}</p>
        <dl className="mt-2 divide-y divide-divider text-sm">
          {[
            ["Фойдаланиш ҳуқуқи", rights[item.rights_state]],
            ["Товарга мослиги", accuracy[item.accuracy_state]],
            ...(item.accuracy_blocker ? [["Тўсиқ", reasons[item.accuracy_blocker]]] : []),
            ...(item.source_material_revision === null ? [] : [["Манба версияси", item.source_material_revision]]),
          ].map(([key,value]) => <div key={key} className="flex flex-wrap items-center justify-between gap-2 py-2"><dt>{key}</dt><dd className="font-semibold">{value}</dd></div>)}
        </dl>
        {permitted && <a className="mt-2 inline-flex min-h-11 items-center font-semibold text-cinnabar-dark" href={`/api/v1/owner/media/${encodeURIComponent(item.id)}/webp`} target="_blank" rel="noopener noreferrer">Тасдиқланган расмни очиш</a>}
        {reviewing === `${item.id}:${item.revision}` ? <MediaReviewForm item={item} close={() => setReviewing(null)} done={(approved) => {
          setReviewing(null); setSaved(approved ? "approved" : "blocked"); state.retry();
        }} /> : <Button className="mt-2" onClick={() => { setSaved(null); setReviewing(`${item.id}:${item.revision}`); }}>
          {item.status === "PENDING" ? "Кўриб, тасдиқлаш" : "Қайта кўриб чиқиш"}</Button>}
      </li>;
    })}
    </ul>
  </>;
}

export function MediaEvidence({ lang, recordRef, navigate }: { lang: Lang; recordRef?: string | undefined; navigate?: ((path: string) => void) | undefined }) {
  const sku = ownerSkuId(recordRef);
  return <section data-testid="owner-media-evidence">
    <header className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h1 className="text-[29px] font-bold leading-[42px]">Товар расмлари</h1>
      <a className="inline-flex min-h-11 items-center font-semibold text-cinnabar-dark" href="/admin/products" onClick={(event) => {
        if (!navigate || event.button || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
        event.preventDefault(); navigate("/admin/products");
      }}>Товарлар</a>
    </header>
    <div className="rounded-2xl bg-paper-raised p-5">
      {sku ? <ExactMediaEvidence key={sku} lang={lang} sku={sku} /> : <p>Расмларни кўриш учун «Товарлар»дан товар турини танланг.</p>}
      {sku && <p className="mt-3 text-sm text-ink-secondary">Мижоз фақат тасдиқланган расмни кўради.</p>}
    </div>
  </section>;
}
