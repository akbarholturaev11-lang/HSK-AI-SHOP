import { browserSupportsWebAuthn, startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { useEffect, useMemo, useRef, useState } from "react";
import { AdminApp, ENROLL_PATH } from "./AdminApp";
import { createClient, newOperationKey } from "./access/api";
import { AdminRouteSkeleton, takeGrant } from "./access/entry";
import { buildPrivateRouteSeo, useSeoHead } from "../seo";
import { languageStorage } from "../locales";

const DEFAULT_ORIGIN = "https://shop.hskai.app";

export default function BrowserAdmin({ initialPath }: { initialPath: string }) {
  const [path, setPath] = useState(initialPath);
  const origin = typeof window === "undefined" ? DEFAULT_ORIGIN : window.location.origin;
  const adminSeo = useMemo(() => buildPrivateRouteSeo(origin, path, "tj"), [origin, path]);
  useSeoHead(adminSeo);

  const [grant, setGrant] = useState<string | null>(null);
  const [enrollmentReady, setEnrollmentReady] = useState(initialPath !== ENROLL_PATH);
  const handled = useRef(false);
  useEffect(() => {
    if (initialPath !== ENROLL_PATH || handled.current) return;
    handled.current = true;
    setGrant(takeGrant(window.location, (u) => window.history.replaceState(null, "", u), initialPath));
    setEnrollmentReady(true);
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
      supported={browserSupportsWebAuthn()}
      storage={languageStorage()}
      navigate={navigate}
    />
  );
}
