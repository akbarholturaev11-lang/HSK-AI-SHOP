// Step 16.2 (A07.3): Owner marketing materials & authorized organic channels panel.
import { useCallback, useEffect, useState } from "react";
import { getMarketingCopy } from "./i18n";
import type { MarketingLocale, MarketingMaterialItem, SocialDestinationItem } from "./types";

export interface MarketingMaterialsPanelProps {
  readonly locale: MarketingLocale;
}

export function MarketingMaterialsPanel({ locale }: MarketingMaterialsPanelProps) {
  const t = getMarketingCopy(locale);
  const [destinations, setDestinations] = useState<SocialDestinationItem[]>([]);
  const [materials, setMaterials] = useState<MarketingMaterialItem[]>([]);

  const load = useCallback(async () => {
    const [dRes, mRes] = await Promise.all([
      fetch("/api/v1/owner/marketing/destinations", { credentials: "include" }),
      fetch("/api/v1/owner/marketing/materials", { credentials: "include" }),
    ]);
    if (dRes.ok) {
      const data = (await dRes.json()) as { destinations: SocialDestinationItem[] };
      setDestinations(data.destinations);
    }
    if (mRes.ok) {
      const data = (await mRes.json()) as { materials: MarketingMaterialItem[] };
      setMaterials(data.materials);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const stateBadge = (item: MarketingMaterialItem) => {
    if (item.state === "READY") return { label: t.readyState, cls: "bg-teal-50 text-teal-800" };
    if (item.state === "BLOCKED") return { label: t.blockedState, cls: "bg-amber-100 text-amber-900" };
    if (item.state === "PUBLISHED") return { label: t.publishedState, cls: "bg-slate-900 text-white" };
    return { label: t.draftState, cls: "bg-slate-100 text-slate-700" };
  };

  return (
    <section className="mx-auto max-w-5xl space-y-6 p-4">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold text-slate-900">{t.title}</h1>
        <p className="text-sm text-slate-600">{t.subtitle}</p>
      </header>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
        <h2 className="text-base font-semibold text-slate-900">{t.channelsTitle}</h2>
        <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">{t.channelSeparationNote}</p>
        {destinations.length === 0 ? (
          <p className="text-sm text-slate-500">{t.emptyChannels}</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {destinations.map((d) => (
              <li key={d.id} className="flex items-center justify-between rounded-xl border border-slate-200 p-3">
                <div>
                  <p className="text-sm font-semibold text-slate-900">{d.handle}</p>
                  <p className="text-xs text-slate-500">
                    {d.platform} · {d.provider}
                  </p>
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    d.enabled && d.capabilityState === "VERIFIED"
                      ? "bg-teal-50 text-teal-800"
                      : "bg-amber-100 text-amber-900"
                  }`}
                >
                  {d.enabled && d.capabilityState === "VERIFIED" ? t.verifiedBadge : t.unverifiedBadge}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900">{t.materialsTitle}</h2>
        {materials.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
            {t.emptyMaterials}
          </p>
        ) : (
          materials.map((m) => {
            const badge = stateBadge(m);
            const blockerMsg = m.blockerCode ? (t.blockerLabels[m.blockerCode] ?? m.blockerCode) : null;
            return (
              <article key={m.id} className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs uppercase text-slate-700">
                      {m.locale} · v{m.version}
                    </span>
                    <h3 className="text-sm font-bold text-slate-900">{m.headline}</h3>
                  </div>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${badge.cls}`}>
                    {badge.label}
                  </span>
                </div>
                <p className="text-sm text-slate-700">{m.bodyCopy}</p>
                {m.isVoluntaryShare && (
                  <p className="text-xs font-medium text-teal-700">{t.voluntaryShareTag}</p>
                )}
                {blockerMsg && (
                  <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
                    {blockerMsg}
                  </p>
                )}
              </article>
            );
          })
        )}
      </div>
    </section>
  );
}
