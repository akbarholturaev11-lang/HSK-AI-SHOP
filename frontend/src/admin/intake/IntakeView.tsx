// Step 5.1. A02.3 verified owner intake view (reusing existing catalog search,
// durable intake jobs, partial evidence editor, and copyable Chinese keywords).
// Uses only approved theme tokens from tokens.css.
import type { IntakeDraft, IntakeSearchProduct } from "@hsk-ai-shop/shared";
import type { Lang } from "../access/copy";
import { Button } from "../../ui/Button";
import { INTAKE_COPY } from "./copy";

export interface IntakeViewProps {
  lang: Lang;
  searchQuery: string;
  searchResults: readonly IntakeSearchProduct[];
  drafts: readonly IntakeDraft[];
  selectedDraftId?: string | null;
  onSearchChange?: (q: string) => void;
  onSearchSubmit?: () => void;
  onSelectProduct?: (productId: string) => void;
  onSelectDraft?: (jobId: string) => void;
}

export function IntakeDraftCard({
  lang,
  draft,
  onSelect,
}: {
  lang: Lang;
  draft: IntakeDraft;
  onSelect?: (jobId: string) => void;
}) {
  const c = INTAKE_COPY[lang];
  const channelLabel =
    draft.channel === "laklak"
      ? c.channelLaklak
      : draft.channel === "china"
        ? c.channelChina
        : c.channelUnselected;

  return (
    <div className="space-y-3 rounded-lg border border-divider bg-card-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-1">
          <div className="text-sm font-semibold text-ink">
            {`${draft.job_id} · ${channelLabel}`}
          </div>
          <div className="text-xs text-muted">
            {`${draft.state === "SUCCEEDED" ? c.completedLabel : c.draftLabel} · rev ${draft.revision}`}
          </div>
        </div>
        {onSelect && (
          <Button variant="secondary" onClick={() => onSelect(draft.job_id)}>
            {c.resumeDraft}
          </Button>
        )}
      </div>

      {draft.mismatch_warning && (
        <p className="rounded-md border border-divider bg-paper px-3 py-2 text-xs text-cinnabar-dark">
          {draft.mismatch_warning === "pack_mismatch" ? c.packMismatchWarning : c.mismatchWarning}
        </p>
      )}

      {draft.blocker_code && (
        <p className="text-xs text-cinnabar-dark">
          {`${c.blockerPrefix} ${draft.blocker_code}`}
        </p>
      )}

      {draft.missing_fields.length > 0 && (
        <div className="space-y-1">
          <div className="text-xs font-medium text-ink">{c.missingFieldsHeading}</div>
          <div className="flex flex-wrap gap-1.5">
            {draft.missing_fields.map((field) => (
              <span
                key={field}
                className="rounded border border-divider bg-paper px-2 py-0.5 text-xs text-muted"
              >
                {field}
              </span>
            ))}
          </div>
        </div>
      )}

      {draft.chinese_keywords.length > 0 && (
        <div className="space-y-1">
          <div className="text-xs font-medium text-ink">{c.keywordsHeading}</div>
          <div className="flex flex-wrap gap-1.5">
            {draft.chinese_keywords.map((kw) => (
              <code
                key={kw}
                className="rounded border border-divider bg-paper px-2 py-0.5 text-xs text-ink"
              >
                {kw}
              </code>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function IntakeView({
  lang,
  searchQuery,
  searchResults,
  drafts,
  onSearchChange,
  onSearchSubmit,
  onSelectProduct,
  onSelectDraft,
}: IntakeViewProps) {
  const c = INTAKE_COPY[lang];

  return (
    <section className="space-y-6" data-testid="admin-intake">
      <div className="space-y-1">
        <h1 className="text-xl font-semibold text-ink">{c.title}</h1>
        <p className="text-sm text-muted">{c.subtitle}</p>
        <p className="text-xs text-muted">{c.noScrapeNote}</p>
      </div>

      <div className="space-y-3 rounded-lg border border-divider bg-card-surface p-4">
        <div className="text-sm font-medium text-ink">{c.searchLabel}</div>
        <div className="flex flex-wrap gap-2">
          <input
            aria-label={c.searchLabel}
            className="min-w-[220px] flex-1 rounded-md border border-divider bg-paper px-3 py-1.5 text-sm text-ink"
            placeholder={c.searchPlaceholder}
            value={searchQuery}
            onChange={(e) => onSearchChange?.(e.target.value)}
          />
          <Button variant="primary" onClick={() => onSearchSubmit?.()}>
            {c.searchAction}
          </Button>
        </div>

        {searchResults.length === 0 ? (
          <p className="text-xs text-muted">{c.noSearchResults}</p>
        ) : (
          <ul className="space-y-2">
            {searchResults.map((p) => (
              <li
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-divider bg-paper px-3 py-2"
              >
                <div className="space-y-0.5">
                  <div className="text-sm font-medium text-ink">
                    {lang === "tj" ? p.title_tj : p.title_ru}
                  </div>
                  <div className="text-xs text-muted">
                    {`${p.slug} · ${p.skus.length} SKU`}
                  </div>
                </div>
                {onSelectProduct && (
                  <Button variant="secondary" onClick={() => onSelectProduct(p.id)}>
                    {c.selectProduct}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-3">
        <h2 className="text-base font-semibold text-ink">{c.draftsHeading}</h2>
        {drafts.length === 0 ? (
          <p className="text-sm text-muted">{c.noDrafts}</p>
        ) : (
          <div className="space-y-3">
            {drafts.map((draft) => (
              <IntakeDraftCard
                key={draft.job_id}
                lang={lang}
                draft={draft}
                {...(onSelectDraft ? { onSelect: onSelectDraft } : {})}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
