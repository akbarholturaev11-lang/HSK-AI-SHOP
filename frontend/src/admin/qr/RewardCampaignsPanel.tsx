// Tasks 18.3–18.5: Uzbek Cyrillic admin controls for P7 reward campaigns
// (per-unit PRO QR codes & achievement milestone LakLak coupon pools).
// Strictly governed by `p7.rewards` release switch (OFF by default).
import { useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { Button } from "../../ui/Button";
import { OWNER_SESSION_INVALID_EVENT } from "../access/api";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";

const field = "mt-1 min-h-11 w-full min-w-0 rounded-lg border border-divider bg-paper px-3 text-base";

export const rewardCampaignsReadSchema = z.object({
  rewards_enabled: z.boolean(),
  campaigns: z.array(
    z.object({
      id: z.string(),
      campaign_kind: z.enum(["per_unit_pro_qr", "milestone_laklak_coupon"]),
      title_tj: z.string(),
      title_ru: z.string(),
      benefit_type: z.enum(["pro_days", "pro_discount_pct", "laklak_coupon"]),
      benefit_value: z.number().int(),
      milestone_code: z.string().nullable(),
      max_grants: z.number().int(),
      granted_count: z.number().int(),
      reserved_count: z.number().int(),
      budget_tjs_minor: z.number().int(),
      unit_cost_tjs_minor: z.number().int(),
      spent_tjs_minor: z.number().int(),
      valid_from: z.string(),
      valid_until: z.string(),
      state: z.enum(["DRAFT", "ACTIVE", "PAUSED", "ENDED"]),
      revision: z.number().int(),
      issued_unit_codes: z.number().int(),
      claimed_unit_codes: z.number().int(),
      unknown_unit_codes: z.number().int(),
      available_coupons: z.number().int(),
      assigned_coupons: z.number().int(),
      redeemed_coupons: z.number().int(),
    }),
  ),
});

export type RewardCampaignItem = z.infer<typeof rewardCampaignsReadSchema>["campaigns"][number];

const KIND_LABELS = {
  per_unit_pro_qr: "Донали Pro QR",
  milestone_laklak_coupon: "Ютуқ учун LakLak купони",
} as const;

const STATE_LABELS = {
  DRAFT: "Қоралама",
  ACTIVE: "Фаол",
  PAUSED: "Тўхтатилган",
  ENDED: "Якунланган",
} as const;

function money(minor: number): string {
  return `${(minor / 100).toFixed(2)} TJS`;
}

export function RewardCampaignsView({
  rewardsEnabled,
  campaigns,
  onChanged,
}: {
  readonly rewardsEnabled: boolean;
  readonly campaigns: readonly RewardCampaignItem[];
  readonly onChanged: () => void;
}) {
  const [creating, setCreating] = useState(false);
  const [kind, setKind] = useState<RewardCampaignItem["campaign_kind"]>("per_unit_pro_qr");
  const [titleTj, setTitleTj] = useState("");
  const [titleRu, setTitleRu] = useState("");
  const [benefitValue, setBenefitValue] = useState("14");
  const [milestoneCode, setMilestoneCode] = useState("");
  const [maxGrants, setMaxGrants] = useState("50");
  const [budgetTjs, setBudgetTjs] = useState("500");
  const [unitCostTjs, setUnitCostTjs] = useState("10");
  const [validUntil, setValidUntil] = useState("2027-06-30");
  const [evidenceRef, setEvidenceRef] = useState("");
  const [mintedPreview, setMintedPreview] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const lock = useRef(false);

  async function createDraft(e: FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    const budgetMinor = Math.round(Number(budgetTjs) * 100);
    const unitMinor = Math.round(Number(unitCostTjs) * 100);
    const grants = Number.parseInt(maxGrants, 10);
    const bVal = Number.parseInt(benefitValue, 10);
    if (!Number.isSafeInteger(budgetMinor) || budgetMinor <= 0 || !Number.isSafeInteger(unitMinor) || unitMinor <= 0 || !Number.isSafeInteger(grants) || grants <= 0 || !Number.isSafeInteger(bVal) || bVal <= 0) {
      setError("Бюджет, лимит ва имтиёз қийматларини тўғри киритинг.");
      return;
    }
    lock.current = true;
    setBusy("create");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/v1/owner/rewards/campaigns", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "Idempotency-Key": `rcmp-${crypto.randomUUID()}`,
        },
        body: JSON.stringify({
          campaign_kind: kind,
          title_tj: titleTj.trim(),
          title_ru: titleRu.trim(),
          benefit_summary_tj: titleTj.trim(),
          benefit_summary_ru: titleRu.trim(),
          benefit_type: kind === "per_unit_pro_qr" ? "pro_days" : "laklak_coupon",
          benefit_value: bVal,
          milestone_code: kind === "milestone_laklak_coupon" ? milestoneCode.trim() : null,
          eligibility_rule: kind === "per_unit_pro_qr" ? "new_or_free" : "milestone_verified",
          max_grants: grants,
          budget_tjs_minor: budgetMinor,
          unit_cost_tjs_minor: unitMinor,
          valid_from: new Date().toISOString(),
          valid_until: `${validUntil}T23:59:59.000Z`,
          evidence_ref: evidenceRef.trim(),
        }),
      });
      if (res.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      if (!res.ok) {
        setError("Мукофот дастурини яратиб бўлмади. Майдонларни текширинг.");
        return;
      }
      setNotice("Мукофот дастури қораламаси сақланди.");
      setTitleTj("");
      setTitleRu("");
      setMilestoneCode("");
      setEvidenceRef("");
      setCreating(false);
      onChanged();
    } catch {
      setError("Тармоқ хатоси. Қайта урининг.");
    } finally {
      setBusy(null);
      lock.current = false;
    }
  }

  async function setState(c: RewardCampaignItem, nextState: "ACTIVE" | "PAUSED" | "ENDED") {
    if (lock.current) return;
    lock.current = true;
    setBusy(c.id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/v1/owner/rewards/campaigns/${encodeURIComponent(c.id)}/state`, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "Idempotency-Key": `rcmp-st-${crypto.randomUUID()}`,
        },
        body: JSON.stringify({
          expected_revision: c.revision,
          state: nextState,
          ...(nextState === "ACTIVE" ? { owner_approval_ref: `owner-act-${Date.now()}` } : {}),
        }),
      });
      if (res.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      if (!res.ok) {
        setError(res.status === 403 ? "Фаоллаштириш учун дўконнинг ўзида passkey тасдиғи керак." : "Ҳолатни ўзгартириб бўлмади.");
        return;
      }
      setNotice(`Дастур ҳолати: ${STATE_LABELS[nextState]}.`);
      onChanged();
    } catch {
      setError("Тармоқ хатоси. Қайта урининг.");
    } finally {
      setBusy(null);
      lock.current = false;
    }
  }

  async function mintBatch(c: RewardCampaignItem) {
    if (lock.current) return;
    lock.current = true;
    setBusy(`mint-${c.id}`);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/v1/owner/rewards/campaigns/${encodeURIComponent(c.id)}/unit-codes`, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ count: 10 }),
      });
      if (res.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      const payload = (await res.json().catch(() => null)) as { codes?: Array<{ rawCode: string }> } | null;
      if (!res.ok || !payload?.codes) {
        setError("Бир марталик QR кодларни чиқариб бўлмади.");
        return;
      }
      setMintedPreview(payload.codes.map((x) => x.rawCode));
      setNotice(`${payload.codes.length} та бир марталик код яратилди (фақат бир марта кўрсатилади).`);
      onChanged();
    } catch {
      setError("Тармоқ хатоси. Қайта урининг.");
    } finally {
      setBusy(null);
      lock.current = false;
    }
  }

  return (
    <section data-testid="reward-campaigns-panel" className="mt-4 rounded-2xl bg-paper-raised p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold">Донали Pro QR ва ютуқ купонлари</h2>
          <p className="text-xs text-ink-secondary">
            Мижозларга фаоллаштириш оқими: <strong>{rewardsEnabled ? "Ёқилган" : "Ўчиқ (режавий ёпиқ)"}</strong>. Скан қилиш кодни сарфламайди.
          </p>
        </div>
        {!creating && (
          <Button type="button" onClick={() => { setCreating(true); setError(null); setNotice(null); }}>
            Янги мукофот дастури
          </Button>
        )}
      </div>

      {notice && <p role="status" className="mt-2 text-sm font-medium text-jade-ink">{notice}</p>}
      {error && <p role="alert" className="mt-2 text-sm font-medium text-cinnabar-dark">{error}</p>}

      {mintedPreview.length > 0 && (
        <div className="mt-3 rounded-xl border border-divider bg-gold-soft p-3 text-xs text-gold-ink">
          <strong>Чоп этиш учун бир марталик кодлар (саҳифа янгиланса қайта кўринмайди):</strong>
          <pre className="mt-1 overflow-x-auto font-mono">{mintedPreview.join("\n")}</pre>
        </div>
      )}

      {creating && (
        <form onSubmit={(e) => void createDraft(e)} className="mt-4 space-y-3 rounded-xl border border-divider bg-paper p-4 text-sm">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block font-medium">
              Дастур тури
              <select className={field} value={kind} onChange={(e) => setKind(e.target.value as RewardCampaignItem["campaign_kind"])}>
                <option value="per_unit_pro_qr">{KIND_LABELS.per_unit_pro_qr}</option>
                <option value="milestone_laklak_coupon">{KIND_LABELS.milestone_laklak_coupon}</option>
              </select>
            </label>
            <label className="block font-medium">
              Имтиёз қиймати ({kind === "per_unit_pro_qr" ? "кун" : "дирам"})
              <input type="number" min={1} required value={benefitValue} onChange={(e) => setBenefitValue(e.target.value)} className={field} />
            </label>
            <label className="block font-medium">
              Номи (TJ)
              <input type="text" required minLength={2} maxLength={160} value={titleTj} onChange={(e) => setTitleTj(e.target.value)} className={field} />
            </label>
            <label className="block font-medium">
              Номи (RU)
              <input type="text" required minLength={2} maxLength={160} value={titleRu} onChange={(e) => setTitleRu(e.target.value)} className={field} />
            </label>
            {kind === "milestone_laklak_coupon" && (
              <label className="block font-medium sm:col-span-2">
                Ютуқ коди (масалан, hsk1_complete)
                <input type="text" required minLength={2} maxLength={64} value={milestoneCode} onChange={(e) => setMilestoneCode(e.target.value)} className={field} />
              </label>
            )}
            <label className="block font-medium">
              Макс. бериш сони
              <input type="number" min={1} required value={maxGrants} onChange={(e) => setMaxGrants(e.target.value)} className={field} />
            </label>
            <label className="block font-medium">
              Умумий бюджет (TJS)
              <input type="text" inputMode="decimal" required value={budgetTjs} onChange={(e) => setBudgetTjs(e.target.value)} className={field} />
            </label>
            <label className="block font-medium">
              Битта бериш харажати (TJS)
              <input type="text" inputMode="decimal" required value={unitCostTjs} onChange={(e) => setUnitCostTjs(e.target.value)} className={field} />
            </label>
            <label className="block font-medium">
              Амал қилиш муддати
              <input type="date" required value={validUntil} onChange={(e) => setValidUntil(e.target.value)} className={field} />
            </label>
            <label className="block font-medium sm:col-span-2">
              Асос / далил ҳаволаси
              <input type="text" required minLength={3} maxLength={160} value={evidenceRef} onChange={(e) => setEvidenceRef(e.target.value)} className={field} />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" disabled={busy !== null}>Қораламани сақлаш</Button>
            <Button type="button" disabled={busy !== null} onClick={() => setCreating(false)}>Бекор қилиш</Button>
          </div>
        </form>
      )}

      {campaigns.length === 0 ? (
        <p className="mt-3 text-sm text-ink-secondary">Ҳали мукофот дастури яратилмаган.</p>
      ) : (
        <ul className="mt-3 divide-y divide-divider text-sm">
          {campaigns.map((c) => (
            <li key={c.id} className="space-y-2 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <strong>{c.title_tj}</strong>{" "}
                  <span className="text-ink-secondary">· {KIND_LABELS[c.campaign_kind]}</span>
                </div>
                <span className="rounded-full bg-card-surface px-2.5 py-0.5 text-xs font-semibold">
                  {STATE_LABELS[c.state]}
                </span>
              </div>
              <p className="text-xs text-ink-secondary tabular-nums">
                Берилган: {c.granted_count}/{c.max_grants} (банд: {c.reserved_count}) · Бюджет: {money(c.spent_tjs_minor)} / {money(c.budget_tjs_minor)}
                {c.campaign_kind === "per_unit_pro_qr"
                  ? ` · Чиқарилган код: ${c.issued_unit_codes}, номаълум: ${c.unknown_unit_codes}`
                  : ` · Бўш купон: ${c.available_coupons}, тасдиқланган фойдаланиш: ${c.redeemed_coupons}`}
              </p>
              <div className="flex flex-wrap gap-2">
                {c.state !== "ACTIVE" && c.state !== "ENDED" && (
                  <Button type="button" disabled={busy !== null} onClick={() => void setState(c, "ACTIVE")}>
                    Фаоллаштириш
                  </Button>
                )}
                {c.state === "ACTIVE" && (
                  <Button type="button" disabled={busy !== null} onClick={() => void setState(c, "PAUSED")}>
                    Тўхтатиш
                  </Button>
                )}
                {c.campaign_kind === "per_unit_pro_qr" && c.state !== "ENDED" && (
                  <Button type="button" disabled={busy !== null} onClick={() => void mintBatch(c)}>
                    10 та Pro QR код чиқариш
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function RewardCampaignsPanel() {
  const state = useOwnerRead("/api/v1/owner/rewards/campaigns", rewardCampaignsReadSchema, 8_000);
  if (state.status === "ready") {
    return (
      <RewardCampaignsView
        rewardsEnabled={state.data.rewards_enabled}
        campaigns={state.data.campaigns}
        onChanged={state.retry}
      />
    );
  }
  if (state.status === "failed") {
    return (
      <section className="mt-4 rounded-2xl bg-paper-raised p-5 shadow-sm">
        <OwnerReadMessage lang="tj" uzbek state={state} rows={1} />
      </section>
    );
  }
  return null;
}
