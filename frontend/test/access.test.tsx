// Step 3.2 operator access: browser client, TJ/RU copy and A01.2 views.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import type { PauseState } from "@hsk-ai-shop/shared";
import { ApiError, createClient, newOperationKey, STEP_UP_HEADER, type Ceremonies } from "../src/admin/access/api";
import { COPY, initialLang } from "../src/admin/access/copy";
import { AccessView, EnrollView, SignInView } from "../src/admin/access/views";
import { AdminApp, ENROLL_PATH, SETTINGS_PATH, runEnroll, takeSessionLoad, type Screen } from "../src/admin/AdminApp";
import { takeGrant } from "../src/App";

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
  credentials: string | undefined;
}

function fakeFetch(responses: Array<{ status: number; json: unknown } | "network">) {
  const calls: Call[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    calls.push({
      url,
      method: init.method ?? "GET",
      headers: init.headers as Record<string, string>,
      body: init.body === undefined ? undefined : JSON.parse(init.body as string),
      credentials: init.credentials,
    });
    const next = responses.shift();
    if (next === undefined || next === "network") throw new TypeError("network");
    return new Response(JSON.stringify(next.json), { status: next.status });
  }) as unknown as typeof fetch;
  return { fn, calls };
}

const ceremonies: Ceremonies = {
  authenticate: async () => ({ id: "c", rawId: "c", type: "public-key", clientExtensionResults: {}, response: { clientDataJSON: "x", authenticatorData: "y", signature: "z" } }),
  register: async () => ({ id: "c", rawId: "c", type: "public-key", clientExtensionResults: {}, response: { clientDataJSON: "x", attestationObject: "y" } }),
};

const paused: PauseState = { scope: "new_orders", active: true, revision: 2, reason: null, changed_at: "2026-12-18T06:00:00.000Z" };
const running: PauseState = { scope: "automation", active: false, revision: 1, reason: null, changed_at: null };

describe("3.2 access client", () => {
  it("signs in with options, the passkey prompt and verify, same-origin only", async () => {
    const f = fakeFetch([
      { status: 200, json: { public_key: { challenge: "abc" } } },
      { status: 200, json: { expires_at: "2026-12-18T14:00:00.000Z" } },
    ]);
    await createClient({ fetch: f.fn, ceremonies, newKey: () => "k".repeat(20) }).signIn();
    expect(f.calls.map((c) => c.url)).toEqual(["/api/v1/operator-auth/login/options", "/api/v1/operator-auth/login/verify"]);
    expect(f.calls.every((c) => c.credentials === "same-origin" && c.method === "POST")).toBe(true);
    expect(f.calls[0]?.body).toEqual({});
    expect(Object.keys(f.calls[1]?.body as object)).toEqual(["response"]);
  });

  it("pauses immediately with an operation key and no step-up", async () => {
    const f = fakeFetch([{ status: 200, json: { ...running, active: true, revision: 2 } }]);
    const state = await createClient({ fetch: f.fn, ceremonies, newKey: () => "a".repeat(20) }).setPause("automation", true, 1);
    expect(state.active).toBe(true);
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]?.headers["Idempotency-Key"]).toBe("a".repeat(20));
    expect(f.calls[0]?.headers[STEP_UP_HEADER]).toBeUndefined();
  });

  it("resumes only with a step-up receipt bound to the same body", async () => {
    const f = fakeFetch([
      { status: 200, json: { public_key: { challenge: "s" } } },
      { status: 200, json: { receipt_id: "r1", expires_at: "x" } },
      { status: 200, json: { ...paused, active: false, revision: 3 } },
    ]);
    await createClient({ fetch: f.fn, ceremonies, newKey: () => "b".repeat(20) }).setPause("new_orders", false, 2);
    const [options, , write] = f.calls;
    expect(options?.body).toEqual({ action: "shop.set_pause", resource_id: "new_orders", body: write?.body });
    expect(write?.url).toBe("/api/v1/owner/pauses/new_orders");
    expect(write?.headers[STEP_UP_HEADER]).toBe("r1");
    expect(write?.headers["Idempotency-Key"]).toBe("b".repeat(20));
  });

  it("binds the exact named MCP request to Passkey and retries a lost acknowledgement without a second prompt", async () => {
    const expiresAt = "2026-12-21T10:00:00.000Z";
    const response = { id: "cc8ce6cd-a5fe-40e7-a478-33596a05e479", name: "bro-shop", expires_at: expiresAt };
    const f = fakeFetch([
      { status: 200, json: { public_key: { challenge: "s" } } },
      { status: 200, json: { receipt_id: "grant-receipt", expires_at: expiresAt } },
      "network",
      { status: 200, json: response },
    ]);
    const client = createClient({ fetch: f.fn, ceremonies, newKey: () => "b".repeat(20) });
    const input = { name: "bro-shop", digest: "a".repeat(64) };
    expect(await client.grantCatalogAgent(input)).toEqual(response);
    expect(f.calls[0]?.body).toEqual({
      action: "credential.grant_catalog", resource_id: input.name,
      body: { purpose: "guarded_create", operation_key: "b".repeat(20), body: input },
    });
    expect(f.calls[2]?.url).toBe("/api/v1/owner/agent-access/catalog");
    expect(f.calls[2]?.headers[STEP_UP_HEADER]).toBe("grant-receipt");
    expect(f.calls[3]).toEqual(f.calls[2]);
  });

  it("turns error envelopes and lost connections into typed failures", async () => {
    const f = fakeFetch([{ status: 409, json: { error: { code: "revision_conflict" } } }, "network"]);
    const client = createClient({ fetch: f.fn, ceremonies, newKey: () => "c".repeat(20) });
    await expect(client.setPause("automation", true, 1)).rejects.toMatchObject({ code: "revision_conflict", status: 409 });
    await expect(client.pauses()).rejects.toMatchObject({ code: "network" });
  });

  it("reports a cancelled passkey prompt without calling verify", async () => {
    const f = fakeFetch([{ status: 200, json: { public_key: { challenge: "abc" } } }]);
    const cancel: Ceremonies = { ...ceremonies, authenticate: async () => Promise.reject(new Error("NotAllowedError")) };
    const err = await createClient({ fetch: f.fn, ceremonies: cancel, newKey: () => "d".repeat(20) }).signIn().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe("ceremony_cancelled");
    expect(f.calls).toHaveLength(1);
  });

  it("rejects responses with unexpected fields", async () => {
    const f = fakeFetch([{ status: 200, json: { display_name: "A", session_expires_at: "x", token: "leak" } }]);
    await expect(createClient({ fetch: f.fn, ceremonies, newKey: () => "e".repeat(20) }).me()).rejects.toMatchObject({ code: "bad_response" });
  });

  it("makes operation keys the server accepts", () => {
    const key = newOperationKey();
    expect(key).toMatch(/^[A-Za-z0-9_-]{16,128}$/);
    expect(newOperationKey()).not.toBe(key);
  });
});

describe("3.2 TJ/RU copy", () => {
  it("has every string in both languages", () => {
    expect(Object.keys(COPY.ru).sort()).toEqual(Object.keys(COPY.tj).sort());
    for (const lang of ["tj", "ru"] as const) {
      for (const [k, v] of Object.entries(COPY[lang])) expect(v.trim(), `${lang}.${k}`).not.toBe("");
    }
  });

  it("contains no Uzbek letters", () => {
    const all = JSON.stringify(COPY);
    expect(all).not.toMatch(/[ўЎʻʼ]/);
  });

  it("starts in TJ and keeps a saved RU choice", () => {
    expect(initialLang(undefined)).toBe("tj");
    expect(initialLang({ getItem: () => "ru" })).toBe("ru");
    expect(initialLang({ getItem: () => "uz" })).toBe("tj");
  });
});

describe("3.2 operator views", () => {
  const me = { display_name: "Akbar", session_expires_at: "x" };
  const noop = () => undefined;

  it("A01.2 shows a paused scope with resume and its step-up hint", () => {
    const html = renderToString(
      <AccessView copy={COPY.tj} me={me} pauses={[running, paused]} busy={null} message={null} signingOut={false}
        onPause={noop} onResume={noop} onRetry={noop} onSignOut={noop} />,
    );
    expect(html).toContain(COPY.tj.title);
    expect(html).toContain(COPY.tj.resume);
    expect(html).toContain(COPY.tj.resumeHint);
    expect(html).toContain(COPY.tj.pausedNewOrders);
    expect(html).not.toContain(COPY.tj.shopActive);
    expect(html).toContain(COPY.tj.pauseNote);
  });

  it("A01.2 in RU says the shop works when nothing is paused", () => {
    const html = renderToString(
      <AccessView copy={COPY.ru} me={me} pauses={[running, { ...paused, active: false }]} busy={null} message={null}
        signingOut={false} onPause={noop} onResume={noop} onRetry={noop} onSignOut={noop} />,
    );
    expect(html).toContain(COPY.ru.shopActive);
    expect(html).not.toContain(COPY.ru.resume);
    expect(html).toContain(COPY.ru.agentScope);
  });

  it("does not claim the shop is active when one pause scope is missing", () => {
    const html = renderToString(<AccessView copy={COPY.ru} me={me} pauses={[running]} busy={null} message={null}
      signingOut={false} onPause={noop} onResume={noop} onRetry={noop} onSignOut={noop} />);
    expect(html).toContain(COPY.ru.statusUnknown);
    expect(html).not.toContain(COPY.ru.shopActive);
    expect(html).toContain('href="/admin/finance-settings"');
    expect(html).not.toContain('href="/admin/alerts"'); // Notifications use the one shared header destination.
  });

  it("a pending change blocks both pause buttons and keeps the label", () => {
    const html = renderToString(
      <AccessView copy={COPY.tj} me={me} pauses={[running, paused]} busy="automation" message={null} signingOut={false}
        onPause={noop} onResume={noop} onRetry={noop} onSignOut={noop} />,
    );
    expect(html).toContain('aria-busy="true"');
    expect((html.match(/disabled=""/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });

  it("a server error offers Retry; a conflict does not", () => {
    const props = { copy: COPY.tj, me, pauses: [running], busy: null, signingOut: false, onPause: noop, onResume: noop, onRetry: noop, onSignOut: noop };
    expect(renderToString(<AccessView {...props} message="error" />)).toContain(COPY.tj.retry);
    const conflict = renderToString(<AccessView {...props} message="revision_conflict" />);
    expect(conflict).toContain(COPY.tj.revisionConflict);
    expect(conflict).not.toContain(COPY.tj.retry);
  });

  it("sign-in explains an ended session and an unsupported browser", () => {
    const html = renderToString(<SignInView copy={COPY.tj} notice="session_ended" pending={false} supported={false} onSignIn={noop} />);
    expect(html).toContain(COPY.tj.sessionEnded);
    expect(html).toContain(COPY.tj.unsupported);
  });

  it("an enrollment link without a valid grant shows no action", () => {
    const html = renderToString(<EnrollView copy={COPY.ru} state="invalid" supported onEnroll={noop} />);
    expect(html).toContain(COPY.ru.enrollInvalid);
    expect(html).not.toContain(COPY.ru.enrollAction);
  });

  it("the operator area opens on a loading state, never on admin data", () => {
    const client = createClient({ fetch: fakeFetch([]).fn, ceremonies, newKey: () => "f".repeat(20) });
    const html = renderToString(<AdminApp client={client} path="/admin/settings" grant={null} supported navigate={noop} />);
    expect(html).toContain('aria-busy="true"');
    expect(html).not.toContain(COPY.tj.accessControl);
  });
});

describe("3.2 after enrollment", () => {
  const noop = () => undefined;
  it("moves to /admin/settings, shows the enrolled notice and makes no /owner/me call", async () => {
    // Enrollment on /admin/enroll: the client posts the two ceremony calls.
    const f = fakeFetch([
      { status: 200, json: { public_key: { challenge: "abc" } } },
      { status: 200, json: { enrolled: true } },
    ]);
    const client = createClient({ fetch: f.fn, ceremonies, newKey: () => "e".repeat(20) });
    const screens: Screen[] = [];
    const paths: string[] = [];
    const skipNextLoad = { current: false };
    expect(takeSessionLoad(true, skipNextLoad)).toBe(false);
    await runEnroll(client, "hskg_abcdefghijklmnop", {
      navigate: (p) => paths.push(p),
      setScreen: (s) => screens.push(s),
      skipNextLoad,
    });
    expect(paths).toEqual([SETTINGS_PATH]);
    const last = screens.at(-1);
    expect(last).toEqual({ kind: "signin", notice: "enrolled", pending: false });
    // The path change to /admin/settings does not load the session, so the
    // notice is not replaced by "loading" and no /owner/me request is sent.
    expect(takeSessionLoad(false, skipNextLoad)).toBe(false);
    expect(f.calls.map((c) => c.url)).toEqual([
      "/api/v1/operator-auth/enroll/options",
      "/api/v1/operator-auth/enroll/verify",
    ]);
    expect(f.calls.some((c) => c.url.endsWith("/owner/me"))).toBe(false);
    // Only that one move is skipped; a later path change loads as usual.
    expect(takeSessionLoad(false, skipNextLoad)).toBe(true);
    if (last?.kind !== "signin") throw new Error("expected sign-in screen");
    const html = renderToString(<SignInView copy={COPY.tj} notice={last.notice} pending={last.pending} supported onSignIn={noop} />);
    expect(html).toContain(COPY.tj.enrollDone);
    expect(ENROLL_PATH).not.toBe(SETTINGS_PATH);
  });

  it("a failed enrollment stays on the enroll page and sets no skip", async () => {
    const f = fakeFetch([{ status: 401, json: { error: { code: "unauthorized", request_id: "r" } } }]);
    const client = createClient({ fetch: f.fn, ceremonies, newKey: () => "e".repeat(20) });
    const screens: Screen[] = [];
    const skipNextLoad = { current: false };
    await runEnroll(client, "hskg_abcdefghijklmnop", { navigate: () => undefined, setScreen: (s) => screens.push(s), skipNextLoad });
    expect(screens.at(-1)).toEqual({ kind: "enroll", state: "invalid" });
    expect(skipNextLoad.current).toBe(false);
  });
});

describe("3.2 enrollment link", () => {
  it("reads the grant once and strips it from the address", () => {
    const replaced: string[] = [];
    const grant = takeGrant({ hash: "#grant=hskg_abcdefghijklmnop" }, (u) => replaced.push(u), "/admin/enroll");
    expect(grant).toBe("hskg_abcdefghijklmnop");
    expect(replaced).toEqual(["/admin/enroll"]);
    expect(takeGrant({ hash: "#grant=<script>" }, () => undefined, "/admin/enroll")).toBeNull();
  });
});

describe("3.2 palette", () => {
  it("frontend sources use only the approved token colors", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(tsx?|css)$/.test(name)) files.push(p);
      }
    };
    walk(join(__dirname, "../src"));
    const adminStyles = join(__dirname, "../src/admin/admin.css");
    // The Penpot Admin PWA theme is usable only inside the signed-in Shop
    // operator shell. Do not add its colors to the storefront allowlist.
    const adminColors = ["#070e1b", "#1a2a47", "#fff", "#245bd6", "#0b1424", "#111c30", "#16233a", "#24334c",
      "#edf2fc", "#aab6cc", "#83adff", "#f0b45b", "#392c1e", "#67deb8", "#12342f", "#1b2d52"];
    const tailwindDefault = /\b(?:bg|text|border|ring|outline|fill|stroke)-(?:white|black|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue-\d|indigo|violet|purple|fuchsia|pink|rose)\b/;
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toMatch(tailwindDefault);
      if (f.endsWith(".css")) {
        const hexes = src.match(/#[0-9a-f]{6}\b/gi) ?? [];
        const allowed = ["#211d17", "#665d50", "#ffffff", "#b23530", "#fbf6ed", "#175b3a", "#725000", "#eae0cc", "#fdebe7", "#e3f4ea", "#faf0d3", "#2e86c1", "#e8f2fa", "#fdf9f0"];
        if (f === adminStyles) {
          const adminHexes = src.match(/#[0-9a-f]{3,8}\b/gi) ?? [];
          expect(adminHexes).toContain("#0b1424");
          for (const h of adminHexes) expect(adminColors, `${f} ${h}`).toContain(h.toLowerCase());
          const selectors = [...src.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/(?:^|[{}])\s*([^{}]+?)\s*(?=\{)/g)];
          expect(selectors.length).toBeGreaterThan(0);
          for (const [, selector] of selectors) {
            const scope = selector?.trim() ?? "";
            if (["@media (width < 64rem)", "@media (width >= 64rem)"].includes(scope)) continue;
            // Ignore :is() and :not() selector lists, but check every top-level
            // selector in a comma-separated rule for the operator ancestor.
            let depth = 0;
            const topLevel = [...scope].filter((character) => {
              if (character === "(") depth++;
              if (character === ")") depth--;
              return depth === 0 && character !== ")";
            }).join("");
            for (const part of topLevel.split(",")) {
              expect(part.trim(), f).toMatch(/^\.shop-admin(?:\s+(?![+~])[\s\S]+)?$/);
            }
          }
        } else {
          for (const h of hexes) expect(allowed, `${f} ${h}`).toContain(h.toLowerCase());
        }
      }
    }
  });
});
