import { useCallback, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { evidenceRecordSchema, OPERATION_KEY_HEADER } from "@hsk-ai-shop/shared";
import { Button } from "../../ui/Button";
import { ApiError, newOperationKey, OWNER_SESSION_INVALID_EVENT, type AccessClient } from "./api";
import { useAdminLeaveGuard } from "../navigation/leave";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";

const checkoutTermsSchema = z
  .object({
    version: z.number().int().positive(),
    state: z.enum(["active", "expired", "ended"]),
    seller_legal_name: z.string(),
    terms_tj: z.string(),
    terms_ru: z.string(),
    payment_collection_approved: z.boolean(),
    entrusted_freight_approved: z.boolean(),
    effective_at: z.string(),
    valid_until: z.string(),
  })
  .strict();

const envelopeSchema = z.object({ terms: checkoutTermsSchema.nullable() }).strict();

const field = "mt-1 min-h-11 w-full min-w-0 rounded-lg border border-divider bg-paper px-3 py-2 text-base";
const DOC_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 10 * 1024 * 1024;

const STATE_BADGE: Record<"active" | "expired" | "ended", { label: string; cls: string }> = {
  active: { label: "Амал қиляпти", cls: "bg-jade-soft text-jade-ink" },
  expired: { label: "Муддати ўтган", cls: "bg-gold-soft text-gold-ink" },
  ended: { label: "Тўхтатилган", cls: "bg-card-surface text-ink-secondary" },
};

function tomorrowIsoDate(): string {
  const d = new Date(Date.now() + 24 * 3_600_000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatDate(raw: string): string {
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) return "—";
  return new Intl.DateTimeFormat("uz-Cyrl-UZ", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Dushanbe",
  }).format(ms);
}

export function CheckoutTermsPanel({ client }: { client: AccessClient }) {
  const read = useOwnerRead("/api/v1/owner/checkout-terms", envelopeSchema, 10_000);
  const [editing, setEditing] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [sellerName, setSellerName] = useState("");
  const [termsTj, setTermsTj] = useState("");
  const [termsRu, setTermsRu] = useState("");
  const [validUntilDay, setValidUntilDay] = useState("");
  const [collects, setCollects] = useState(false);
  const [carriesFreight, setCarriesFreight] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [reviewFile, setReviewFile] = useState<File | null>(null);
  const [sellerFile, setSellerFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const lock = useRef(false);
  const reviewDoc = useRef<{ file: File; key: string; ref: string | null } | null>(null);
  const sellerDoc = useRef<{ file: File; key: string; ref: string | null } | null>(null);

  const dirty = editing && Boolean(sellerName || termsTj || termsRu || reviewFile || sellerFile);
  const allowLeave = useCallback(
    () => !lock.current && (!dirty || window.confirm("Шартнома шартларини сақламасдан чиқасизми?")),
    [dirty],
  );
  useAdminLeaveGuard(dirty || busy, allowLeave);

  const terms = read.status === "ready" ? read.data.terms : null;

  function openEditor() {
    setSellerName(terms?.seller_legal_name ?? "");
    setTermsTj(terms?.terms_tj ?? "");
    setTermsRu(terms?.terms_ru ?? "");
    setValidUntilDay("");
    setCollects(terms?.payment_collection_approved ?? false);
    setCarriesFreight(terms?.entrusted_freight_approved ?? false);
    setReviewed(false);
    setReviewFile(null);
    setSellerFile(null);
    setError(null);
    setStatus(null);
    setConfirmEnd(false);
    setEditing(true);
  }

  async function uploadDoc(
    file: File,
    cache: { current: { file: File; key: string; ref: string | null } | null },
  ): Promise<string> {
    if (cache.current?.file !== file) cache.current = { file, key: newOperationKey(), ref: null };
    if (cache.current.ref) return cache.current.ref;
    const res = await fetch("/api/v1/owner/evidence?kind=supplier_document", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      body: file,
      headers: { "Content-Type": file.type, [OPERATION_KEY_HEADER]: cache.current.key },
    });
    if (res.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
    if (res.status >= 500) throw new ApiError("network", res.status);
    if (!res.ok) throw new ApiError("invalid_request", res.status);
    const id = evidenceRecordSchema.parse(await res.json()).id;
    cache.current.ref = id;
    return id;
  }

  async function submitTerms(e: FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    const name = sellerName.trim();
    const tj = termsTj.trim();
    const ru = termsRu.trim();
    if (
      name.length < 2 ||
      !tj ||
      !ru ||
      !validUntilDay ||
      !reviewed ||
      !reviewFile ||
      !sellerFile ||
      !DOC_TYPES.includes(reviewFile.type) ||
      !DOC_TYPES.includes(sellerFile.type) ||
      reviewFile.size > MAX_BYTES ||
      sellerFile.size > MAX_BYTES
    ) {
      setError("Барча майдонлар, иккала ҳужжат (PDF/расм) ва кўрик белгиси талаб қилинади.");
      return;
    }
    const validUntilIso = new Date(`${validUntilDay}T23:59:00Z`).toISOString();
    if (Date.parse(validUntilIso) <= Date.now()) {
      setError("Амал қилиш санаси келажакда бўлиши керак.");
      return;
    }
    lock.current = true;
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const reviewEvidenceRef = await uploadDoc(reviewFile, reviewDoc);
      const sellerEvidenceRef = await uploadDoc(sellerFile, sellerDoc);
      await client.recordCheckoutTerms({
        expected_version: terms?.version ?? 0,
        seller_legal_name: name,
        terms_tj: tj,
        terms_ru: ru,
        review_evidence_ref: reviewEvidenceRef,
        seller_evidence_ref: sellerEvidenceRef,
        payment_collection_approved: collects,
        entrusted_freight_approved: carriesFreight,
        valid_until: validUntilIso,
        reviewed_by_scholar_and_lawyer: true,
      });
      setEditing(false);
      setStatus("Хитой буюртмаси шартлари passkey билан сақланди.");
      read.retry();
    } catch (err) {
      if (err instanceof ApiError && (err.code === "ceremony_cancelled" || err.code === "step_up_required")) {
        setError("Қурилмада passkey тасдиғи бекор қилинди.");
      } else if (err instanceof ApiError && err.status >= 400 && err.status < 500) {
        setError("Шартлар версияси ўзгарган ёки ҳужжатлар мос келмади. Янгилаб текширинг.");
      } else {
        setError("Натижа аниқ эмас. Ўша маълумот билан қайта урининг.");
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function submitEnd() {
    if (lock.current || !terms || terms.state !== "active") return;
    lock.current = true;
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      await client.endCheckoutTerms(terms.version);
      setConfirmEnd(false);
      setStatus("Хитой буюртмаси шартлари тўхтатилди.");
      read.retry();
    } catch (err) {
      if (err instanceof ApiError && (err.code === "ceremony_cancelled" || err.code === "step_up_required")) {
        setError("Қурилмада passkey тасдиғи бекор қилинди.");
      } else {
        setError("Шартларни тўхтатиб бўлмади. Қайта уриниб кўринг.");
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <section
      id="settings-checkout-terms"
      data-testid="owner-checkout-terms"
      data-admin-no-snapshot
      className="mt-5 rounded-2xl bg-paper-raised p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[19px] font-bold leading-[27px]">Хитой буюртмаси шартлари</h2>
        {terms && (
          <span className={`inline-block rounded-sm px-2.5 py-1 text-xs font-semibold ${STATE_BADGE[terms.state].cls}`}>
            {STATE_BADGE[terms.state].label} · v{terms.version}
          </span>
        )}
      </div>
      <p className="mt-1 text-sm text-ink-secondary">
        Тасдиқланган шартларсиз Хитойдан буюртмага нарх юборилмайди ва тўлов қабул қилинмайди.
      </p>

      {status && (
        <p role="status" className="mt-3 rounded-xl bg-jade-soft p-3 text-sm font-semibold text-jade-ink">
          {status}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 rounded-xl bg-cinnabar-soft p-3 text-sm font-semibold text-cinnabar-dark">
          {error}
        </p>
      )}

      {read.status !== "ready" ? (
        <div className="mt-3">
          <OwnerReadMessage lang="tj" state={read} rows={2} uzbek />
        </div>
      ) : (
        <>
          {!terms ? (
            <p className="mt-3 text-sm text-ink-secondary">Шартлар ҳали киритилмаган.</p>
          ) : (
            <dl className="mt-3 divide-y divide-divider text-sm">
              <div className="flex flex-wrap justify-between gap-2 py-2">
                <dt className="text-ink-secondary">Сотувчининг расмий номи</dt>
                <dd className="font-semibold">{terms.seller_legal_name}</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-2 py-2">
                <dt className="text-ink-secondary">Амал қилади</dt>
                <dd className="font-semibold">{formatDate(terms.valid_until)}</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-2 py-2">
                <dt className="text-ink-secondary">Тўловни ўз ҳисобига қабул қилиш</dt>
                <dd className="font-semibold">{terms.payment_collection_approved ? "Ҳа" : "Йўқ"}</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-2 py-2">
                <dt className="text-ink-secondary">Карго маблағини бирга йиғиш</dt>
                <dd className="font-semibold">{terms.entrusted_freight_approved ? "Ҳа" : "Йўқ"}</dd>
              </div>
              <details className="py-2">
                <summary className="cursor-pointer font-semibold text-cinnabar-dark">Шартлар матнини кўриш (TJ / RU)</summary>
                <div className="mt-2 grid gap-3 lg:grid-cols-2">
                  <div className="rounded-xl bg-paper p-3">
                    <p className="text-xs font-semibold text-ink-secondary">Тожикча</p>
                    <p className="mt-1 whitespace-pre-wrap text-sm">{terms.terms_tj}</p>
                  </div>
                  <div className="rounded-xl bg-paper p-3">
                    <p className="text-xs font-semibold text-ink-secondary">Русча</p>
                    <p className="mt-1 whitespace-pre-wrap text-sm">{terms.terms_ru}</p>
                  </div>
                </div>
              </details>
            </dl>
          )}

          {!editing && !confirmEnd && (
            <div className="mt-4 flex flex-wrap gap-2">
              <Button type="button" variant="primary" onClick={openEditor}>
                {terms ? "Янги версия киритиш" : "Шартларни киритиш"}
              </Button>
              {terms?.state === "active" && (
                <Button type="button" onClick={() => { setError(null); setStatus(null); setConfirmEnd(true); }}>
                  Шартларни тўхтатиш
                </Button>
              )}
            </div>
          )}

          {confirmEnd && terms?.state === "active" && (
            <div className="mt-4 space-y-3 rounded-xl bg-card-surface p-4">
              <p className="text-sm font-semibold">
                Хитой буюртмаси шартларини тўхтатсангиз, янги нарх юбориш ёпилади. Тўланган буюртмалар давом этади.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="primary" pending={busy} onClick={() => void submitEnd()}>
                  Қурилмада тасдиқлаш ва тўхтатиш
                </Button>
                <Button type="button" disabled={busy} onClick={() => setConfirmEnd(false)}>
                  Бекор қилиш
                </Button>
              </div>
            </div>
          )}

          {editing && (
            <form className="mt-4 space-y-3 border-t border-divider pt-4" onSubmit={(e) => void submitTerms(e)}>
              <fieldset className="grid gap-3 lg:grid-cols-2" disabled={busy}>
                <label className="text-sm lg:col-span-2">
                  Сотувчининг расмий номи
                  <input
                    required
                    minLength={2}
                    maxLength={160}
                    className={field}
                    value={sellerName}
                    onChange={(e) => setSellerName(e.target.value)}
                  />
                </label>
                <label className="text-sm">
                  Шартлар матни (тожикча)
                  <textarea
                    required
                    rows={4}
                    maxLength={10_000}
                    lang="tg"
                    className={field}
                    value={termsTj}
                    onChange={(e) => setTermsTj(e.target.value)}
                  />
                </label>
                <label className="text-sm">
                  Шартлар матни (русча)
                  <textarea
                    required
                    rows={4}
                    maxLength={10_000}
                    lang="ru"
                    className={field}
                    value={termsRu}
                    onChange={(e) => setTermsRu(e.target.value)}
                  />
                </label>
                <label className="text-sm">
                  Олим ва юрист хулосаси (PDF/расм)
                  <input
                    required
                    type="file"
                    accept={DOC_TYPES.join(",")}
                    className={field}
                    onChange={(e) => setReviewFile(e.target.files?.[0] ?? null)}
                  />
                </label>
                <label className="text-sm">
                  Сотувчи ҳужжати (PDF/расм)
                  <input
                    required
                    type="file"
                    accept={DOC_TYPES.join(",")}
                    className={field}
                    onChange={(e) => setSellerFile(e.target.files?.[0] ?? null)}
                  />
                </label>
                <label className="text-sm lg:col-span-2">
                  Қайси кунгача амал қилади
                  <input
                    required
                    type="date"
                    min={tomorrowIsoDate()}
                    className={field}
                    value={validUntilDay}
                    onChange={(e) => setValidUntilDay(e.target.value)}
                  />
                </label>
                <label className="flex items-center gap-2 text-sm lg:col-span-2">
                  <input type="checkbox" checked={collects} onChange={(e) => setCollects(e.target.checked)} />
                  Тўловни ўз ҳисобимга қабул қиламан
                </label>
                <label className="flex items-center gap-2 text-sm lg:col-span-2">
                  <input type="checkbox" checked={carriesFreight} onChange={(e) => setCarriesFreight(e.target.checked)} />
                  Карго пулини ҳам бирга йиғаман
                </label>
                <label className="flex items-center gap-2 text-sm font-semibold lg:col-span-2">
                  <input type="checkbox" required checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} />
                  Шартларни олим ва юрист кўриб чиққанини тасдиқлайман
                </label>
              </fieldset>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" variant="primary" pending={busy} disabled={!reviewed || !reviewFile || !sellerFile}>
                  Қурилмада тасдиқлаш ва сақлаш
                </Button>
                <Button type="button" disabled={busy} onClick={() => setEditing(false)}>
                  Бекор қилиш
                </Button>
              </div>
            </form>
          )}
        </>
      )}
    </section>
  );
}
