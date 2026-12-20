import { browserSupportsWebAuthn, startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { useEffect, useMemo, useRef, useState } from "react";
import { AdminApp, ENROLL_PATH, SETTINGS_PATH } from "./AdminApp";
import { createClient, newOperationKey } from "./access/api";
import { AdminRouteSkeleton, takeGrant } from "./access/entry";
import { buildPrivateRouteSeo, useSeoHead } from "../seo";
import { catalogAgentGrantSchema, type CatalogAgentGrant } from "@hsk-ai-shop/shared";
import { languageStorage } from "../locales";

const DEFAULT_ORIGIN = "https://shop.hskai.app";

export default function BrowserAdmin({ initialPath }: { initialPath: string }) {
  const [path, setPath] = useState(initialPath);
  const origin = typeof window === "undefined" ? DEFAULT_ORIGIN : window.location.origin;
  const adminSeo = useMemo(() => buildPrivateRouteSeo(origin, path, "tj"), [origin, path]);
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
    if (initialPath !== SETTINGS_PATH) return;
    const params = new URLSearchParams(window.location.hash.slice(1));
    if (!params.has("agent") || !params.has("pair")) return;
    const parsed = catalogAgentGrantSchema.safeParse({ name: params.get("agent"), digest: params.get("pair") });
    if (!parsed.success) return;
    setAgentGrant(parsed.data);
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }, [initialPath]);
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
  if (!enrollmentReady) return <AdminRouteSkeleton />;
  return (
    <AdminApp
      client={client}
      path={path}
      grant={grant}
      agentGrant={agentGrant}
      supported={browserSupportsWebAuthn()}
      storage={languageStorage()}
      navigate={navigate}
    />
  );
}
