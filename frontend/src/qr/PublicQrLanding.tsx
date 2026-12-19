// Step 16.1 (Q01.1): Safe public QR landing screen for active, paused, and missing links.
// No scan ever grants entitlement or exposes secrets.
import { useCallback, useEffect, useState } from "react";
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
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">{t.brand}</p>

        {state.kind === "loading" && (
          <p className="mt-4 text-sm text-slate-600" role="status">
            {t.loading}
          </p>
        )}

        {state.kind === "error" && (
          <div className="mt-4 space-y-4">
            <p className="text-sm text-slate-700">{t.errorBody}</p>
            <button
              type="button"
              onClick={() => void load()}
              className="min-h-11 rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-700"
            >
              {t.retryCta}
            </button>
          </div>
        )}

        {state.kind === "resolved" && state.data.outcome === "active" && (
          <div className="mt-4 space-y-4">
            <span className="inline-block rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800">
              {t.activeBadge}
            </span>
            <h1 className="text-xl font-bold text-slate-900">{t.activeTitle}</h1>
            <p className="text-sm text-slate-600">{t.activeBody}</p>
            <button
              type="button"
              onClick={() => go(state.data.outcome === "active" ? state.data.destination : "/catalog")}
              className="min-h-11 w-full rounded-xl bg-teal-600 px-5 py-3 text-sm font-semibold text-white hover:bg-teal-700"
            >
              {t.openDestinationCta}
            </button>
            <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">{t.noEntitlementNote}</p>
          </div>
        )}

        {state.kind === "resolved" && state.data.outcome === "paused" && (
          <div className="mt-4 space-y-4">
            <span className="inline-block rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">
              {t.pausedBadge}
            </span>
            <h1 className="text-xl font-bold text-slate-900">{t.pausedTitle}</h1>
            <p className="text-sm text-slate-600">{t.pausedBody}</p>
            <button
              type="button"
              onClick={() => go(state.data.outcome === "paused" ? state.data.safeDestination : "/catalog")}
              className="min-h-11 w-full rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white hover:bg-slate-800"
            >
              {t.openCatalogCta}
            </button>
          </div>
        )}

        {state.kind === "resolved" && state.data.outcome === "not_found" && (
          <div className="mt-4 space-y-4">
            <h1 className="text-xl font-bold text-slate-900">{t.notFoundTitle}</h1>
            <p className="text-sm text-slate-600">{t.notFoundBody}</p>
            <button
              type="button"
              onClick={() => go("/catalog")}
              className="min-h-11 w-full rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white hover:bg-slate-800"
            >
              {t.openCatalogCta}
            </button>
          </div>
        )}

        <p className="mt-6 border-t border-slate-100 pt-4 text-xs text-slate-500">{t.supportLine}</p>
      </section>
    </main>
  );
}
