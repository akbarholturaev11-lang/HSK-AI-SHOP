import { ownerQueueRecordRef } from "./queue-record";
// Step 3.2. Operator area. /admin/enroll#grant=… adds a passkey from a
// single-use link made by `npm run operator:grant`; every other /admin path
// needs a signed-in owner session. A01.1 is the overview; A01.2 retains the
// existing protected access and step-up settings.
import { useCallback, useEffect, useRef, useState, type Ref } from "react";
import type { CatalogAgentGrant, OwnerMe, PauseScope, PauseState } from "@hsk-ai-shop/shared";
import { Button } from "../ui/Button";
import { BlockMessage } from "../ui/Card";
import { AdminOverviewScreen } from "./AdminOverview";
import "./admin.css";
import type { AdminOrderView } from "./AdminOrdersWorkspace";
import type { DemandPeriod } from "./demand/demandRead";
import { ApiError, OWNER_SESSION_INVALID_EVENT, type AccessClient } from "./access/api";
import { AgentAccessRow } from "./access/AgentAccessRow";
import { CheckoutTermsPanel } from "./access/CheckoutTermsPanel";
import { ADMIN_ACCESS_UZ, initialLang } from "./access/copy";
import {
  AccessView,
  EnrollView,
  SignInView,
  type AccessMessage,
  type EnrollState,
  type SignInNotice,
} from "./access/views";
import {
  AdminBackButton,
  ShopAdminHeader,
  AdminSectionNav,
  AdminSectionSubNav,
  AdminSectionWorkspace,
  isKnownAdminSectionPath,
  resolveAdminSection,
} from "./sections";

export { ADMIN_SECTIONS, isKnownAdminSectionPath, resolveAdminSection } from "./sections";

export const SETTINGS_PATH = "/admin/settings";
export const ENROLL_PATH = "/admin/enroll";

export type Screen =
  | { kind: "loading" }
  | { kind: "load_error" }
  | { kind: "signin"; notice: SignInNotice; pending: boolean }
  | { kind: "enroll"; state: EnrollState }
  | { kind: "access"; me: OwnerMe };

export interface AdminAppProps {
  client: AccessClient;
  path: string;
  grant: string | null;
  agentGrant?: CatalogAgentGrant | null;
  supported: boolean;
  storage?: Storage | undefined;
  navigate: (path: string) => void;
  bodyRef?: Ref<HTMLDivElement>;
  onSessionState?: (expiration: string | null) => void;
  onBack?: () => boolean;
}

function codeOf(e: unknown): string {
  return e instanceof ApiError ? e.code : "network";
}

// After a passkey is added, the enroll page moves to /admin/settings and
// shows "key created, now sign in". The move changes the path, which would
// normally load the session; that load would fail with 401 (there is no
// session yet), flash the loading state and erase the notice. The flag set
// here makes the next path change skip that one load.
export async function runEnroll(
  client: Pick<AccessClient, "enroll">,
  grant: string,
  deps: { navigate: (path: string) => void; setScreen: (s: Screen) => void; skipNextLoad: { current: boolean } },
): Promise<void> {
  deps.setScreen({ kind: "enroll", state: "pending" });
  try {
    await client.enroll(grant);
    deps.skipNextLoad.current = true;
    deps.navigate(SETTINGS_PATH);
    deps.setScreen({ kind: "signin", notice: "enrolled", pending: false });
  } catch (e) {
    deps.setScreen({ kind: "enroll", state: codeOf(e) === "unauthorized" ? "invalid" : "failed" });
  }
}

// Whether a path change should load the session. Consumes the flag that
// runEnroll sets, so only the one move right after enrollment is skipped.
export function takeSessionLoad(enrolling: boolean, skipNextLoad: { current: boolean }): boolean {
  if (enrolling) return false;
  if (skipNextLoad.current) {
    skipNextLoad.current = false;
    return false;
  }
  return true;
}

export function AdminApp({ client, path, grant, agentGrant = null, supported, storage, navigate, bodyRef, onSessionState, onBack }: AdminAppProps) {
  const [lang] = useState(() => initialLang(storage));
  const copy = ADMIN_ACCESS_UZ;
  const enrolling = path === ENROLL_PATH;
  const [screen, setScreen] = useState<Screen>(
    enrolling ? { kind: "enroll", state: grant === null ? "invalid" : "ready" } : { kind: "loading" },
  );
  const [pauses, setPauses] = useState<PauseState[] | null>(null);
  const [busy, setBusy] = useState<PauseScope | null>(null);
  const [message, setMessage] = useState<AccessMessage>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [showAgentDetails, setShowAgentDetails] = useState(false);
  const [demandPeriod, setDemandPeriod] = useState<DemandPeriod>("week");
  const [orderView, setOrderView] = useState<AdminOrderView>({ tab: "queue", query: "" });
  // The last failed pause change, retried with the same operation key.
  const pending = useRef<{ scope: PauseScope; active: boolean; revision: number; key: string } | null>(null);
  const skipNextLoad = useRef(false);

  useEffect(() => {
    if (typeof document !== "undefined") document.documentElement.lang = copy.htmlLang;
  }, [copy.htmlLang]);
  useEffect(() => {
    onSessionState?.(screen.kind === "access" ? screen.me.session_expires_at : null);
  }, [onSessionState, screen]);

  const sessionEnded = useCallback(() => {
    setPauses(null);
    setOrderView({ tab: "queue", query: "" });
    setDemandPeriod("week");
    setShowAgentDetails(false);
    setScreen({ kind: "signin", notice: "session_ended", pending: false });
  }, []);

  useEffect(() => {
    window.addEventListener(OWNER_SESSION_INVALID_EVENT, sessionEnded);
    return () => window.removeEventListener(OWNER_SESSION_INVALID_EVENT, sessionEnded);
  }, [sessionEnded]);

  const loadPauses = useCallback(async () => {
    try {
      setPauses(await client.pauses());
      setMessage(null);
    } catch (e) {
      const code = codeOf(e);
      if (code === "unauthorized") sessionEnded();
      else setMessage(code === "forbidden" ? "no_permission" : code === "network" ? "offline" : "error");
    }
  }, [client, sessionEnded]);

  const loadSession = useCallback(async () => {
    setScreen({ kind: "loading" });
    try {
      const me = await client.me();
      setScreen({ kind: "access", me });
    } catch (e) {
      const code = codeOf(e);
      if (code === "unauthorized" || code === "forbidden") setScreen({ kind: "signin", notice: null, pending: false });
      else setScreen({ kind: "load_error" });
    }
  }, [client]);

  const activeSection = resolveAdminSection(path);
  const sessionLoaded = useRef(false);

  useEffect(() => {
    if (!enrolling && !isKnownAdminSectionPath(path)) {
      navigate(SETTINGS_PATH);
    }
  }, [enrolling, path, navigate]);

  useEffect(() => {
    if (enrolling) {
      sessionLoaded.current = false;
      return;
    }
    if (sessionLoaded.current) return;
    if (!takeSessionLoad(enrolling, skipNextLoad)) return;
    sessionLoaded.current = true;
    void loadSession();
  }, [enrolling, loadSession]);

  useEffect(() => {
    if (screen.kind === "access" && activeSection.id === "settings") void loadPauses();
  }, [activeSection.id, loadPauses, screen.kind]);

  const signIn = async () => {
    setScreen({ kind: "signin", notice: null, pending: true });
    try {
      await client.signIn();
      await loadSession();
    } catch {
      setScreen({ kind: "signin", notice: "failed", pending: false });
    }
  };

  const enroll = async () => {
    if (grant === null) return;
    await runEnroll(client, grant, { navigate, setScreen, skipNextLoad });
  };

  const change = async (attempt: { scope: PauseScope; active: boolean; revision: number; key: string }) => {
    pending.current = attempt;
    setBusy(attempt.scope);
    setMessage(null);
    try {
      const next = await client.setPause(attempt.scope, attempt.active, attempt.revision, attempt.key);
      setPauses((prev) => (prev ?? []).map((p) => (p.scope === next.scope ? next : p)));
      pending.current = null;
    } catch (e) {
      const code = codeOf(e);
      if (code === "unauthorized") {
        pending.current = null;
        sessionEnded();
      } else if (code === "revision_conflict" || code === "operation_key_reused") {
        pending.current = null;
        await loadPauses();
        setMessage("revision_conflict");
      } else if (code === "step_up_required" || code === "ceremony_cancelled") {
        pending.current = null;
        setMessage("step_up_failed");
      } else if (code === "forbidden") {
        pending.current = null;
        setMessage("no_permission");
      } else {
        setMessage(code === "network" ? "offline" : "error");
      }
    } finally {
      setBusy(null);
    }
  };

  const startChange = (scope: PauseScope, active: boolean) => {
    const current = pauses?.find((p) => p.scope === scope);
    if (current === undefined) return;
    void change({ scope, active, revision: current.revision, key: client.newKey() });
  };

  const retry = () => {
    if (pending.current !== null) void change(pending.current);
    else void loadPauses();
  };

  const signOut = async () => {
    setSigningOut(true);
    try {
      await client.signOut();
    } catch {
      // The cookie may already be gone; the session is ended either way.
    }
    setSigningOut(false);
    setPauses(null);
    setOrderView({ tab: "queue", query: "" });
    setDemandPeriod("week");
    setShowAgentDetails(false);
    setScreen({ kind: "signin", notice: null, pending: false });
  };

  return (
    <div className="shop-admin min-h-dvh bg-paper font-sans text-ink" data-testid="admin">
      <ShopAdminHeader {...(screen.kind === "access" ? { activeId: activeSection.id, navigate } : {})} />
      {screen.kind === "loading" && (
        <main aria-busy="true" aria-label={copy.loading} className="mx-auto max-w-[1360px] px-4 py-6 sm:px-8">
          <div className="h-8 w-64 rounded-md bg-card-surface" />
        </main>
      )}
      {screen.kind === "load_error" && (
        <main className="mx-auto max-w-[560px] px-4 py-12">
          <BlockMessage text={copy.blockError} action={<Button onClick={() => void loadSession()}>{copy.retry}</Button>} />
        </main>
      )}
      {screen.kind === "signin" && (
        <SignInView
          copy={copy}
          notice={screen.notice}
          pending={screen.pending}
          supported={supported}
          onSignIn={() => void signIn()}
        />
      )}
      {screen.kind === "enroll" && (
        <EnrollView copy={copy} state={screen.state} supported={supported} onEnroll={() => void enroll()} />
      )}
      {screen.kind === "access" && (
        <div className="shop-admin-frame mx-auto max-w-[1600px] bg-paper lg:grid lg:grid-cols-[222px_minmax(0,1fr)]">
          <AdminSectionNav activeId={activeSection.id} navigate={navigate} />
          <div className="shop-admin-body min-w-0" ref={bodyRef}>
            {onBack && <div className="px-4 pt-2 sm:px-8"><AdminBackButton onBack={onBack} /></div>}
            {activeSection.id !== "carriers" && activeSection.id !== "batches" && activeSection.id !== "catalog-jobs" && activeSection.id !== "products" && activeSection.id !== "marketplace" && activeSection.id !== "product-codes" && activeSection.id !== "media" && activeSection.id !== "intake" && activeSection.id !== "finance" && activeSection.id !== "quotes" && activeSection.id !== "purchase" && activeSection.id !== "returns" && activeSection.id !== "alerts" && activeSection.id !== "finance-settings" && activeSection.id !== "demand" && activeSection.id !== "recommendation-rules" && activeSection.id !== "payments" && activeSection.id !== "refunds" && <AdminSectionSubNav activeId={activeSection.id} navigate={navigate} />}
            {activeSection.id === "overview" ? (
              <AdminOverviewScreen lang={lang} uzbek client={client} navigate={navigate} onSessionEnded={sessionEnded} />
            ) : activeSection.id === "settings" ? (
              <AccessView
                copy={copy}
                me={screen.me}
                agentAccess={<><AgentAccessRow client={client} lang={lang} pendingGrant={agentGrant} uzbek /><a className="block py-3 text-sm font-semibold text-cinnabar-dark underline" href="/api/v1/mcp-oauth/manage">ChatGPT, Claude ва Antigravity уланишлари</a></>}
                presentationSettings={<label className="flex min-h-11 items-center gap-3">
                  <input type="checkbox" checked={showAgentDetails} onChange={(event) => setShowAgentDetails(event.target.checked)} />
                  Агент вазифаларида техник маълумотларни кўрсатиш
                </label>}
                checkoutTerms={<CheckoutTermsPanel client={client} />}
                pauses={pauses}
                busy={busy}
                message={message}
                signingOut={signingOut}
                navigate={navigate}
                onPause={(s) => startChange(s, true)}
                onResume={(s) => startChange(s, false)}
                onRetry={retry}
                onSignOut={() => void signOut()}
              />
            ) : (
              <AdminSectionWorkspace sectionId={activeSection.id} accessClient={client} lang={lang} navigate={navigate} recordRef={ownerQueueRecordRef(path)} showAgentDetails={showAgentDetails} orderView={orderView} onOrderView={setOrderView} demandPeriod={demandPeriod} onDemandPeriod={setDemandPeriod} hasContextBack={Boolean(onBack)} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
