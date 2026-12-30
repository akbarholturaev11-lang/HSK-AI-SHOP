// Step 16.8: Uzbek Cyrillic admin panel for evidence-led marketing experiments
// (PLAN L279-296; S17.03d, S17.03i). Strictly excludes auto-spend.
import { useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { Button } from "../../ui/Button";
import { OWNER_SESSION_INVALID_EVENT } from "../access/api";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";

const field = "mt-1 min-h-11 w-full min-w-0 rounded-lg border border-divider bg-paper px-3 text-base";

export const experimentsReadSchema = z.object({
  experiments: z.array(
    z.object({
      id: z.string(),
      experiment_kind: z.string(),
      material_id: z.string(),
      baseline_revision: z.number().int(),
      variant_revision: z.number().int(),
      hypothesis: z.string(),
      baseline_start: z.string(),
      baseline_end: z.string(),
      variant_start: z.string(),
      variant_end: z.string(),
      bounded_cost_tjs_minor: z.number().int(),
      outcome_status: z.enum(["retain", "revise", "revert", "unknown_insufficient_evidence"]),
      limitations_note: z.string(),
      next_adjustment: z.string(),
      evaluated_at: z.string(),
    }),
  ),
});

export type ExperimentItem = z.infer<typeof experimentsReadSchema>["experiments"][number];

const OUTCOME_LABELS = {
  retain: "Сақлаб қолиш",
  revise: "Яхшилаш керак",
  revert: "Ортга қайтариш",
  unknown_insufficient_evidence: "Далил етарли эмас",
} as const;

const KIND_LABELS: Record<string, string> = {
  approved_copy_revision: "Тасдиқланган матн версияси",
  relevant_kit_offer: "Мос тўплам таклифи",
  approved_pro_bonus: "Тасдиқланган Pro бонус",
  learning_first_recommendation: "Таълим биринчи тавсия",
  repeat_referral_check: "Қайта тавсия текшируви",
};

export function MarketingExperimentsView({
  experiments,
  onEvaluated,
}: {
  readonly experiments: readonly ExperimentItem[];
  readonly onEvaluated: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState("approved_copy_revision");
  const [materialId, setMaterialId] = useState("");
  const [baseRev, setBaseRev] = useState("1");
  const [varRev, setVarRev] = useState("2");
  const [hypothesis, setHypothesis] = useState("");
  const [baseStart, setBaseStart] = useState("");
  const [baseEnd, setBaseEnd] = useState("");
  const [varStart, setVarStart] = useState("");
  const [varEnd, setVarEnd] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const lock = useRef(false);

  async function evaluate(e: FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    const bRev = Number.parseInt(baseRev, 10);
    const vRev = Number.parseInt(varRev, 10);
    if (!Number.isSafeInteger(bRev) || bRev < 1 || !Number.isSafeInteger(vRev) || vRev <= bRev) {
      setError("Янги версия рақами асосий версиядан катта бўлиши керак.");
      return;
    }
    lock.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/v1/owner/reports/experiments/evaluate", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          experimentKind: kind,
          materialId: materialId.trim(),
          baselineRevision: bRev,
          variantRevision: vRev,
          hypothesis: hypothesis.trim(),
          baselineStart: `${baseStart}T00:00:00.000Z`,
          baselineEnd: `${baseEnd}T23:59:59.000Z`,
          variantStart: `${varStart}T00:00:00.000Z`,
          variantEnd: `${varEnd}T23:59:59.000Z`,
        }),
      });
      if (res.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      if (!res.ok) {
        setError("Тажрибани баҳолаб бўлмади (тасдиқланган материал ва саналарни текширинг).");
        return;
      }
      setNotice("Тажриба натижаси қайд этилди.");
      setHypothesis("");
      setOpen(false);
      onEvaluated();
    } catch {
      setError("Тармоқ хатоси. Қайта урининг.");
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }

  return (
    <section data-testid="marketing-experiments-panel" className="mt-4 rounded-2xl bg-paper-raised p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">Тажрибалар ва далилга асосланган яхшилаш</h2>
        {!open && (
          <Button type="button" onClick={() => { setOpen(true); setError(null); setNotice(null); }}>
            Тажрибани баҳолаш
          </Button>
        )}
      </div>
      <p className="mt-1 text-xs text-ink-secondary">
        Автоматик реклама харажати йўқ. Фақат тасдиқланган версиялар ва ҳақиқий фактлар солиштирилади.
      </p>
      {notice && <p role="status" className="mt-2 text-sm font-medium text-jade-ink">{notice}</p>}
      {error && <p role="alert" className="mt-2 text-sm font-medium text-cinnabar-dark">{error}</p>}

      {open && (
        <form onSubmit={(e) => void evaluate(e)} className="mt-3 space-y-3 rounded-xl border border-divider bg-paper p-4 text-sm">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block font-medium">
              Тажриба тури
              <select className={field} value={kind} onChange={(e) => setKind(e.target.value)}>
                {Object.entries(KIND_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>{label}</option>
                ))}
              </select>
            </label>
            <label className="block font-medium">
              Материал ID
              <input type="text" required minLength={6} maxLength={64} value={materialId} onChange={(e) => setMaterialId(e.target.value)} placeholder="mat_..." className={field} />
            </label>
            <label className="block font-medium">
              Асосий версия
              <input type="number" min={1} required value={baseRev} onChange={(e) => setBaseRev(e.target.value)} className={field} />
            </label>
            <label className="block font-medium">
              Янги версия
              <input type="number" min={2} required value={varRev} onChange={(e) => setVarRev(e.target.value)} className={field} />
            </label>
            <label className="block font-medium">
              Асосий давр боши
              <input type="date" required value={baseStart} onChange={(e) => setBaseStart(e.target.value)} className={field} />
            </label>
            <label className="block font-medium">
              Асосий давр охири
              <input type="date" required value={baseEnd} onChange={(e) => setBaseEnd(e.target.value)} className={field} />
            </label>
            <label className="block font-medium">
              Янги давр боши
              <input type="date" required value={varStart} onChange={(e) => setVarStart(e.target.value)} className={field} />
            </label>
            <label className="block font-medium">
              Янги давр охири
              <input type="date" required value={varEnd} onChange={(e) => setVarEnd(e.target.value)} className={field} />
            </label>
            <label className="block font-medium sm:col-span-2">
              Гипотеза (камида 10 белги)
              <input type="text" required minLength={10} maxLength={500} value={hypothesis} onChange={(e) => setHypothesis(e.target.value)} className={field} />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? "Баҳоланмоқда..." : "Натижани ҳисоблаш"}
            </Button>
            <Button type="button" disabled={busy} onClick={() => setOpen(false)}>
              Бекор қилиш
            </Button>
          </div>
        </form>
      )}

      {experiments.length === 0 ? (
        <p className="mt-3 text-sm text-ink-secondary">Ҳали баҳоланган тажриба йўқ.</p>
      ) : (
        <ul className="mt-3 divide-y divide-divider text-sm">
          {experiments.map((exp) => (
            <li key={exp.id} className="space-y-1 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong>{KIND_LABELS[exp.experiment_kind] ?? exp.experiment_kind}</strong>
                <span className="rounded-full bg-card-surface px-2.5 py-0.5 text-xs font-semibold">
                  {OUTCOME_LABELS[exp.outcome_status]}
                </span>
              </div>
              <p>{exp.hypothesis}</p>
              <p className="text-xs text-ink-secondary">
                v{exp.baseline_revision} → v{exp.variant_revision} · {exp.material_id} · Чеклов: {exp.limitations_note}
              </p>
              <p className="text-xs font-medium">Кейинги қадам: {exp.next_adjustment}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function MarketingExperimentsPanel() {
  const state = useOwnerRead("/api/v1/owner/reports/experiments", experimentsReadSchema, 8_000);
  if (state.status === "ready") {
    return <MarketingExperimentsView experiments={state.data.experiments} onEvaluated={state.retry} />;
  }
  if (state.status === "failed") {
    return (
      <section className="mt-4 rounded-2xl bg-paper-raised p-5">
        <OwnerReadMessage lang="tj" uzbek state={state} rows={1} />
      </section>
    );
  }
  return null;
}
