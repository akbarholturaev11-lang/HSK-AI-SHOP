import { browserSupportsWebAuthn, startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AdminApp, ENROLL_PATH, SETTINGS_PATH } from "./AdminApp";
import { createClient, newOperationKey } from "./access/api";
import { AdminRouteSkeleton, takeGrant } from "./access/entry";
import { buildPrivateRouteSeo, useSeoHead } from "../seo";
import { catalogAgentGrantSchema, type CatalogAgentGrant } from "@hsk-ai-shop/shared";
import { languageStorage } from "../locales";
import { useAdminHistory } from "./navigation/history";
import { useAdminBackGesture } from "./navigation/gesture";

const DEFAULT_ORIGIN = "https://shop.hskai.app";

export default function BrowserAdmin({ initialPath }: { initialPath: string }) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const locateBody = useCallback(() => bodyRef.current, []);
  const routes = useAdminHistory(initialPath, locateBody);
  const path = routes.view.path;
  useAdminBackGesture({ path: `${path}:${routes.view.serial}`, active: routes.canGoBack, locateBody, previous: routes.previousFrame, onBack: routes.back });
  const origin = typeof window === "undefined" ? DEFAULT_ORIGIN : window.location.origin;
  const adminSeo = useMemo(() => ({ ...buildPrivateRouteSeo(origin, path.split("?")[0] ?? path, "tj"), htmlLang: "uz-Cyrl" as const }), [origin, path]);
  useSeoHead(adminSeo);

  const [agentGrant, setAgentGrant] = useState<CatalogAgentGrant | null>(null);
  const [grant, setGrant] = useState<string | null>(null);
  const [enrollmentReady, setEnrollmentReady] = useState(initialPath !== ENROLL_PATH);
  const handled = useRef(false);
  useEffect(() => {
    if (initialPath !== ENROLL_PATH || handled.current) return;
    handled.current = true;
    setGrant(takeGrant(window.location, (u) => window.history.replaceState(null, "", u), initialPath));
    setEnrollmentReady(true);
  }, [initialPath]);
  useEffect(() => {
    // Also when the link is pasted into a tab that already shows the settings:
    // then only the fragment changes and the page is not loaded again.
    const read = () => {
      if (window.location.pathname !== SETTINGS_PATH) return;
      const params = new URLSearchParams(window.location.hash.slice(1));
      if (!params.has("agent") || !params.has("pair")) return;
      const parsed = catalogAgentGrantSchema.safeParse({ name: params.get("agent"), digest: params.get("pair") });
      if (!parsed.success) return;
      setAgentGrant(parsed.data);
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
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
  if (!enrollmentReady) return <AdminRouteSkeleton />;
  return (
    <AdminApp
      client={client}
      path={path}
      grant={grant}
      agentGrant={agentGrant}
      supported={browserSupportsWebAuthn()}
      storage={languageStorage()}
      navigate={routes.navigate}
      bodyRef={bodyRef}
      onSessionState={routes.setAuthorization}
      {...(routes.canGoBack ? { onBack: routes.back } : {})}
    />
  );
}
