import { useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { withCustomerReadDeadline } from "../customerRead";

export interface FavoriteProduct { slug: string; product_id: string }
const base = "/api/v1/customer/favorites";
const slugSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{1,79}$/);
const idSchema = z.string().regex(/^fav_[A-Za-z0-9_-]{1,96}$/);
const marksSchema = z.object({ saved: z.array(z.object({ slug: slugSchema, id: idSchema })).max(48) });
const savedSchema = z.object({ saved: z.literal(true), id: idSchema });
const removedSchema = z.object({ removed: z.boolean() });
const readOptions = { credentials: "same-origin", cache: "no-store" } as const;
// The buyer never waits for a write, so it may take its time on a slow
// connection, and it survives leaving the page.
const writeOptions = { ...readOptions, keepalive: true } as const;
const WRITE_MS = 20_000;

export async function removeSavedFavorite(id: string, signal: AbortSignal): Promise<void> {
  await withCustomerReadDeadline(signal, async (inner) => {
    const response = await fetch(`${base}/${encodeURIComponent(idSchema.parse(id))}`, { ...writeOptions, signal: inner, method: "DELETE" });
    if (!response.ok) throw new Error("favorite_unconfirmed");
    removedSchema.parse(await response.json());
  }, WRITE_MS);
}

async function writeFavorite(slug: string, saved: boolean, signal: AbortSignal): Promise<string | null> {
  return withCustomerReadDeadline(signal, async (inner) => {
    const res = await fetch(`${base}/products/${encodeURIComponent(slug)}`, { ...writeOptions, method: saved ? "PUT" : "DELETE", signal: inner });
    if (!res.ok) throw new Error("favorite_unconfirmed");
    if (saved) return savedSchema.parse(await res.json()).id;
    removedSchema.parse(await res.json());
    return null;
  }, WRITE_MS);
}

// The heart answers the finger, the server hears about it afterwards. One
// write at a time per product: taps made meanwhile only change the wish, and
// the newest wish is sent when the running write ends.
export function favoriteWriter(
  send: (slug: string, saved: boolean) => Promise<string | null>,
  on: { show: (slug: string, saved: boolean) => void; confirm: (slug: string, id: string | null) => void; fail: (slug: string) => void },
) {
  const wishes = new Map<string, boolean>();
  return {
    busy: (slug: string) => wishes.has(slug),
    async want(slug: string, saved: boolean): Promise<void> {
      const running = wishes.has(slug);
      wishes.set(slug, saved);
      on.show(slug, saved);
      if (running) return;
      try {
        for (let sent: boolean | undefined; sent !== wishes.get(slug);) {
          sent = wishes.get(slug) === true;
          on.confirm(slug, await send(slug, sent));
        }
        wishes.delete(slug);
      } catch {
        wishes.delete(slug);
        on.fail(slug);
      }
    },
  };
}

type Known = { owner: string; saved: ReadonlyMap<string, string | null> };
const without = <T,>(map: ReadonlyMap<string, T>, drop: (slug: string) => boolean) => new Map([...map].filter(([slug]) => !drop(slug)));
// Enough for a long visit; never an unbounded product cache.
const KNOWN_LIMIT = 240;

export function useFavoriteActions(owner: string | null, visible: readonly FavoriteProduct[]) {
  // What the server last said, kept while moving between pages, and what the
  // buyer has just chosen, which is shown first.
  const [known, setKnown] = useState<Known | null>(null);
  const [shown, setShown] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [failed, setFailed] = useState<{ owner: string; key: string; kind: "read" | "write" } | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Counts changes per product, so an older read cannot undo a newer write.
  const changes = useRef(new Map<string, number>());
  const writer = useRef<ReturnType<typeof favoriteWriter> | null>(null);

  const candidates = new Map(visible.flatMap(({ slug, product_id }) => slugSchema.safeParse(slug).success ? [[slug, product_id]] : []));
  const key = [...candidates.keys()].sort().slice(0, 48).join(",");
  const saved = known?.owner === owner ? known.saved : null;
  const error = failed?.owner === owner && (failed.kind === "write" || failed.key === key) ? failed.kind : null;

  const learn = (account: string, facts: readonly (readonly [string, string | null])[]) => setKnown((previous) => {
    const next = new Map(previous?.owner === account ? previous.saved : []);
    for (const [slug, id] of facts) { next.delete(slug); next.set(slug, id); }
    return { owner: account, saved: new Map([...next].slice(-KNOWN_LIMIT)) };
  });

  useEffect(() => {
    setKnown(null); setShown(new Map()); setFailed(null);
    changes.current.clear();
    if (!owner) { writer.current = null; return; }
    const controller = new AbortController();
    const live = (act: () => void) => { if (!controller.signal.aborted) act(); };
    const count = (slug: string) => changes.current.set(slug, (changes.current.get(slug) ?? 0) + 1);
    writer.current = favoriteWriter((slug, want) => writeFavorite(slug, want, controller.signal), {
      show: (slug, want) => setShown((previous) => new Map(previous).set(slug, want)),
      confirm: (slug, id) => live(() => { count(slug); learn(owner, [[slug, id]]); }),
      fail: (slug) => live(() => {
        setShown((previous) => without(previous, (value) => value === slug));
        setFailed({ owner, key: "", kind: "write" });
      }),
    });
    return () => controller.abort();
  }, [owner]);

  useEffect(() => {
    if (!owner || !key) return;
    const controller = new AbortController();
    const slugs = key.split(",");
    const query = new URLSearchParams();
    slugs.forEach((slug) => query.append("slug", slug));
    const before = new Map(slugs.map((slug) => [slug, changes.current.get(slug)]));
    const start = setTimeout(() => {
      void withCustomerReadDeadline(controller.signal, async (signal) => {
        const res = await fetch(`${base}/marks?${query}`, { ...readOptions, signal });
        if (!res.ok) throw new Error("favorite_read_failed");
        return marksSchema.parse(await res.json());
      }).then((marks) => {
        if (controller.signal.aborted) return;
        const ids = new Map(marks.saved.map(({ slug, id }) => [slug, id]));
        const settled = slugs.filter((slug) => changes.current.get(slug) === before.get(slug) && !writer.current?.busy(slug));
        learn(owner, settled.map((slug) => [slug, ids.get(slug) ?? null] as const));
        setShown((previous) => without(previous, (slug) => settled.includes(slug)));
        setFailed((previous) => previous?.kind === "read" ? null : previous);
      }).catch(() => {
        if (!controller.signal.aborted) setFailed({ owner, key, kind: "read" });
      });
    }, 0);
    return () => { clearTimeout(start); controller.abort(); };
  }, [owner, key, attempt]);

  function toggle(productId: string, next: boolean) {
    const slug = [...candidates].find(([, id]) => id === productId)?.[0];
    if (!owner || !slug || navigator.onLine === false) return;
    setFailed((previous) => previous?.kind === "write" ? null : previous);
    void writer.current?.want(slug, next);
  }

  const ids = new Set(owner ? [...candidates].flatMap(([slug, id]) => (shown.get(slug) ?? saved?.get(slug) != null) ? [id] : []) : []);
  const boundedSlugs = useMemo(() => new Set(key.split(",")), [key]);
  // Only a heart whose state could not be read is held back.
  const pendingIds = new Set(owner ? [...candidates].flatMap(([slug, id]) =>
    !boundedSlugs.has(slug) || (error === "read" && !shown.has(slug) && !saved?.has(slug)) ? [id] : []) : []);

  return {
    ids, pendingIds, error, toggle,
    retry: () => { setFailed(null); setAttempt((n) => n + 1); },
    removed: (slug: string | undefined) => {
      if (!owner || !slug) return;
      changes.current.set(slug, (changes.current.get(slug) ?? 0) + 1);
      learn(owner, [[slug, null]]);
      setShown((previous) => without(previous, (value) => value === slug));
    },
  };
}
