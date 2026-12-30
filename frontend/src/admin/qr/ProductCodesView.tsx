import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import type { Lang } from "../access/copy";
import { OWNER_SESSION_INVALID_EVENT } from "../access/api";
import { ownerQrProductId } from "../queue-record";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";
import { CreatePublicLinkCard, SelectedLinkControls } from "./ProductCodeActions";
import { RewardCampaignsPanel } from "./RewardCampaignsPanel";

const registrySchema = z.object({
  links: z.array(z.object({
    id: z.string(), slug: z.string().regex(/^[a-z0-9-]{3,48}$/),
    targetKind: z.enum(["product", "batch", "catalog", "hsk_level", "order_entry"]),
    printGroupRef: z.string().nullable(), productId: z.string().nullable(),
    destination: z.string(), source: z.string().nullable(),
    medium: z.string().nullable().optional(),
    campaignRef: z.string().nullable().optional(),
    rightsEvidenceRef: z.string().nullable().optional(),
    packagingRightsVerified: z.boolean(), productPrintAvailable: z.boolean().optional(),
    state: z.enum(["ACTIVE", "PAUSED"]),
    revision: z.number().int().positive().default(1),
  })).max(200),
});

const copy = {
  tj: {
    crumbs: "Маҳсулот / Рамзҳои оммавӣ", back: "Маҳсулот", title: "Рамзи маҳсулот",
    product: "Маҳсулот", batch: "Силсила", destination: "Самти гузариш", target: "Саҳифаи танзимшуда",
    code: "Истиноди оммавӣ", source: "Манбаъ", rights: "Тасдиқи ҷойгиркунӣ дар баста",
    yes: "Тасдиқшуда", no: "Тасдиқ нашудааст", active: "Фаъол", paused: "Таваққуф",
    card: "Корти дутарафа", blocked: "Чоп ва пешнамоиши рамз дар ин ҷо дастрас нест.",
    noLinks: "Ягон рамзи маҳсулот сабт нашудааст.", noKind: "Дар ин бахш рамз нест.",
    limit: "То 200 пайванди охир аз феҳрист хонда мешавад.", select: "Интихоби рамз",
  },
  ru: {
    crumbs: "Товары / Публичные коды", back: "Товары", title: "Код товара",
    product: "Товар", batch: "Партия", destination: "Направление перехода", target: "Настроенная страница",
    code: "Публичная ссылка", source: "Источник", rights: "Разрешение вкладывать карточку в упаковку",
    yes: "Подтверждено", no: "Не подтверждено", active: "Активен", paused: "На паузе",
    card: "Двусторонняя карточка", blocked: "Печать и просмотр QR здесь недоступны.",
    noLinks: "Коды товаров пока не зарегистрированы.", noKind: "В этом разделе нет кодов.",
    limit: "Из реестра считываются до 200 последних ссылок.", select: "Выбор кода",
  },
} as const;

const UZ = {
  crumbs: "Товарлар", title: "Товар кодлари", product: "Товар", batch: "Партия", destination: "Сақланган йўналиш",
  target: "Очилиш саҳифаси", code: "Очиқ ҳавола", source: "Манба", rights: "Қадоққа қўйиш рухсати",
  yes: "Тасдиқланган", no: "Тасдиқланмаган", active: "Фаол", paused: "Тўхтатилган",
  card: "Чоп этиш", blocked: "Чоп этиш учун фаол код ва тасдиқланган қадоқ ҳужжати керак.",
  front: "Олд томонни юклаш", backSide: "Орқа томонни юклаш", failedPrint: "Чоп файлини юклаб бўлмади.", downloadReady: "Чоп файли юклашга берилди.",
  noLinks: "Товар ёки партия коди қайд этилмаган.", noKind: "Бу бўлимда код йўқ.",
  limit: "Реестрдаги энг сўнгги 200 та ҳаволагача кўрсатилган.", select: "Кодни танланг",
} as const;

const card = "min-w-0 rounded-2xl bg-paper-raised p-6 shadow-sm";
const selectors = ["product", "batch"] as const;
type Filter = (typeof selectors)[number];

const sides = ["front", "back"] as const;

export function ProductCodesView({ lang, navigate, uzbek = false, recordRef, hasContextBack = false }: {
  lang: Lang; navigate?: ((path: string) => void) | undefined; uzbek?: boolean;
  recordRef?: string | undefined; hasContextBack?: boolean;
}) {
  const t = uzbek ? UZ : copy[lang];
  const productId = ownerQrProductId(recordRef);
  const productPath = productId ? `/admin/products?record=${encodeURIComponent(productId)}` : "/admin/products";
  const target = productId ? `/api/v1/owner/links?product=${encodeURIComponent(productId)}` : "/api/v1/owner/links";
  const state = useOwnerRead(target, registrySchema, 5_000);
  const [filter, setFilter] = useState<Filter>("product");
  const [selected, setSelected] = useState<Partial<Record<Filter, string>>>({});
  const eligible = state.status === "ready" ? state.data.links.filter((v) =>
    v.targetKind === filter && (productId === undefined || v.productId === productId)) : [];
  const item = eligible.find((v) => v.id === selected[filter]) ?? eligible[0];
  const [printState, setPrintState] = useState<{ id: string; status: "pending" | "failed" | "ready" }>();
  const activePrint = useRef<AbortController | null>(null);
  useEffect(() => () => activePrint.current?.abort(), []);
  async function download(side: (typeof sides)[number]) {
    if (!productId || !item || item.productPrintAvailable !== true || !/^lnk_[A-Za-z0-9_-]{22}$/.test(item.id) || activePrint.current) return;
    const controller = new AbortController();
    activePrint.current = controller;
    setPrintState({ id: item.id, status: "pending" });
    try {
      const response = await fetch(`/api/v1/owner/links/${item.id}/product-print?${new URLSearchParams({ product: productId, side })}`, {
        credentials: "same-origin", cache: "no-store", signal: controller.signal, headers: { Accept: "image/svg+xml" },
      });
      if (response.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      if (!response.ok || !response.headers.get("content-type")?.startsWith("image/svg+xml")) throw new Error("print_unavailable");
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `qr-${item.slug}-${side}.svg`;
      document.body.append(link);
      try { link.click(); } finally { link.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 30_000); }
      setPrintState({ id: item.id, status: "ready" });
    } catch {
      if (!controller.signal.aborted) { setPrintState({ id: item.id, status: "failed" }); state.retry(); }
    } finally {
      if (activePrint.current === controller) activePrint.current = null;
    }
  }
  return <div data-testid="product-codes" className="text-ink">
    <header className={uzbek ? "flex flex-wrap items-center justify-between gap-2" : "flex flex-col"}>
      {uzbek && <h1 className="text-[29px] font-bold leading-[42px]">{t.title}</h1>}
      {!hasContextBack && <a href={productPath} onClick={(e) => {
        if (!navigate || e.button || e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;
        e.preventDefault(); navigate(productPath);
      }} className="inline-flex min-h-11 items-center text-sm font-semibold leading-5 text-cinnabar-dark hover:underline">{t.crumbs}</a>}
      {!uzbek && <h1 className="text-[29px] font-bold leading-[42px]">{t.title}</h1>}
    </header>
    <div className="mb-5 mt-6 flex gap-2">
      {selectors.map((value) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}
        className={`min-h-11 rounded-xl px-4 text-sm font-semibold ${filter === value ? "bg-cinnabar-soft text-cinnabar-dark" : "bg-paper-raised text-ink-secondary"}`}>{t[value]}</button>)}
    </div>
    <div className={uzbek ? "grid gap-4" : "grid gap-4 lg:grid-cols-2"}>
      <section className={card}>
        <h2 className="text-[19px] font-bold">{t.destination}</h2>
        {state.status !== "ready" ? <OwnerReadMessage lang={lang} state={state} rows={3} uzbek={uzbek} /> : !item
          ? <p role="status" className="mt-5 min-h-20 text-sm text-ink-secondary">
            {state.data.links.some((v) => v.targetKind === "product" || v.targetKind === "batch") ? t.noKind : t.noLinks}
          </p>
          : <>
            <label className="mt-5 block text-sm font-semibold">{t.select}
              <select value={item.id} onChange={(event) => setSelected({ ...selected, [filter]: event.target.value })}
                className="mt-2 block min-h-11 w-full rounded-xl border border-divider bg-paper-raised px-3 text-base">
                {eligible.map((entry) => <option value={entry.id} key={entry.id}>{entry.slug}</option>)}
              </select>
            </label>
            <dl className="mt-6 divide-y divide-divider">
              {([
                [t.code, `/q/${item.slug}`],
                [t.target, item.destination],
                [t.product, item.productId],
                [t.batch, item.printGroupRef],
                [t.source, item.source],
                [t.rights, item.packagingRightsVerified ? t.yes : t.no],
              ] as const).map(([label, value]) => value && <div className="space-y-1 py-3" key={label}>
                <dt className="text-xs text-ink-secondary">{label}</dt>
                <dd className="break-all font-semibold">{value}</dd>
              </div>)}
            </dl>
            <p className="mt-4 inline-flex rounded-full bg-paper-raised px-3 py-1 text-sm font-semibold">{item.state === "ACTIVE" ? t.active : t.paused}</p>
            {uzbek && <SelectedLinkControls item={item} onChanged={state.retry} />}
          </>}
        {state.status === "ready" && state.data.links.length === 200 && <p className="mt-3 text-xs text-ink-secondary">{t.limit}</p>}
        {uzbek && productId && item && item.productPrintAvailable === true && /^lnk_[A-Za-z0-9_-]{22}$/.test(item.id) ?
          <div className="mt-3 flex flex-wrap gap-2">
            {sides.map((side) => <button key={side} type="button" disabled={printState?.status === "pending"}
              onClick={() => void download(side)} className="min-h-11 rounded-xl border border-divider px-3 text-sm font-semibold">
              {side === "front" ? UZ.front : UZ.backSide}
            </button>)}
          </div> : uzbek && productId && <p className="mt-3 text-sm text-ink-secondary">{t.blocked}</p>}
        {uzbek && printState?.status === "failed" && <p role="alert" className="mt-3 text-sm">{UZ.failedPrint}</p>}
        {uzbek && printState?.id === item?.id && printState?.status === "ready" && <p role="status" className="mt-3 text-sm">{UZ.downloadReady}</p>}
      </section>
      {!uzbek && <section className={card}>
        <h2 className="text-[19px] font-bold">{t.card}</h2>
        <p className="mt-5 rounded-xl bg-paper-raised p-5 text-sm text-ink-secondary">{t.blocked}</p>
      </section>}
    </div>
    {uzbek && state.status === "ready" && (
      <>
        <CreatePublicLinkCard defaultProductId={productId} onCreated={state.retry} />
        <RewardCampaignsPanel />
      </>
    )}
  </div>;
}
