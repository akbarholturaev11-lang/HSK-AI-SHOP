// Tasks 18.4 & 18.5: Customer P7 rewards screen (TJ primary, RU secondary).
// Loaded via `laterView` so Home, Search and Product first paint stay untouched.
// - Per-unit PRO QR preview NEVER consumes a code (`GET /api/v1/public/rewards/unit/:code`).
// - Claim handoff issues a short-lived signed token for HSK AI (`/shop-rewards#qr=...`).
// - Milestone proof (`#milestone=...`) is read once, stripped from location.hash
//   immediately, and redeemed for a LakLak coupon for the signed-in HSK AI account.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { Lang } from "../locales";
import type { ShopCustomerSession } from "../account/shop-customer/session";
import { IconButton, OfflineBanner } from "../ui";

const COPY = {
  tj: {
    title: "Мукофотҳо ва QR",
    back: "Бозгашт",
    unavailable: "Бахши мукофотҳо ҳоло фаъол нест.",
    qrHeading: "Рамзи QR барои HSK AI PRO",
    qrHint: "Рамзи рӯи корти молро ворид кунед. Санҷидан рамзро сарф намекунад.",
    qrPlaceholder: "HSKP-XXXXXXXXXX",
    checkBtn: "Санҷидан",
    checking: "Санҷиш…",
    claimInHskAi: "Дар HSK AI фаъол кардан",
    preparing: "Омодасозӣ…",
    openHskAiLink: "Кушодан дар HSK AI",
    handoffReady: "Пайванди амн омода шуд. Онро дар HSK AI кушоед (10 дақиқа амал мекунад).",
    handoffUnavailable: "Пайвасти HSK AI ҳоло танзим нашудааст.",
    statusAvailable: "Дастрас барои фаъолсозӣ",
    statusClaimed: "Ин рамз аллакай истифода шудааст.",
    statusPending: "Дархост дар ҳоли санҷиш аст.",
    statusExpired: "Мӯҳлати рамз гузаштааст.",
    statusRevoked: "Ин рамз бекор карда шудааст.",
    statusPaused: "Кампания ҳоло таваққуф шудааст.",
    statusNotFound: "Рамз ёфт нашуд. Имлоро санҷед.",
    validUntil: "Эътибор то",
    milestoneHeading: "Купони LakLak барои ютуқҳои HSK AI",
    milestoneRedeeming: "Тасдиқи ютуқ ва гирифтани купон…",
    milestoneSignIn: "Барои гирифтани купон бо ҳамон ҳисоби HSK AI ба мағоза ворид шавед, сипас аз HSK AI дубора кушоед.",
    milestoneGranted: "Купони LakLak омода аст!",
    milestoneReplayed: "Купони қаблан додашуда нишон дода шуд.",
    milestoneCopyNote: "Нусхабардорӣ купонро сарф намекунад — онро ҳангоми харид дар LakLak ворид кунед.",
    milestoneAccountMismatch: "Ин тасдиқ ба ҳисоби дигари HSK AI тааллуқ дорад.",
    milestoneExpired: "Мӯҳлати пайванди тасдиқ гузашт. Аз HSK AI дубора кушоед.",
    milestoneInvalid: "Тасдиқи ютуқ нодуруст аст.",
    milestoneNoCampaign: "Барои ин ютуқ ҳоло кампанияи фаъол нест.",
    milestonePoolEmpty: "Захираи купонҳо ҳоло тамом шудааст.",
    milestoneUnavailable: "Хизмати мукофотҳо ҳоло дастрас нест.",
    copy: "Нусхабардорӣ",
    copied: "Нусхабардорӣ шуд",
    myRewardsHeading: "Мукофотҳои ман",
    signInBtn: "Бо HSK AI ворид шудан",
    signInHint: "Барои дидани купонҳо ва таърихи мукофотҳо ворид шавед.",
    noGrants: "Ҳоло мукофоти фаъолшуда нест.",
    loadError: "Маълумот бор нашуд. Боз кӯшиш кунед.",
    retry: "Боз кӯшиш кунед",
  },
  ru: {
    title: "Награды и QR",
    back: "Назад",
    unavailable: "Раздел наград пока не активен.",
    qrHeading: "QR-код для HSK AI PRO",
    qrHint: "Введите код с карточки в товаре. Проверка не расходует код.",
    qrPlaceholder: "HSKP-XXXXXXXXXX",
    checkBtn: "Проверить",
    checking: "Проверка…",
    claimInHskAi: "Активировать в HSK AI",
    preparing: "Подготовка…",
    openHskAiLink: "Открыть в HSK AI",
    handoffReady: "Безопасная ссылка готова. Откройте её в HSK AI (действует 10 минут).",
    handoffUnavailable: "Подключение к HSK AI пока не настроено.",
    statusAvailable: "Доступно для активации",
    statusClaimed: "Этот код уже использован.",
    statusPending: "Запрос находится на сверке.",
    statusExpired: "Срок действия кода истёк.",
    statusRevoked: "Этот код аннулирован.",
    statusPaused: "Кампания сейчас приостановлена.",
    statusNotFound: "Код не найден. Проверьте написание.",
    validUntil: "Действует до",
    milestoneHeading: "Купон LakLak за достижения в HSK AI",
    milestoneRedeeming: "Проверяем достижение и выдаём купон…",
    milestoneSignIn: "Чтобы получить купон, войдите в магазин под тем же аккаунтом HSK AI, затем откройте ссылку из HSK AI повторно.",
    milestoneGranted: "Купон LakLak готов!",
    milestoneReplayed: "Показан ранее выданный купон.",
    milestoneCopyNote: "Копирование не списывает купон — примените его при покупке на LakLak.",
    milestoneAccountMismatch: "Это подтверждение выдано другому аккаунту HSK AI.",
    milestoneExpired: "Срок действия ссылки истёк. Откройте её из HSK AI ещё раз.",
    milestoneInvalid: "Недействительное подтверждение достижения.",
    milestoneNoCampaign: "Для этого достижения сейчас нет активной кампании.",
    milestonePoolEmpty: "Доступные купоны сейчас закончились.",
    milestoneUnavailable: "Сервис наград временно недоступен.",
    copy: "Скопировать",
    copied: "Скопировано",
    myRewardsHeading: "Мои награды",
    signInBtn: "Войти через HSK AI",
    signInHint: "Войдите, чтобы увидеть выданные купоны и историю наград.",
    noGrants: "Пока нет активированных наград.",
    loadError: "Не удалось загрузить данные. Попробуйте снова.",
    retry: "Повторить",
  },
} as const;

type Copy = (typeof COPY)[Lang];

interface UnitPreviewBenefit {
  titleTj: string;
  titleRu: string;
  summaryTj: string;
  summaryRu: string;
  benefitType: "pro_days" | "pro_discount_pct" | "laklak_coupon";
  benefitValue: number;
  expiresAt: string;
}

interface UnitPreviewResponse {
  status: "available" | "claimed" | "pending_reconcile" | "expired" | "revoked" | "campaign_paused" | "not_found";
  consumedByScan: false;
  handoff_available?: boolean;
  benefit?: UnitPreviewBenefit;
}

interface MilestoneGrantItem {
  grantId: string;
  campaignId: string;
  milestoneCode: string;
  couponCode: string;
  validUntil: string;
  state: string;
  copyCountsAsRedemption: false;
  grantedAt: string;
}

interface SavedUnitGrant {
  id: string;
  state: string;
  title_tj: string;
  title_ru: string;
  benefit_summary_tj: string;
  benefit_summary_ru: string;
  claimed_at: string | null;
  expires_at: string;
}

interface SavedMilestoneGrant {
  id: string;
  milestone_code: string;
  state: string;
  coupon_code: string;
  valid_until: string;
  granted_at: string;
  title_tj: string;
  title_ru: string;
  benefit_summary_tj: string;
  benefit_summary_ru: string;
}

export interface RewardsViewProps {
  lang: Lang;
  offline: boolean;
  session: ShopCustomerSession;
  onBack: () => void;
  onSignIn: () => void;
  navigation?: ReactNode;
  fetcher?: typeof fetch;
  initialHash?: string;
}

export function readFragmentParam(hash: string, name: string): string | null {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!raw) return null;
  const params = new URLSearchParams(raw);
  const val = params.get(name)?.trim() ?? "";
  return val.length > 0 ? val : null;
}

function formatDate(iso: string, lang: Lang): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  try {
    return new Date(ms).toLocaleDateString(lang === "ru" ? "ru-RU" : "tg-TJ", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return iso.slice(0, 10);
  }
}

export function safeExternalUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "https:" || (parsed.protocol === "http:" && (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1"))) {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

export async function inspectPublicQrCode(
  code: string,
  fetcher: typeof fetch = (...args) => fetch(...args),
): Promise<
  | { kind: "ok"; preview: UnitPreviewResponse }
  | { kind: "disabled" | "error" }
> {
  const normalized = code.trim().toUpperCase();
  if (normalized.length < 8) {
    return { kind: "ok", preview: { status: "not_found", consumedByScan: false } };
  }
  try {
    const res = await fetcher(`/api/v1/public/rewards/unit/${encodeURIComponent(normalized)}`, {
      credentials: "same-origin",
      cache: "no-store",
    });
    if (res.status === 403) return { kind: "disabled" };
    if (res.status === 404) return { kind: "ok", preview: { status: "not_found", consumedByScan: false } };
    if (!res.ok) return { kind: "error" };
    return { kind: "ok", preview: (await res.json()) as UnitPreviewResponse };
  } catch {
    return { kind: "error" };
  }
}

export async function requestQrHandoff(
  code: string,
  fetcher: typeof fetch = (...args) => fetch(...args),
): Promise<
  | { kind: "ready"; parentClaimUrl: string }
  | { kind: "disabled" | "error"; outcome?: string }
> {
  try {
    const res = await fetcher("/api/v1/public/rewards/unit/handoff", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: code.trim().toUpperCase() }),
    });
    if (res.status === 403) return { kind: "disabled" };
    const data = (await res.json().catch(() => ({}))) as { outcome?: string; parent_claim_url?: string };
    if (res.ok && data.outcome === "ready" && typeof data.parent_claim_url === "string") {
      const safe = safeExternalUrl(data.parent_claim_url);
      if (safe) return { kind: "ready", parentClaimUrl: safe };
    }
    return { kind: "error", ...(data.outcome ? { outcome: data.outcome } : {}) };
  } catch {
    return { kind: "error" };
  }
}

export async function redeemMilestoneProof(
  proof: string,
  fetcher: typeof fetch = (...args) => fetch(...args),
): Promise<
  | { kind: "ok"; outcome: "granted" | "replayed"; grant: MilestoneGrantItem }
  | { kind: "disabled" | "error"; outcome?: string }
> {
  try {
    const key = `p7-ms-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const res = await fetcher("/api/v1/customer/rewards/milestones/redeem", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json", "Idempotency-Key": key },
      body: JSON.stringify({ proof }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      outcome?: string;
      grant?: MilestoneGrantItem;
      error?: { code?: string };
    };
    if (res.status === 403 && data.error?.code === "forbidden") return { kind: "disabled" };
    if (res.ok && (data.outcome === "granted" || data.outcome === "replayed") && data.grant) {
      return { kind: "ok", outcome: data.outcome, grant: data.grant };
    }
    return { kind: "error", ...(data.outcome ? { outcome: data.outcome } : {}) };
  } catch {
    return { kind: "error" };
  }
}

function statusMessage(status: UnitPreviewResponse["status"], t: Copy): string {
  switch (status) {
    case "available": return t.statusAvailable;
    case "claimed": return t.statusClaimed;
    case "pending_reconcile": return t.statusPending;
    case "expired": return t.statusExpired;
    case "revoked": return t.statusRevoked;
    case "campaign_paused": return t.statusPaused;
    default: return t.statusNotFound;
  }
}

export function RewardsView({
  lang,
  offline,
  session,
  onBack,
  onSignIn,
  navigation,
  fetcher = (...args) => fetch(...args),
  initialHash,
}: RewardsViewProps) {
  const t = COPY[lang];
  const [featureDisabled, setFeatureDisabled] = useState(false);

  // Per-unit PRO QR state
  const [qrInput, setQrInput] = useState("");
  const [qrLoading, setQrLoading] = useState(false);
  const [qrPreview, setQrPreview] = useState<UnitPreviewResponse | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [handoffBusy, setHandoffBusy] = useState(false);
  const [handoffUrl, setHandoffUrl] = useState<string | null>(null);
  const [handoffError, setHandoffError] = useState<string | null>(null);

  // Milestone proof redemption state
  const [pendingProof, setPendingProof] = useState<string | null>(null);
  const [milestoneBusy, setMilestoneBusy] = useState(false);
  const [milestoneGrant, setMilestoneGrant] = useState<{ outcome: "granted" | "replayed"; grant: MilestoneGrantItem } | null>(null);
  const [milestoneError, setMilestoneError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const redeemedProofRef = useRef<string | null>(null);

  // Customer saved grants state
  const [grantsLoading, setGrantsLoading] = useState(false);
  const [grantsError, setGrantsError] = useState(false);
  const [unitGrants, setUnitGrants] = useState<readonly SavedUnitGrant[]>([]);
  const [milestoneGrants, setMilestoneGrants] = useState<readonly SavedMilestoneGrant[]>([]);

  const inspectQrCode = useCallback(async (rawCode: string) => {
    setQrLoading(true);
    setQrError(null);
    setHandoffUrl(null);
    setHandoffError(null);
    const result = await inspectPublicQrCode(rawCode, fetcher);
    if (result.kind === "disabled") setFeatureDisabled(true);
    else if (result.kind === "ok") setQrPreview(result.preview);
    else setQrError(t.loadError);
    setQrLoading(false);
  }, [fetcher, t.loadError]);

  const loadMyGrants = useCallback(async () => {
    if (offline || session.kind !== "customer") return;
    setGrantsLoading(true);
    setGrantsError(false);
    try {
      const res = await fetcher("/api/v1/customer/rewards/my-grants", {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (res.status === 403) {
        setFeatureDisabled(true);
        return;
      }
      if (!res.ok) {
        setGrantsError(true);
        return;
      }
      const data = (await res.json()) as {
        unit_grants?: SavedUnitGrant[];
        milestone_grants?: SavedMilestoneGrant[];
      };
      setUnitGrants(Array.isArray(data.unit_grants) ? data.unit_grants : []);
      setMilestoneGrants(Array.isArray(data.milestone_grants) ? data.milestone_grants : []);
    } catch {
      setGrantsError(true);
    } finally {
      setGrantsLoading(false);
    }
  }, [fetcher, offline, session.kind]);

  // Read #qr=... or #milestone=... once on mount and strip sensitive tokens from location.hash immediately.
  useEffect(() => {
    const rawHash = initialHash ?? (typeof window !== "undefined" ? window.location.hash : "");
    if (!rawHash) return;
    const qr = readFragmentParam(rawHash, "qr");
    const milestone = readFragmentParam(rawHash, "milestone");
    if ((qr || milestone) && typeof window !== "undefined" && window.location.hash) {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    }
    if (qr) {
      setQrInput(qr);
      if (!offline) void inspectQrCode(qr);
    }
    if (milestone) {
      setPendingProof(milestone);
    }
  }, [initialHash, inspectQrCode, offline]);

  useEffect(() => {
    if (session.kind === "customer" && !offline) {
      void loadMyGrants();
    }
  }, [session.kind, offline, loadMyGrants]);

  // Redeem incoming milestone proof once the customer session is confirmed.
  useEffect(() => {
    if (!pendingProof || offline || session.kind !== "customer") return;
    if (redeemedProofRef.current === pendingProof) return;
    redeemedProofRef.current = pendingProof;
    let alive = true;
    const redeem = async () => {
      setMilestoneBusy(true);
      setMilestoneError(null);
      const result = await redeemMilestoneProof(pendingProof, fetcher);
      if (!alive) return;
      if (result.kind === "disabled") {
        setFeatureDisabled(true);
      } else if (result.kind === "ok") {
        setMilestoneGrant({ outcome: result.outcome, grant: result.grant });
        void loadMyGrants();
      } else if (result.outcome === "account_mismatch") {
        setMilestoneError(t.milestoneAccountMismatch);
      } else if (result.outcome === "proof_expired") {
        setMilestoneError(t.milestoneExpired);
      } else if (result.outcome === "proof_invalid") {
        setMilestoneError(t.milestoneInvalid);
      } else if (result.outcome === "no_active_campaign") {
        setMilestoneError(t.milestoneNoCampaign);
      } else if (result.outcome === "pool_exhausted" || result.outcome === "budget_or_capacity_exhausted") {
        setMilestoneError(t.milestonePoolEmpty);
      } else {
        setMilestoneError(t.milestoneUnavailable);
      }
      setMilestoneBusy(false);
    };
    void redeem();
    return () => { alive = false; };
  }, [pendingProof, offline, session.kind, fetcher, loadMyGrants, t]);

  const handleStartHandoff = async () => {
    const code = qrInput.trim().toUpperCase();
    if (!code || handoffBusy || offline) return;
    setHandoffBusy(true);
    setHandoffError(null);
    setHandoffUrl(null);
    const result = await requestQrHandoff(code, fetcher);
    if (result.kind === "disabled") setFeatureDisabled(true);
    else if (result.kind === "ready") setHandoffUrl(result.parentClaimUrl);
    else if (result.outcome === "parent_unavailable") setHandoffError(t.handoffUnavailable);
    else if (result.outcome === "already_claimed") setHandoffError(t.statusClaimed);
    else if (result.outcome === "expired") setHandoffError(t.statusExpired);
    else if (result.outcome === "revoked") setHandoffError(t.statusRevoked);
    else if (result.outcome === "campaign_paused") setHandoffError(t.statusPaused);
    else setHandoffError(t.loadError);
    setHandoffBusy(false);
  };

  const handleCopyCoupon = async (couponCode: string) => {
    try {
      await navigator.clipboard?.writeText(couponCode);
      setCopiedCode(couponCode);
      setTimeout(() => setCopiedCode((cur) => (cur === couponCode ? null : cur)), 2500);
    } catch {
      setCopiedCode(null);
    }
  };

  return (
    <div className="min-h-dvh bg-paper-raised text-ink">
      <header className="sticky top-0 z-20 bg-paper-raised pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex min-h-[72px] max-w-[1000px] items-center gap-1.5 px-1.5 sm:px-5">
          <IconButton label={t.back} onClick={onBack}>
            <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={1.8}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19 8 12l7-7" />
            </svg>
          </IconButton>
          <h1 className="text-[22px] font-bold leading-tight">{t.title}</h1>
        </div>
      </header>

      <main className="mx-auto flex max-w-[1000px] flex-col gap-5 px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-3 sm:px-8">
        {offline && <OfflineBanner lang={lang} />}

        {featureDisabled ? (
          <section className="rounded-xl bg-card-surface p-5 text-sm text-ink-secondary" role="status">
            <p>{t.unavailable}</p>
          </section>
        ) : (
          <>
            {(pendingProof || milestoneGrant || milestoneError) && (
              <section className="rounded-xl border border-divider bg-card-surface p-5" aria-live="polite">
                <h2 className="text-base font-bold text-ink">{t.milestoneHeading}</h2>
                {session.kind === "guest" && !milestoneGrant && (
                  <div className="mt-3 space-y-3 text-sm text-ink-secondary">
                    <p>{t.milestoneSignIn}</p>
                    <button
                      type="button"
                      onClick={onSignIn}
                      className="min-h-11 rounded-xl bg-cinnabar-dark px-4 py-2.5 text-sm font-semibold text-paper-raised"
                    >
                      {t.signInBtn}
                    </button>
                  </div>
                )}
                {milestoneBusy && <p className="mt-3 text-sm text-ink-secondary">{t.milestoneRedeeming}</p>}
                {milestoneError && <p className="mt-3 text-sm font-medium text-cinnabar-dark" role="alert">{milestoneError}</p>}
                {milestoneGrant && (
                  <div className="mt-3 space-y-3 rounded-lg bg-paper p-4">
                    <p className="text-sm font-semibold text-ink">
                      {milestoneGrant.outcome === "replayed" ? t.milestoneReplayed : t.milestoneGranted}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <code className="rounded-md bg-card-surface px-3 py-1.5 font-mono text-base font-bold tracking-wide text-ink">
                        {milestoneGrant.grant.couponCode}
                      </code>
                      <button
                        type="button"
                        onClick={() => void handleCopyCoupon(milestoneGrant.grant.couponCode)}
                        className="min-h-10 rounded-lg border border-divider bg-paper-raised px-3.5 text-sm font-semibold text-ink"
                      >
                        {copiedCode === milestoneGrant.grant.couponCode ? t.copied : t.copy}
                      </button>
                    </div>
                    <p className="text-xs text-ink-secondary">
                      {t.validUntil}: {formatDate(milestoneGrant.grant.validUntil, lang)}
                    </p>
                    <p className="text-xs text-ink-secondary">{t.milestoneCopyNote}</p>
                  </div>
                )}
              </section>
            )}

            <section className="rounded-xl border border-divider bg-card-surface p-5">
              <h2 className="text-base font-bold text-ink">{t.qrHeading}</h2>
              <p className="mt-1 text-sm text-ink-secondary">{t.qrHint}</p>
              <form
                className="mt-4 flex flex-col gap-2.5 sm:flex-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  void inspectQrCode(qrInput);
                }}
              >
                <input
                  type="text"
                  value={qrInput}
                  onChange={(e) => setQrInput(e.target.value)}
                  placeholder={t.qrPlaceholder}
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  className="min-h-11 flex-1 rounded-xl border border-divider bg-paper px-3.5 text-base font-mono text-ink"
                />
                <button
                  type="submit"
                  disabled={qrLoading || offline || qrInput.trim().length < 4}
                  className="min-h-11 rounded-xl bg-cinnabar-dark px-5 text-sm font-semibold text-paper-raised disabled:opacity-50"
                >
                  {qrLoading ? t.checking : t.checkBtn}
                </button>
              </form>

              {qrError && <p className="mt-3 text-sm font-medium text-cinnabar-dark" role="alert">{qrError}</p>}

              {qrPreview && (
                <div className="mt-4 space-y-2.5 rounded-lg bg-paper p-4" aria-live="polite">
                  {qrPreview.benefit && (
                    <>
                      <p className="text-base font-bold text-ink">
                        {lang === "ru" ? qrPreview.benefit.titleRu : qrPreview.benefit.titleTj}
                      </p>
                      <p className="text-sm text-ink-secondary">
                        {lang === "ru" ? qrPreview.benefit.summaryRu : qrPreview.benefit.summaryTj}
                      </p>
                      <p className="text-xs text-ink-secondary">
                        {t.validUntil}: {formatDate(qrPreview.benefit.expiresAt, lang)}
                      </p>
                    </>
                  )}
                  <p className={`text-sm font-semibold ${qrPreview.status === "available" ? "text-jade" : "text-cinnabar-dark"}`}>
                    {statusMessage(qrPreview.status, t)}
                  </p>
                  {qrPreview.status === "available" && (
                    qrPreview.handoff_available ? (
                      <div className="pt-1 space-y-2">
                        <button
                          type="button"
                          disabled={handoffBusy || offline}
                          onClick={() => void handleStartHandoff()}
                          className="min-h-11 rounded-xl bg-cinnabar-dark px-4 py-2.5 text-sm font-semibold text-paper-raised disabled:opacity-50"
                        >
                          {handoffBusy ? t.preparing : t.claimInHskAi}
                        </button>
                        {handoffUrl && (
                          <div className="rounded-lg border border-divider bg-card-surface p-3 space-y-2">
                            <p className="text-xs text-ink-secondary">{t.handoffReady}</p>
                            <a
                              href={handoffUrl}
                              rel="noopener noreferrer"
                              className="inline-flex min-h-10 items-center rounded-lg bg-ink px-4 text-sm font-semibold text-paper"
                            >
                              {t.openHskAiLink}
                            </a>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-ink-secondary">{t.handoffUnavailable}</p>
                    )
                  )}
                  {handoffError && <p className="text-sm font-medium text-cinnabar-dark" role="alert">{handoffError}</p>}
                </div>
              )}
            </section>

            <section className="rounded-xl border border-divider bg-card-surface p-5">
              <h2 className="text-base font-bold text-ink">{t.myRewardsHeading}</h2>
              {session.kind === "guest" ? (
                <div className="mt-3 space-y-3 text-sm text-ink-secondary">
                  <p>{t.signInHint}</p>
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="min-h-11 rounded-xl border border-divider bg-paper px-4 text-sm font-semibold text-ink"
                  >
                    {t.signInBtn}
                  </button>
                </div>
              ) : session.kind === "idle" || session.kind === "loading" || grantsLoading ? (
                <p className="mt-3 text-sm text-ink-secondary">{t.checking}</p>
              ) : session.kind === "unavailable" || grantsError ? (
                <div className="mt-3 space-y-2">
                  <p className="text-sm text-cinnabar-dark">{t.loadError}</p>
                  <button type="button" onClick={() => void loadMyGrants()} className="min-h-10 text-sm font-semibold text-cinnabar-dark">
                    {t.retry}
                  </button>
                </div>
              ) : milestoneGrants.length === 0 && unitGrants.length === 0 ? (
                <p className="mt-3 text-sm text-ink-secondary">{t.noGrants}</p>
              ) : (
                <div className="mt-3 space-y-3">
                  {milestoneGrants.map((g) => (
                    <article key={g.id} className="rounded-lg bg-paper p-4 space-y-2">
                      <p className="text-sm font-bold text-ink">{lang === "ru" ? g.title_ru : g.title_tj}</p>
                      <p className="text-xs text-ink-secondary">{lang === "ru" ? g.benefit_summary_ru : g.benefit_summary_tj}</p>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <code className="rounded bg-card-surface px-2.5 py-1 font-mono text-sm font-bold text-ink">{g.coupon_code}</code>
                        <button
                          type="button"
                          onClick={() => void handleCopyCoupon(g.coupon_code)}
                          className="min-h-9 rounded-lg border border-divider bg-paper-raised px-3 text-xs font-semibold text-ink"
                        >
                          {copiedCode === g.coupon_code ? t.copied : t.copy}
                        </button>
                      </div>
                      <p className="text-xs text-ink-secondary">
                        {t.validUntil}: {formatDate(g.valid_until, lang)} · {t.milestoneCopyNote}
                      </p>
                    </article>
                  ))}
                  {unitGrants.map((g) => (
                    <article key={g.id} className="rounded-lg bg-paper p-4 space-y-1">
                      <p className="text-sm font-bold text-ink">{lang === "ru" ? g.title_ru : g.title_tj}</p>
                      <p className="text-xs text-ink-secondary">{lang === "ru" ? g.benefit_summary_ru : g.benefit_summary_tj}</p>
                      <p className="text-xs text-ink-secondary">
                        {t.validUntil}: {formatDate(g.expires_at, lang)}
                      </p>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </main>
      {navigation}
    </div>
  );
}
