// Step 3.2. Operator access views: sign-in, passkey enrollment and A01.2
// (shop settings: access control, stop work, status). Presentational only;
// AdminApp owns the state. Layout follows the A01.2 board (1360 wide) and
// responsive-and-states.md §3: two columns from 1024 px, one column below.
import type { ReactNode } from "react";
import type { OwnerMe, PauseScope, PauseState } from "@hsk-ai-shop/shared";
import { Button } from "../../ui/Button";
import { BlockMessage } from "../../ui/Card";
import { Logo } from "../../ui/Logo";
import { LANGS, COPY, type Copy, type Lang } from "./copy";

export function AdminHeader({ lang, onLang }: { lang: Lang; onLang: (l: Lang) => void }) {
  return (
    <header className="flex items-center justify-between border-b border-divider bg-paper-raised px-4 py-3 sm:px-8">
      <div className="flex items-center gap-3">
        <Logo />
        <span className="text-sm font-semibold tracking-wide text-ink">HSK AI SHOP</span>
      </div>
      <div role="group" aria-label="TJ / RU" className="flex rounded-md border border-divider">
        {LANGS.map((l) => (
          <button
            key={l}
            type="button"
            aria-pressed={l === lang}
            onClick={() => onLang(l)}
            className={`min-h-11 min-w-11 px-3 text-sm font-medium ${
              l === lang ? "bg-card-surface text-ink" : "text-ink-secondary"
            }`}
          >
            {COPY[l].langLabel}
          </button>
        ))}
      </div>
    </header>
  );
}

function Notice({ text, tone }: { text: string; tone: "info" | "error" }) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={`rounded-md px-4 py-3 text-sm text-ink ${tone === "error" ? "bg-cinnabar-soft" : "bg-blue-soft"}`}
    >
      {text}
    </p>
  );
}

// Sign-in and enrollment share one centred single-task column (max 560 px).
function SingleTask({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-[560px] flex-col gap-4 px-4 py-12 sm:px-6">
      <h1 className="text-2xl font-semibold text-ink">{title}</h1>
      <p className="text-sm text-ink-secondary">{lead}</p>
      {children}
    </main>
  );
}

export type SignInNotice = "session_ended" | "failed" | "enrolled" | null;

export function SignInView({
  copy,
  notice,
  pending,
  supported,
  onSignIn,
}: {
  copy: Copy;
  notice: SignInNotice;
  pending: boolean;
  supported: boolean;
  onSignIn: () => void;
}) {
  return (
    <SingleTask title={copy.signIn} lead={copy.signInLead}>
      {notice === "session_ended" && <Notice tone="info" text={copy.sessionEnded} />}
      {notice === "enrolled" && <Notice tone="info" text={copy.enrollDone} />}
      {notice === "failed" && <Notice tone="error" text={copy.signInFailed} />}
      {!supported && <Notice tone="error" text={copy.unsupported} />}
      <Button variant="primary" pending={pending} disabled={!supported} onClick={onSignIn} className="w-full">
        {copy.signInAction}
      </Button>
    </SingleTask>
  );
}

export type EnrollState = "ready" | "pending" | "invalid" | "failed";

export function EnrollView({
  copy,
  state,
  supported,
  onEnroll,
}: {
  copy: Copy;
  state: EnrollState;
  supported: boolean;
  onEnroll: () => void;
}) {
  return (
    <SingleTask title={copy.enrollTitle} lead={copy.enrollLead}>
      {state === "invalid" && <Notice tone="error" text={copy.enrollInvalid} />}
      {state === "failed" && <Notice tone="error" text={copy.stepUpFailed} />}
      {!supported && <Notice tone="error" text={copy.unsupported} />}
      {state !== "invalid" && (
        <Button
          variant="primary"
          pending={state === "pending"}
          disabled={!supported}
          onClick={onEnroll}
          className="w-full"
        >
          {copy.enrollAction}
        </Button>
      )}
    </SingleTask>
  );
}

function Row({ label, value, action }: { label: string; value: ReactNode; action?: ReactNode }) {
  return <div className="grid min-h-[88px] items-center gap-2 border-b border-divider py-3 last:border-b-0 sm:grid-cols-[220px_minmax(0,1fr)]">
    <p className="text-sm font-medium text-ink">{label}</p>
    <div className="flex min-h-12 min-w-0 flex-wrap items-center gap-3 break-words rounded-[10px] bg-paper p-2.5 text-sm text-ink">
      <div className="min-w-0 grow">{value}</div>{action}
    </div>
  </div>;
}

function StateBadge({ paused, copy }: { paused: boolean; copy: Copy }) {
  return (
    <span
      className={`inline-block rounded-sm px-2 py-0.5 text-xs font-medium ${
        paused ? "bg-gold-soft text-gold-ink" : "bg-jade-soft text-jade-ink"
      }`}
    >
      {paused ? copy.statePaused : copy.stateRunning}
    </span>
  );
}

export type AccessMessage = "revision_conflict" | "step_up_failed" | "no_permission" | "error" | "offline" | null;

const SCOPES: readonly PauseScope[] = ["new_orders", "automation"];

export function AccessView({
  copy,
  me,
  agentAccess,
  pauses,
  busy,
  message,
  signingOut,
  onPause,
  onResume,
  onRetry,
  onSignOut,
  navigate,
}: {
  copy: Copy;
  me: OwnerMe;
  agentAccess?: ReactNode;
  pauses: PauseState[] | null;
  busy: PauseScope | null;
  message: AccessMessage;
  signingOut: boolean;
  onPause: (scope: PauseScope) => void;
  onResume: (scope: PauseScope) => void;
  onRetry: () => void;
  onSignOut: () => void;
  navigate?: ((path: string) => void) | undefined;
}) {
  const byScope = new Map((pauses ?? []).map((p) => [p.scope, p]));
  const scopeLabel = (s: PauseScope) => (s === "new_orders" ? copy.scopeNewOrders : copy.scopeAutomation);
  const pausedLines = SCOPES.filter((s) => byScope.get(s)?.active).map((s) =>
    s === "new_orders" ? copy.pausedNewOrders : copy.pausedAutomation,
  );
  const messageText: Record<Exclude<AccessMessage, null>, string> = {
    revision_conflict: copy.revisionConflict,
    step_up_failed: copy.stepUpFailed,
    no_permission: copy.noPermission,
    error: copy.blockError,
    offline: copy.offline,
  };

  const statusKnown = SCOPES.every((scope) => byScope.has(scope)) && message !== "error" && message !== "offline" && message !== "no_permission";
  const nav = (path: string, label: string, className?: string) => <a className={className} href={path} onClick={(e) => {
    if (!navigate || e.button || e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;
    e.preventDefault(); navigate(path);
  }}>{label}</a>;
  const chip = "inline-flex min-h-10 shrink-0 items-center rounded-[10px] bg-paper-raised px-4 text-sm font-medium";
  const service = "inline-flex min-h-11 items-center font-semibold text-cinnabar-dark";

  return (
    <main data-testid="shop-settings" className="mx-auto w-full max-w-[1360px] px-4 pb-9 pt-7 sm:px-8">
      <p className="min-h-5 whitespace-pre-wrap text-sm leading-5 text-ink-secondary">{copy.breadcrumb}</p>
      <header className="mt-[6px] flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[29px] font-bold leading-[42px] lg:translate-y-[9px]">{copy.title}</h1>
        {nav("/admin/alerts", copy.historyLink, "inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-cinnabar-dark px-4 font-semibold text-paper-raised sm:w-[272px]")}
      </header>
      <div className="mt-[32px] flex min-w-0 gap-2.5 overflow-x-auto">
        <span className="inline-flex min-h-10 shrink-0 items-center rounded-[10px] bg-ink px-4 text-sm font-medium text-paper-raised">{copy.accessTab}</span>
        <a href="#settings-services" className={chip}>{copy.servicesTab}</a>
        {nav("/admin/alerts", copy.notificationsTab, chip)}
        <a href="#settings-pauses" className={chip}>{copy.pause}</a>
      </div>
      <div className="mt-[26px] grid gap-5 lg:grid-cols-[674fr_380fr]">
        <section data-testid="shop-settings-access" aria-labelledby="access-and-service" className="min-w-0 rounded-2xl bg-paper-raised px-6 pb-5 pt-5 lg:min-h-[664px]">
          <h2 id="access-and-service" className="text-[19px] font-bold leading-[27px]">{copy.accessAndService}</h2>
          <div className="mt-[21px]">
            <Row label={copy.owner} value={<>{copy.verifiedAccount}{me.display_name !== null && <> · {me.display_name}</>}</>} />
            <Row label={copy.agent} value={<>{copy.agentScope}{agentAccess}</>} />
            <div id="settings-services" className="scroll-mt-6">
              <Row label={copy.financeHeading} value={nav("/admin/finance-settings", copy.financeLink, service)} />
              <Row label={copy.deliveryHeading} value={nav("/admin/carriers", copy.carriersLink, service)} />
              <Row label={copy.campaignHeading} value={nav("/admin/product-codes", copy.codesLink, service)} />
            </div>
            <section id="settings-pauses" aria-labelledby="stop-work" className="scroll-mt-6">
              <h3 id="stop-work" className="mb-2 mt-4 text-sm font-semibold">{copy.stopWork}</h3>
              {message !== null && (
                <BlockMessage text={messageText[message]} {...(message === "error" || message === "offline"
                  ? { action: <Button onClick={onRetry}>{copy.retry}</Button> } : {})} />
              )}
              {pauses === null && message === null && <div role="status" aria-busy="true" aria-label={copy.loading}>
                {SCOPES.map((scope) => <Row key={scope} label={scopeLabel(scope)} value={<span aria-hidden="true" className="block h-4 w-28 animate-pulse rounded bg-card-surface motion-reduce:animate-none" />} />)}
              </div>}
              {pauses !== null && SCOPES.map((scope) => {
                const current = byScope.get(scope);
                if (current === undefined) return <Row key={scope} label={scopeLabel(scope)} value="—" />;
                return <Row key={scope} label={scopeLabel(scope)} value={<>
                  <StateBadge paused={current.active} copy={copy} />
                  {current.active && <p className="mt-1 text-xs">{copy.resumeHint}</p>}
                </>} action={<Button pending={busy === scope} disabled={busy !== null}
                  onClick={() => current.active ? onResume(scope) : onPause(scope)}>{current.active ? copy.resume : copy.pause}</Button>} />;
              })}
            </section>
          </div>
        </section>
        <section data-testid="shop-settings-status" aria-labelledby="access-control" className="min-w-0 rounded-2xl bg-paper-raised px-6 pb-5 pt-5 lg:min-h-[664px]">
          <h2 id="access-control" className="text-[19px] font-bold leading-[27px]">{copy.accessControl}</h2>
          <div className="mt-[13px] divide-y divide-divider">
            <div className="min-h-[84px] py-3"><p className="text-sm text-ink-secondary">{copy.signIn}</p>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-semibold">{copy.passkey}<Button pending={signingOut} onClick={onSignOut}>{copy.signOut}</Button></div></div>
            <div className="min-h-[84px] py-3"><p className="text-sm text-ink-secondary">{copy.financeStepUp}</p><p className="mt-2 font-semibold">{copy.required}</p></div>
            <div className="min-h-[84px] py-3"><p className="text-sm text-ink-secondary">{copy.historyLink}</p><p className="mt-2 text-sm">{copy.historyUnavailable}</p></div>
            <div className="min-h-[84px] py-3"><p className="text-sm text-ink-secondary">{copy.status}</p>
              <div className="mt-2 space-y-2" aria-live="polite">
                {pausedLines.map((line) => <p key={line} className="text-sm font-semibold text-gold-ink">{line}</p>)}
                {statusKnown && pausedLines.length === 0 && <p className="text-sm font-semibold text-jade-ink">{copy.shopActive}</p>}
                {!statusKnown && <p className="text-sm">{pauses === null && message === null ? copy.loading : copy.statusUnknown}</p>}
              </div>
            </div>
          </div>
          <p className="mt-6 rounded-xl bg-card-surface p-4 text-sm text-ink-secondary">{copy.pauseNote}</p>
        </section>
      </div>
    </main>
  );
}
