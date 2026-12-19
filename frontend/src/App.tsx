// Step 2.1 shell; step 3.2 adds the operator area under /admin. Customer
// screens arrive with their own tasks.
import { API_VERSION } from "@hsk-ai-shop/shared";
import { browserSupportsWebAuthn, startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { useMemo, useState } from "react";
import { AdminApp, ENROLL_PATH } from "./admin/AdminApp";
import { createClient, newOperationKey } from "./admin/access/api";

// Reads the enrollment grant from the fragment once and removes it from the
// address bar, so the single-use link does not stay in history.
export function takeGrant(loc: { hash: string }, replace: (url: string) => void, path: string): string | null {
  const m = /^#grant=([A-Za-z0-9_-]{10,200})$/.exec(loc.hash);
  if (loc.hash !== "") replace(path);
  return m?.[1] ?? null;
}

function BrowserAdmin({ initialPath }: { initialPath: string }) {
  const [path, setPath] = useState(initialPath);
  const [grant] = useState(() =>
    initialPath === ENROLL_PATH ? takeGrant(window.location, (u) => window.history.replaceState(null, "", u), initialPath) : null,
  );
  const client = useMemo(
    () =>
      createClient({
        fetch: window.fetch.bind(window),
        newKey: newOperationKey,
        ceremonies: {
          authenticate: (optionsJSON) => startAuthentication({ optionsJSON }),
          register: (optionsJSON) => startRegistration({ optionsJSON }),
        },
      }),
    [],
  );
  const navigate = useMemo(
    () => (p: string) => {
      window.history.replaceState(null, "", p);
      setPath(p);
    },
    [],
  );
  return (
    <AdminApp
      client={client}
      path={path}
      grant={grant}
      supported={browserSupportsWebAuthn()}
      storage={window.localStorage}
      navigate={navigate}
    />
  );
}

export function App({ path = typeof window === "undefined" ? "/" : window.location.pathname }: { path?: string }) {
  if (path === "/admin" || path.startsWith("/admin/")) return <BrowserAdmin initialPath={path} />;
  return <main className="min-h-dvh bg-paper-raised" data-testid="app-shell" data-api={API_VERSION} />;
}
