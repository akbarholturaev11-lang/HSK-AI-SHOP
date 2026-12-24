// A06.5 / S08.05a: the owner saves the next version of the budget, reserve and
// margin limits. Each save is approved with the owner's passkey.
import { useState, type FormEvent } from "react";
import { Button } from "../../../ui/Button";
import { ApiError, OWNER_SESSION_INVALID_EVENT, type AccessClient } from "../../access/api";
import { validateFinanceSettingsForm } from "./A065FinanceSettings";

export interface SavedLimits {
  version: number;
  budget_tjs_minor: number | null;
  protected_reserve_tjs_minor: number | null;
  min_margin_bps: number;
  target_margin_bps: number;
}

const field = "mt-1 min-h-11 w-full rounded-lg border border-ink-secondary bg-paper px-3 text-base";
const money = (minor: number | null | undefined) => (minor == null ? "" : String(minor / 100));

export function FinanceSettingsForm({ saved, client, onSaved }: {
  saved: SavedLimits | null; client: Pick<AccessClient, "saveFinanceSettings">;
  onSaved: (result: "saved" | "changed") => void;
}) {
  // S01.04 starting margins are only a suggestion until the owner saves them.
  const [form, setForm] = useState({
    budget: money(saved?.budget_tjs_minor), reserve: money(saved?.protected_reserve_tjs_minor),
    min: String((saved?.min_margin_bps ?? 2000) / 100), target: String((saved?.target_margin_bps ?? 3000) / 100),
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const change = (name: keyof typeof form) => (e: { target: { value: string } }) => {
    setError(null);
    setForm({ ...form, [name]: e.target.value.replace(",", ".") });
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const checked = validateFinanceSettingsForm({
      expectedVersion: saved?.version ?? 0, budgetInput: form.budget, reserveInput: form.reserve,
      minMarginInput: form.min, targetMarginInput: form.target,
    });
    if (!checked.ok) {
      setError(checked.code === "invalid_amount" ? "Маблағни тўғри киритинг." :
        "Энг кам маржа мақсадли маржадан ошмаслиги ва 100% дан кичик бўлиши керак.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await client.saveFinanceSettings({
        expected_version: checked.payload.expectedVersion,
        budget_tjs_minor: checked.payload.budgetTjsMinor,
        protected_reserve_tjs_minor: checked.payload.protectedReserveTjsMinor,
        min_margin_bps: checked.payload.minMarginBps,
        target_margin_bps: checked.payload.targetMarginBps,
      });
      onSaved("saved");
    } catch (cause) {
      const code = cause instanceof ApiError ? cause.code : "";
      if (cause instanceof ApiError && cause.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      if (code === "revision_conflict") return onSaved("changed");
      setError(code === "ceremony_cancelled" ? "Тасдиқ бекор қилинди. Ҳеч нарса сақланмади." :
        code === "forbidden" ? "Сақлаш учун Shop’га кириш калити билан киринг." :
        "Сақланмади. Интернетни текшириб, қайта уриниб кўринг.");
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={(e) => void submit(e)} className="mt-3 grid gap-3" data-testid="finance-settings-form">
    <p className="text-sm text-ink-secondary">Маржа қоидаси сақланмагунча товарни нашр қилиб бўлмайди. Бюджет ва захирани бўш қолдириш мумкин.</p>
    {([["min", "Энг кам маржа, %", true], ["target", "Мақсадли маржа, %", true],
      ["budget", "Бюджет, TJS", false], ["reserve", "Ҳимояланган захира, TJS", false]] as const).map(([name, label, required]) =>
      <label key={name} className="text-sm">{label}
        <input className={field} inputMode="decimal" autoComplete="off" required={required} maxLength={14}
          value={form[name]} onChange={change(name)} disabled={busy} />
      </label>)}
    {error && <p role="alert" className="text-sm font-semibold text-cinnabar-dark">{error}</p>}
    <Button type="submit" variant="primary" pending={busy}>Калит билан тасдиқлаб сақлаш</Button>
    <p className="text-xs text-ink-secondary">Аввалги нусхалар ўчмайди. Сақлаш тўловни очмайди ва пул ўтказмайди.</p>
  </form>;
}
