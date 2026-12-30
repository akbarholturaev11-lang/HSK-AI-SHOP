// Step 16.5: Uzbek Cyrillic admin controls for bounded abandonment research
// switch (OFF by default) and S12.03c evidence-based customer need insights.
import { useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { Button } from "../../ui/Button";
import { OWNER_SESSION_INVALID_EVENT } from "../access/api";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";

const field = "mt-1 min-h-11 w-full min-w-0 rounded-lg border border-divider bg-paper px-3 text-base";

export const feedbackConfigReadSchema = z.object({
  config: z.object({
    enabled: z.boolean(),
    quietStartHourLocal: z.number().int(),
    quietEndHourLocal: z.number().int(),
    timezone: z.string(),
  }),
});

export const customerInsightsReadSchema = z.object({
  insights: z.array(
    z.object({
      id: z.string(),
      evidence_kind: z.enum(["observed_behavior", "voluntary_motivation", "hypothesis"]),
      topic: z.string(),
      summary: z.string(),
      sample_size: z.number().int(),
      is_small_sample: z.number().int(),
      contradictory_signals: z.number().int(),
      limitations_note: z.string().nullable(),
      proposed_action: z.string().nullable(),
      created_at: z.string(),
    }),
  ),
});

export type FeedbackConfigData = z.infer<typeof feedbackConfigReadSchema>["config"];
export type CustomerInsightItem = z.infer<typeof customerInsightsReadSchema>["insights"][number];

const EVIDENCE_KIND_LABELS = {
  observed_behavior: "Кузатилган хулқ",
  voluntary_motivation: "Ихтиёрий сабаб",
  hypothesis: "Фараз",
} as const;

export function CustomerInsightsView({
  config,
  insights,
  onChanged,
}: {
  readonly config: FeedbackConfigData;
  readonly insights: readonly CustomerInsightItem[];
  readonly onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [evidenceKind, setEvidenceKind] = useState<CustomerInsightItem["evidence_kind"]>("observed_behavior");
  const [topic, setTopic] = useState("");
  const [summary, setSummary] = useState("");
  const [sampleSize, setSampleSize] = useState("1");
  const [contradictory, setContradictory] = useState(false);
  const [limitationsNote, setLimitationsNote] = useState("");
  const [proposedAction, setProposedAction] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const lock = useRef(false);

  async function toggleResearch() {
    if (lock.current) return;
    lock.current = true;
    setBusy("toggle");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/v1/owner/feedback/config", {
        method: "PATCH",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ enabled: !config.enabled }),
      });
      if (res.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      if (!res.ok) {
        setError("Сўровнома созламасини ўзгартириб бўлмади.");
        return;
      }
      setNotice(!config.enabled ? "Тарк этиш сўровномаси ёқилди." : "Тарк этиш сўровномаси ўчирилди.");
      onChanged();
    } catch {
      setError("Тармоқ хатоси. Қайта урининг.");
    } finally {
      setBusy(null);
      lock.current = false;
    }
  }

  async function submitInsight(e: FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    const size = Number.parseInt(sampleSize, 10);
    if (!Number.isSafeInteger(size) || size < 0) {
      setError("Намуна сони 0 ёки ундан катта бутун сон бўлиши керак.");
      return;
    }
    lock.current = true;
    setBusy("insight");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/v1/owner/feedback/insights", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          evidence_kind: evidenceKind,
          topic: topic.trim(),
          summary: summary.trim(),
          sample_size: size,
          contradictory_signals: contradictory,
          limitations_note: limitationsNote.trim() || null,
          proposed_action: proposedAction.trim() || null,
        }),
      });
      if (res.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      if (!res.ok) {
        setError("Хулосани сақлаб бўлмади. Майдонларни текширинг.");
        return;
      }
      setNotice("Мижоз эҳтиёжи хулосаси сақланди.");
      setTopic("");
      setSummary("");
      setLimitationsNote("");
      setProposedAction("");
      setOpen(false);
      onChanged();
    } catch {
      setError("Тармоқ хатоси. Қайта урининг.");
    } finally {
      setBusy(null);
      lock.current = false;
    }
  }

  return (
    <section data-testid="customer-insights-panel" className="mt-4 rounded-2xl bg-paper-raised px-6 py-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[19px] font-bold leading-[27px]">Мижоз эҳтиёжлари ва тарк этиш таҳлили</h2>
        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={busy !== null} onClick={() => void toggleResearch()}>
            {config.enabled ? "Сўровномани ўчириш" : "Сўровномани ёқиш"}
          </Button>
          {!open && (
            <Button type="button" disabled={busy !== null} onClick={() => { setOpen(true); setError(null); setNotice(null); }}>
              Янги хулоса қўшиш
            </Button>
          )}
        </div>
      </div>

      <p className="mt-2 text-sm text-ink-secondary">
        Тарк этиш сўровномаси ҳолати: <strong>{config.enabled ? "Ёқилган" : "Ўчиқ"}</strong> · Сокин соатлар:{" "}
        {config.quietStartHourLocal}:00–{config.quietEndHourLocal}:00 ({config.timezone}). 48 соат ичида кўпи билан 3 та нейтрал хабар.
      </p>

      {notice && <p role="status" className="mt-2 text-sm font-medium text-jade-ink">{notice}</p>}
      {error && <p role="alert" className="mt-2 text-sm font-medium text-cinnabar-dark">{error}</p>}

      {open && (
        <form onSubmit={(e) => void submitInsight(e)} className="mt-3 space-y-3 rounded-xl border border-divider bg-paper p-4 text-sm">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block font-medium">
              Далил тури
              <select className={field} value={evidenceKind} onChange={(e) => setEvidenceKind(e.target.value as CustomerInsightItem["evidence_kind"])}>
                {(Object.keys(EVIDENCE_KIND_LABELS) as CustomerInsightItem["evidence_kind"][]).map((k) => (
                  <option key={k} value={k}>{EVIDENCE_KIND_LABELS[k]}</option>
                ))}
              </select>
            </label>
            <label className="block font-medium">
              Намуна сони
              <input type="number" min={0} required value={sampleSize} onChange={(e) => setSampleSize(e.target.value)} className={field} />
            </label>
            <label className="block font-medium sm:col-span-2">
              Мавзу
              <input type="text" required minLength={3} maxLength={120} value={topic} onChange={(e) => setTopic(e.target.value)} className={field} />
            </label>
            <label className="block font-medium sm:col-span-2">
              Қисқа хулоса
              <textarea required minLength={5} maxLength={1000} rows={2} value={summary} onChange={(e) => setSummary(e.target.value)} className={`${field} py-2`} />
            </label>
            <label className="block font-medium">
              Чеклов изоҳи (ихтиёрий)
              <input type="text" maxLength={500} value={limitationsNote} onChange={(e) => setLimitationsNote(e.target.value)} className={field} />
            </label>
            <label className="block font-medium">
              Таклиф этилган амал (ихтиёрий)
              <input type="text" maxLength={400} value={proposedAction} onChange={(e) => setProposedAction(e.target.value)} className={field} />
            </label>
          </div>
          <label className="flex min-h-11 items-center gap-2">
            <input type="checkbox" checked={contradictory} onChange={(e) => setContradictory(e.target.checked)} />
            Қарама-қарши сигналлар мавжуд
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" disabled={busy !== null}>Хулосани сақлаш</Button>
            <Button type="button" disabled={busy !== null} onClick={() => setOpen(false)}>Бекор қилиш</Button>
          </div>
        </form>
      )}

      {insights.length === 0 ? (
        <p className="mt-3 text-sm text-ink-secondary">Ҳали қайд этилган мижоз эҳтиёжи хулосаси йўқ.</p>
      ) : (
        <ul className="mt-3 divide-y divide-divider text-sm">
          {insights.map((ins) => (
            <li key={ins.id} className="space-y-1 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong>{ins.topic}</strong>
                <span className="rounded-full bg-card-surface px-2.5 py-0.5 text-xs font-semibold">
                  {EVIDENCE_KIND_LABELS[ins.evidence_kind]} · n={ins.sample_size}
                </span>
              </div>
              <p>{ins.summary}</p>
              <p className="text-xs text-ink-secondary">
                {ins.is_small_sample === 1 ? "Кичик намуна · " : ""}
                {ins.contradictory_signals === 1 ? "Қарама-қарши сигнал бор · " : ""}
                Автоматик ўзгариш қилинмайди.
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function CustomerInsightsPanel() {
  const cfg = useOwnerRead("/api/v1/owner/feedback/config", feedbackConfigReadSchema, 8_000);
  const list = useOwnerRead("/api/v1/owner/feedback/insights", customerInsightsReadSchema, 8_000);
  if (cfg.status === "ready" && list.status === "ready") {
    return (
      <CustomerInsightsView
        config={cfg.data.config}
        insights={list.data.insights}
        onChanged={() => {
          cfg.retry();
          list.retry();
        }}
      />
    );
  }
  if (cfg.status === "failed") {
    return (
      <section className="mt-4 rounded-2xl bg-paper-raised px-6 py-5">
        <OwnerReadMessage lang="tj" uzbek state={cfg} rows={1} />
      </section>
    );
  }
  return null;
}
