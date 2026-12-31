// Step 6.1: Shared interaction states and canonical UI controls
// (S03.03b, S04.02c, responsive-and-states.md §5).
import type { ReactNode } from "react";
import { getMessages, type Lang } from "../locales";
import { Button, IconButton } from "./Button";

export type BlockState =
  | "loading"
  | "refreshing"
  | "ready"
  | "error"
  | "empty"
  | "filter_empty"
  | "no_match"
  | "no_permission"
  | "unknown_result";

export function ProductCardSkeleton() {
  return (
    <div className="flex flex-col gap-2" aria-hidden="true">
      <div className="aspect-square w-full rounded-md bg-card-surface animate-pulse motion-reduce:animate-none" />
      <div className="h-5 w-20 rounded-sm bg-card-surface animate-pulse motion-reduce:animate-none" />
      <div className="h-4 w-full rounded-sm bg-card-surface animate-pulse motion-reduce:animate-none" />
      <div className="h-3.5 w-28 rounded-sm bg-card-surface animate-pulse motion-reduce:animate-none" />
    </div>
  );
}

export function ProductGridSkeleton({ count = 4, lang }: { count?: number; lang: Lang }) {
  const t = getMessages(lang);
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={t.states.loading}
      data-testid="product-grid-skeleton"
      className="shop-desktop-card-skeleton grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
    >
      {Array.from({ length: count }, (_, idx) => (
        <ProductCardSkeleton key={idx} />
      ))}
    </div>
  );
}

export function ListRowSkeleton({ rows = 3, lang }: { rows?: number; lang: Lang }) {
  const t = getMessages(lang);
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={t.states.loading}
      data-testid="list-row-skeleton"
      className="flex flex-col gap-3"
    >
      {Array.from({ length: rows }, (_, idx) => (
        <div
          key={idx}
          aria-hidden="true"
          className="h-14 w-full rounded-md bg-card-surface animate-pulse motion-reduce:animate-none"
        />
      ))}
    </div>
  );
}

export function DetailBlockSkeleton({ lang }: { lang: Lang }) {
  const t = getMessages(lang);
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={t.states.loading}
      data-testid="detail-block-skeleton"
      className="flex flex-col gap-4"
    >
      <div aria-hidden="true" className="aspect-square max-w-[480px] rounded-md bg-card-surface animate-pulse motion-reduce:animate-none" />
      <div aria-hidden="true" className="h-6 w-48 rounded-sm bg-card-surface animate-pulse motion-reduce:animate-none" />
      <div aria-hidden="true" className="h-4 w-full rounded-sm bg-card-surface animate-pulse motion-reduce:animate-none" />
    </div>
  );
}

export interface AsyncBlockProps {
  blockId: string;
  state: BlockState;
  lang: Lang;
  title?: string;
  skeleton?: ReactNode;
  errorText?: string;
  emptyText?: string;
  retryPending?: boolean;
  operationKey?: string;
  onRetry?: (operationKey?: string) => void;
  onResetFilters?: () => void;
  onCustomOrder?: () => void;
  centeredNoMatch?: boolean;
  onCheckStatus?: () => void;
  children?: ReactNode;
}

// Independent per-block loading, refresh, error, empty, filter-empty, verified
// no-match, permission, and unknown-result container (S04.02c).
export function AsyncBlock({
  blockId,
  state,
  lang,
  title,
  skeleton,
  errorText,
  emptyText,
  retryPending = false,
  operationKey,
  onRetry,
  onResetFilters,
  onCustomOrder,
  centeredNoMatch = false,
  onCheckStatus,
  children,
}: AsyncBlockProps) {
  const t = getMessages(lang);

  return (
    <section
      data-testid={`block-${blockId}`}
      data-block-state={state}
      aria-busy={state === "loading" || state === "refreshing" || undefined}
      className="relative flex flex-col gap-3"
    >
      {/* Without a title the mark lies over the block: a line of its own would move it. */}
      {(title || state === "refreshing") && (
        <div className={title ? "flex items-center justify-between gap-2" : "pointer-events-none absolute inset-x-0 top-2 z-10 flex justify-center *:rounded-full *:bg-paper-raised *:px-3 *:py-1.5"}>
          {title && <h2 className="text-base font-semibold text-ink">{title}</h2>}
          {state === "refreshing" && (
            <span
              role="status"
              data-testid={`block-refreshing-${blockId}`}
              className="inline-flex items-center gap-1.5 text-xs text-ink-secondary"
            >
              <span
                aria-hidden="true"
                className="size-3 rounded-full border-2 border-ink-secondary border-t-transparent animate-spin motion-reduce:animate-none"
              />
              {t.states.refreshing}
            </span>
          )}
        </div>
      )}

      {state === "loading" && (skeleton ?? <ProductGridSkeleton lang={lang} />)}

      {(state === "ready" || state === "refreshing") && children}

      {state === "error" && (
        <div
          role="alert"
          data-testid={`block-error-${blockId}`}
          className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-cinnabar-soft px-4 py-3 text-sm text-ink"
        >
          <span>{errorText ?? t.states.blockError}</span>
          {onRetry && (
            <Button
              variant="secondary"
              pending={retryPending}
              data-testid={`block-retry-${blockId}`}
              onClick={() => onRetry(operationKey)}
            >
              {t.states.retry}
            </Button>
          )}
        </div>
      )}

      {state === "empty" && (
        <div
          data-testid={`block-empty-${blockId}`}
          className="rounded-md bg-card-surface px-4 py-6 text-center text-sm text-ink-secondary"
        >
          {emptyText ?? t.states.emptyList}
        </div>
      )}

      {state === "filter_empty" && (
        <div
          data-testid={`block-filter-empty-${blockId}`}
          className="flex flex-col items-center gap-3 rounded-md bg-card-surface px-4 py-6 text-center text-sm text-ink"
        >
          <p>{t.states.emptyAfterFilter}</p>
          {onResetFilters && (
            <Button variant="secondary" data-testid={`block-reset-${blockId}`} onClick={onResetFilters}>
              {t.states.resetFilter}
            </Button>
          )}
        </div>
      )}

      {state === "no_match" && (
        <div
          data-testid={`block-no-match-${blockId}`}
          className={centeredNoMatch
            ? "flex flex-col items-center gap-2 py-8 text-center text-ink"
            : "flex flex-col items-start gap-2 rounded-md bg-card-surface p-5 text-ink"}
        >
          <h3 className="text-base font-semibold">{t.states.noMatchTitle}</h3>
          <p className="text-sm">{t.states.noMatchBody}</p>
          <p className="text-xs text-ink-secondary">{t.states.noMatchSub}</p>
          {onCustomOrder && (
            <Button
              variant="primary"
              data-testid={`block-custom-cta-${blockId}`}
              className={centeredNoMatch ? "mt-4 w-full" : "mt-2"}
              onClick={onCustomOrder}
            >
              {t.states.noMatchCta}
            </Button>
          )}
        </div>
      )}

      {state === "no_permission" && (
        <div
          role="alert"
          data-testid={`block-no-permission-${blockId}`}
          className="rounded-md bg-card-surface px-4 py-4 text-sm text-ink"
        >
          {t.states.noPermission}
        </div>
      )}

      {state === "unknown_result" && (
        <div
          role="status"
          data-testid={`block-unknown-result-${blockId}`}
          className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-gold-soft px-4 py-4 text-sm text-ink"
        >
          <span>{t.states.unknownResult}</span>
          {onCheckStatus && (
            <Button variant="secondary" pending={retryPending} onClick={onCheckStatus}>
              {t.states.checkStatus}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

export function OfflineBanner({ lang }: { lang: Lang }) {
  const t = getMessages(lang);
  return (
    <div
      role="status"
      data-testid="offline-banner"
      className="border-b border-divider bg-gold-soft px-4 py-2.5 text-sm text-ink"
    >
      <p className="font-semibold">{t.states.offlineTitle}</p>
      <p className="text-xs text-ink-secondary">{t.states.offlineBody}</p>
    </div>
  );
}

export interface ToastProps {
  message: string;
  tone?: "neutral" | "success" | "error";
  lang: Lang;
  onDismiss?: () => void;
}

const TOAST_TONES: Record<NonNullable<ToastProps["tone"]>, string> = {
  neutral: "bg-ink text-paper-raised",
  success: "bg-jade-soft text-jade-ink border border-divider",
  error: "bg-cinnabar-soft text-cinnabar-dark border border-divider",
};

export function Toast({ message, tone = "neutral", lang, onDismiss }: ToastProps) {
  const t = getMessages(lang);
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="toast"
      className={`flex items-center justify-between gap-3 rounded-md px-4 py-3 text-sm font-medium transition-opacity motion-reduce:transition-none ${TOAST_TONES[tone]}`}
    >
      <span className="break-words">{message}</span>
      {onDismiss && (
        <button
          type="button"
          aria-label={t.states.dismiss}
          onClick={onDismiss}
          className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md text-current"
        >
          ×
        </button>
      )}
    </div>
  );
}

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  pending?: boolean;
  lang: Lang;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  pending = false,
  lang,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  if (!open) return null;
  const t = getMessages(lang);

  return (
    <div
      data-testid="confirm-dialog-backdrop"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !pending) onCancel();
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-4 sm:items-center"
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby="confirm-dialog-desc"
        data-testid="confirm-dialog"
        className="w-full max-w-[480px] rounded-lg bg-paper-raised p-5 text-ink"
      >
        <h2 id="confirm-dialog-title" className="text-base font-semibold">
          {title}
        </h2>
        <p id="confirm-dialog-desc" className="mt-2 text-sm text-ink-secondary">
          {description}
        </p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button variant="secondary" disabled={pending} onClick={onCancel}>
            {cancelLabel ?? t.states.cancel}
          </Button>
          <Button variant="primary" pending={pending} onClick={onConfirm}>
            {confirmLabel ?? t.states.confirm}
          </Button>
        </div>
      </div>
    </div>
  );
}

export interface SearchFieldProps {
  value: string;
  lang: Lang;
  onChange: (next: string) => void;
  onClear?: () => void;
  onCommit?: (value: string) => void;
  placeholder?: string;
  id?: string;
}

export function SearchField({ value, lang, onChange, onClear, onCommit, placeholder, id = "shop-search" }: SearchFieldProps) {
  const t = getMessages(lang);
  return (
    <div className="relative flex items-center">
      <svg aria-hidden="true" viewBox="0 0 24 24" className="pointer-events-none absolute left-3 size-6 text-ink-secondary" fill="none" stroke="currentColor" strokeWidth={1.8}><circle cx="10.5" cy="10.5" r="6.25" /><path strokeLinecap="round" d="m15.3 15.3 4 4" /></svg>
      <input
        id={id}
        type="search"
        value={value}
        placeholder={placeholder ?? t.search.placeholder}
        aria-label={placeholder ?? t.search.placeholder}
        maxLength={160}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) onCommit?.(value); }}
        className="min-h-12 w-full rounded-md bg-card-surface py-2 pl-[46px] pr-12 text-base text-ink placeholder:text-ink-secondary [&::-webkit-search-cancel-button]:appearance-none"
      />
      {value !== "" && (
        <IconButton
          label={t.search.clear}
          data-testid="search-clear"
          onClick={() => {
            onChange("");
            onClear?.();
          }}
          className="absolute right-0.5 text-ink-secondary"
        >
          ×
        </IconButton>
      )}
    </div>
  );
}

export interface FilterChipProps {
  label: string;
  selected: boolean;
  onClick: () => void;
}

export function FilterChip({ label, selected, onClick }: FilterChipProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`inline-flex min-h-11 items-center justify-center rounded-md border px-3.5 py-2 text-sm font-medium leading-tight whitespace-normal active:opacity-90 ${
        selected
          ? "border-cinnabar-dark bg-cinnabar-soft text-cinnabar-dark"
          : "border-divider bg-paper-raised text-ink"
      }`}
    >
      {label}
    </button>
  );
}

export interface QuantityControlProps {
  value: number;
  min?: number;
  max?: number;
  lang: Lang;
  onChange: (next: number) => void;
}

export function QuantityControl({ value, min = 1, max = 99, lang, onChange }: QuantityControlProps) {
  const t = getMessages(lang);
  return (
    <div role="group" aria-label={t.states.quantityLabel} className="inline-flex items-center gap-1 rounded-md border border-divider bg-paper-raised p-0.5">
      <IconButton
        label={t.states.quantityDecrease}
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
      >
        −
      </IconButton>
      <span className="min-w-8 text-center text-sm font-semibold text-ink tabular-nums">{value}</span>
      <IconButton
        label={t.states.quantityIncrease}
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
      >
        +
      </IconButton>
    </div>
  );
}

export function FieldError({ id, message }: { id: string; message: string | null | undefined }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="mt-1 text-xs font-medium text-cinnabar-dark">
      {message}
    </p>
  );
}
