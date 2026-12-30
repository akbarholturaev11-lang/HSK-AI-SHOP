// Step 16.1 (Q01.1): Safe public QR landing screen for active, paused, and missing links.
// No scan ever grants entitlement or exposes secrets.
import { useCallback, useEffect, useState } from "react";
import { rememberAcquisitionSlug } from "../inquiry/acquisition-link";
import { getQrCopy } from "./i18n";
import type { PublicQrResolveResponse, QrLocale } from "./types";

export interface PublicQrLandingProps {
  readonly slug: string;
  readonly locale: QrLocale;
  readonly onNavigate?: (path: string) => void;
}

type ViewState =
  | { readonly kind: "loading" }
  | { readonly kind: "resolved"; readonly data: PublicQrResolveResponse }
  | { readonly kind: "error" };

export function PublicQrLanding({ slug, locale, onNavigate }: PublicQrLandingProps) {
  const t = getQrCopy(locale);
  const [state, setState] = useState<ViewState>({ kind: "loading" });

  const load = useCallback(async () => {
    setState({ kind: "loading" });
    try {
      const res = await fetch(`/api/v1/public/links/${encodeURIComponent(slug)}`, {
        method: "GET",
        headers: { Accept: "application/json" },
      });
      if (!res.ok && res.status !== 404) {
        setState({ kind: "error" });
        return;
      }
      const data = (await res.json()) as PublicQrResolveResponse;
      if (data.outcome === "active") rememberAcquisitionSlug(slug);
      setState({ kind: "resolved", data });
    } catch {
      setState({ kind: "error" });
    }
  }, [slug]);

  useEffect(() => {
    void load();
  }, [load]);

  const go = (path: string) => {
    if (onNavigate) {
      onNavigate(path);
    } else if (typeof window !== "undefined") {
      window.location.assign(path);
    }
  };

  return (
    <main className="mx-auto flex min-h-[60vh] max-w-lg flex-col justify-center px-4 py-8">
      <section className="rounded-2xl border border-divider bg-paper-raised p-6 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-wide text-jade-ink">{t.brand}</p>

        {state.kind === "loading" && (
          <p className="mt-4 text-sm text-ink-secondary" role="status">
            {t.loading}
          </p>
        )}

        {state.kind === "error" && (
          <div className="mt-4 space-y-4">
            <p className="text-sm text-ink-secondary">{t.errorBody}</p>
            <button
              type="button"
              onClick={() => void load()}
              className="min-h-11 rounded-xl bg-jade-ink px-5 py-2.5 text-sm font-semibold text-paper-raised hover:bg-jade-ink"
            >
              {t.retryCta}
            </button>
          </div>
        )}

        {state.kind === "resolved" && state.data.outcome === "active" && (
          <div className="mt-4 space-y-4">
            <span className="inline-block rounded-full bg-jade-soft px-3 py-1 text-xs font-semibold text-jade-ink">
              {t.activeBadge}
            </span>
            <h1 className="text-xl font-bold text-ink">{t.activeTitle}</h1>
            <p className="text-sm text-ink-secondary">{t.activeBody}</p>
            <button
              type="button"
              onClick={() => go(state.data.outcome === "active" ? state.data.destination : "/catalog")}
              className="min-h-11 w-full rounded-xl bg-jade-ink px-5 py-3 text-sm font-semibold text-paper-raised hover:bg-jade-ink"
            >
              {t.openDestinationCta}
            </button>
            <p className="rounded-lg bg-card-surface p-3 text-xs text-ink-secondary">{t.noEntitlementNote}</p>
          </div>
        )}

        {state.kind === "resolved" && state.data.outcome === "paused" && (
          <div className="mt-4 space-y-4">
            <span className="inline-block rounded-full bg-gold-soft px-3 py-1 text-xs font-semibold text-gold-ink">
              {t.pausedBadge}
            </span>
            <h1 className="text-xl font-bold text-ink">{t.pausedTitle}</h1>
            <p className="text-sm text-ink-secondary">{t.pausedBody}</p>
            <button
              type="button"
              onClick={() => go(state.data.outcome === "paused" ? state.data.safeDestination : "/catalog")}
              className="min-h-11 w-full rounded-xl bg-ink px-5 py-3 text-sm font-semibold text-paper-raised hover:bg-ink"
            >
              {t.openCatalogCta}
            </button>
          </div>
        )}

        {state.kind === "resolved" && state.data.outcome === "not_found" && (
          <div className="mt-4 space-y-4">
            <h1 className="text-xl font-bold text-ink">{t.notFoundTitle}</h1>
            <p className="text-sm text-ink-secondary">{t.notFoundBody}</p>
            <button
              type="button"
              onClick={() => go("/catalog")}
              className="min-h-11 w-full rounded-xl bg-ink px-5 py-3 text-sm font-semibold text-paper-raised hover:bg-ink"
            >
              {t.openCatalogCta}
            </button>
          </div>
        )}

        <p className="mt-6 border-t border-divider pt-4 text-xs text-ink-secondary">{t.supportLine}</p>
      </section>
    </main>
  );
}
