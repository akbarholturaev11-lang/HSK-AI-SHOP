// Step 3.2. Operator access views: sign-in, passkey enrollment and A01.2
// (shop settings: access control, stop work, status). Presentational only;
// AdminApp owns the state. Layout follows the A01.2 board (1360 wide) and
// responsive-and-states.md §3: two columns from 1024 px, one column below.
import type { ReactNode } from "react";
import type { OwnerMe, PauseScope, PauseState } from "@hsk-ai-shop/shared";
import { Button } from "../../ui/Button";
import { BlockMessage, Card } from "../../ui/Card";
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
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-divider py-3 first:border-t-0 first:pt-0">
      <div className="min-w-0">
        <p className="text-sm font-medium text-ink">{label}</p>
        <div className="text-sm text-ink-secondary">{value}</div>
      </div>
      {action}
    </div>
  );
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
  pauses,
  busy,
  message,
  signingOut,
  onPause,
  onResume,
  onRetry,
  onSignOut,
}: {
  copy: Copy;
  me: OwnerMe;
  pauses: PauseState[] | null;
  busy: PauseScope | null;
  message: AccessMessage;
  signingOut: boolean;
  onPause: (scope: PauseScope) => void;
  onResume: (scope: PauseScope) => void;
  onRetry: () => void;
  onSignOut: () => void;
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

  return (
    <main className="mx-auto w-full max-w-[1360px] px-4 py-6 sm:px-8">
      <p className="whitespace-pre text-xs text-ink-secondary">{copy.breadcrumb}</p>
      <h1 className="mt-1 mb-6 text-2xl font-semibold text-ink">{copy.title}</h1>
      {message !== null && (
        <div className="mb-4">
          <BlockMessage
            text={messageText[message]}
            {...(message === "error" || message === "offline"
              ? { action: <Button onClick={onRetry}>{copy.retry}</Button> }
              : {})}
          />
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-6">
          <h2 className="sr-only">{copy.accessAndService}</h2>
          <Card title={copy.accessControl} labelledBy="access-control">
            <Row
              label={copy.owner}
              value={
                <>
                  {copy.verifiedAccount}
                  {me.display_name !== null && <> · {me.display_name}</>}
                </>
              }
            />
            <Row label={copy.agent} value={copy.agentScope} />
          </Card>
          <Card title={copy.stopWork} labelledBy="stop-work">
            {pauses === null && message === null && (
              <div aria-busy="true" aria-label={copy.loading} className="h-24 rounded-md bg-card-surface" />
            )}
            {pauses !== null &&
              SCOPES.map((scope) => {
                const p = byScope.get(scope);
                if (p === undefined) return null;
                return (
                  <Row
                    key={scope}
                    label={scopeLabel(scope)}
                    value={
                      <>
                        <StateBadge paused={p.active} copy={copy} />
                        {p.active && <p className="mt-1 text-xs">{copy.resumeHint}</p>}
                      </>
                    }
                    action={
                      p.active ? (
                        <Button pending={busy === scope} disabled={busy !== null} onClick={() => onResume(scope)}>
                          {copy.resume}
                        </Button>
                      ) : (
                        <Button pending={busy === scope} disabled={busy !== null} onClick={() => onPause(scope)}>
                          {copy.pause}
                        </Button>
                      )
                    }
                  />
                );
              })}
            <Row
              label={copy.signIn}
              value={copy.passkey}
              action={
                <Button pending={signingOut} onClick={onSignOut}>
                  {copy.signOut}
                </Button>
              }
            />
            <Row label={copy.financeStepUp} value={copy.required} />
          </Card>
        </div>
        <Card title={copy.status} labelledBy="shop-status">
          {pauses !== null && (
            <div className="flex flex-col gap-3">
              {pausedLines.length === 0 ? (
                <p className="text-sm font-medium text-jade-ink">{copy.shopActive}</p>
              ) : (
                pausedLines.map((line) => (
                  <p key={line} className="text-sm font-medium text-gold-ink">
                    {line}
                  </p>
                ))
              )}
              <p className="text-sm text-ink-secondary">{copy.pauseNote}</p>
            </div>
          )}
        </Card>
      </div>
    </main>
  );
}
