// Step 13.3. Manual LakLak marketplace evidence panel (PLAN S07.04a).
import { useState, type FormEvent } from "react";
import { Button } from "../../ui/Button";
import { BlockMessage } from "../../ui/Card";
import { MARKETPLACE_COPY, type MarketplaceLang } from "./copy";

export interface LakLakSummaryView {
  saleCount: number;
  totalGrossSalesMinor: number;
  totalSettlementsMinor: number;
  receivableOutstandingMinor: number | null;
  hasUnknownFee: boolean;
  latestStockQty: number | null;
  currency: string;
}

export interface LakLakFactDraft {
  factKind: "intake" | "listing" | "stock" | "sale" | "return" | "fee" | "settlement";
  externalKey: string;
  evidenceRef: string;
}

export interface LakLakEvidencePanelProps {
  lang: MarketplaceLang;
  summary: LakLakSummaryView;
  onIngestFact: (draft: LakLakFactDraft) => Promise<void>;
}

export function validateMarketplaceDraft(
  draft: LakLakFactDraft,
  lang: MarketplaceLang,
): string | null {
  if (draft.externalKey.trim().length < 2 || draft.evidenceRef.trim().length < 3) {
    return MARKETPLACE_COPY[lang].errRequired;
  }
  return null;
}

export function LakLakEvidencePanel({
  lang,
  summary,
  onIngestFact,
}: LakLakEvidencePanelProps) {
  const c = MARKETPLACE_COPY[lang];
  const [factKind, setFactKind] = useState<LakLakFactDraft["factKind"]>("sale");
  const [externalKey, setExternalKey] = useState("");
  const [evidenceRef, setEvidenceRef] = useState("");
  const [err, setErr] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const draft: LakLakFactDraft = { factKind, externalKey, evidenceRef };
    const validationErr = validateMarketplaceDraft(draft, lang);
    if (validationErr) {
      setErr(validationErr);
      return;
    }
    setErr(null);
    await onIngestFact(draft);
  }

  return (
    <section className="space-y-4">
      <header>
        <h2 className="text-lg font-semibold text-ink">{c.title}</h2>
        <p className="text-sm text-muted">{c.subtitle}</p>
        <p className="mt-1 text-xs text-muted">{c.readOnlyNotice}</p>
      </header>

      <div className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-surface p-4 text-sm text-ink">
        <div>
          <span className="text-xs text-muted">{c.salesLabel}:</span>{" "}
          <strong>{summary.saleCount}</strong>
        </div>
        <div>
          <span className="text-xs text-muted">{c.grossLabel}:</span>{" "}
          <strong>
            {(summary.totalGrossSalesMinor / 100).toFixed(2)} {summary.currency}
          </strong>
        </div>
        <div>
          <span className="text-xs text-muted">{c.settlementsLabel}:</span>{" "}
          <strong>
            {(summary.totalSettlementsMinor / 100).toFixed(2)} {summary.currency}
          </strong>
        </div>
        <div>
          <span className="text-xs text-muted">{c.receivableLabel}:</span>{" "}
          <strong>
            {summary.receivableOutstandingMinor === null
              ? c.unknownLabel
              : `${(summary.receivableOutstandingMinor / 100).toFixed(2)} ${summary.currency}`}
          </strong>
        </div>
        <div>
          <span className="text-xs text-muted">{c.stockLabel}:</span>{" "}
          <strong>{summary.latestStockQty === null ? c.unknownLabel : summary.latestStockQty}</strong>
        </div>
        <div>
          <span className="text-xs text-muted">
            {summary.hasUnknownFee ? c.profitPendingUnknownFee : c.profitReconciled}
          </span>
        </div>
      </div>

      {summary.hasUnknownFee ? <BlockMessage text={c.unknownFeeWarning} /> : null}

      <form onSubmit={handleSubmit} className="space-y-2 rounded-lg border border-border bg-surface p-4">
        <select
          value={factKind}
          onChange={(e) => setFactKind(e.target.value as LakLakFactDraft["factKind"])}
          className="w-full rounded border border-border bg-bg px-3 py-2 text-sm text-ink"
        >
          <option value="intake">intake</option>
          <option value="listing">listing</option>
          <option value="stock">stock</option>
          <option value="sale">sale</option>
          <option value="return">return</option>
          <option value="fee">fee</option>
          <option value="settlement">settlement</option>
        </select>
        <input
          type="text"
          value={externalKey}
          onChange={(e) => setExternalKey(e.target.value)}
          placeholder={c.externalKeyPlaceholder}
          className="w-full rounded border border-border bg-bg px-3 py-2 text-sm text-ink"
        />
        <input
          type="text"
          value={evidenceRef}
          onChange={(e) => setEvidenceRef(e.target.value)}
          placeholder={c.evidencePlaceholder}
          className="w-full rounded border border-border bg-bg px-3 py-2 text-sm text-ink"
        />
        {err ? <p className="text-xs text-danger">{err}</p> : null}
        <Button type="submit">{c.btnRecordFact}</Button>
      </form>
    </section>
  );
}
