import { useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { withCustomerReadDeadline } from "../customerRead";

export interface FavoriteProduct { slug: string; product_id: string }
const base = "/api/v1/customer/favorites";
const slugSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(120);
const idSchema = z.string().regex(/^fav_[A-Za-z0-9_-]{1,96}$/);
const marksSchema = z.object({ saved: z.array(z.object({ slug: slugSchema, id: idSchema })).max(48) });
const savedSchema = z.object({ saved: z.literal(true), id: idSchema });
const removedSchema = z.object({ removed: z.boolean() });
const readOptions = { credentials: "same-origin", cache: "no-store" } as const;

export async function removeSavedFavorite(id: string, signal: AbortSignal): Promise<void> {
  await withCustomerReadDeadline(signal, async (inner) => {
    const response = await fetch(`${base}/${encodeURIComponent(idSchema.parse(id))}`, { ...readOptions, signal: inner, method: "DELETE" });
    if (!response.ok) throw new Error("favorite_unconfirmed");
    removedSchema.parse(await response.json());
  });
}

type Snapshot = { owner: string; key: string; saved: ReadonlyMap<string, string> };
type Pending = { owner: string; slug: string; controller: AbortController };

export function useFavoriteActions(owner: string | null, visible: readonly FavoriteProduct[]) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [failed, setFailed] = useState<{ owner: string; key: string; kind: "read" | "write" } | null>(null);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [attempt, setAttempt] = useState(0);
  const operations = useRef(new Map<string, Pending>());
  const modifications = useRef(new Map<string, { id: string | null }>());
  const account = useRef(owner);
  account.current = owner;

  const candidates = new Map(visible.flatMap(({ slug, product_id }) => slugSchema.safeParse(slug).success ? [[slug, product_id]] : []));
  const key = [...candidates.keys()].sort().slice(0, 48).join(",");
  const current = snapshot?.owner === owner && snapshot.key === key ? snapshot : null;
  const error = failed?.owner === owner && failed.key === key ? failed.kind : null;
  useEffect(() => {
    setSnapshot(null); setFailed(null); setBusy(new Set());
    modifications.current.clear();
    const active = operations.current;
    return () => { for (const item of active.values()) item.controller.abort(); active.clear(); };
  }, [owner]);
  useEffect(() => {
    if (!owner || !key) return;
    const controller = new AbortController();
    const slugs = key.split(",");
    const query = new URLSearchParams();
    slugs.forEach((slug) => query.append("slug", slug));
    const before = new Map(slugs.map((slug) => [slug, modifications.current.get(slug)]));
    const start = setTimeout(() => {
      void withCustomerReadDeadline(controller.signal, async (signal) => {
        const res = await fetch(`${base}/marks?${query}`, { ...readOptions, signal });
        if (!res.ok) throw new Error("favorite_read_failed");
        return marksSchema.parse(await res.json());
      }).then(({ saved }) => {
        if (controller.signal.aborted) return;
        const next = new Map(saved.filter((row) => before.has(row.slug)).map(({ slug, id }) => [slug, id]));
        for (const slug of slugs) {
          const changed = modifications.current.get(slug);
          if (changed && changed !== before.get(slug)) {
            if (changed.id) next.set(slug, changed.id); else next.delete(slug);
          }
        }
        setSnapshot({ owner, key, saved: next }); setFailed(null);
      }).catch(() => {
        if (!controller.signal.aborted) setFailed({ owner, key, kind: "read" });
      });
    }, 0);
    return () => { clearTimeout(start); controller.abort(); };
  }, [owner, key, attempt]);

  const apply = (slug: string, id: string | null) => {
    modifications.current.set(slug, { id });
    // Keep only recent race-resolution facts, never an unbounded product cache.
    if (modifications.current.size > 96) {
      const first = modifications.current.keys().next();
      if (!first.done) modifications.current.delete(first.value);
    }
    setSnapshot((previous) => {
      if (!previous || previous.owner !== owner) return previous;
      const saved = new Map(previous.saved);
      if (id) saved.set(slug, id); else saved.delete(slug);
      return { ...previous, saved };
    });
  };

  async function toggle(productId: string, next: boolean) {
    const slug = [...candidates].find(([, id]) => id === productId)?.[0];
    if (!owner || !slug || !current || error || operations.current.has(slug) || navigator.onLine === false) return;
    const controller = new AbortController();
    const operation = { slug, owner, controller };
    operations.current.set(slug, operation);
    setBusy((previous) => new Set([...previous, slug]));
    const method = next ? "PUT" : "DELETE";
    try {
      const id = await withCustomerReadDeadline(controller.signal, async (signal) => {
        const res = await fetch(`${base}/products/${encodeURIComponent(slug)}`, { ...readOptions, method, signal });
        if (!res.ok) throw new Error("favorite_unconfirmed");
        if (next) return savedSchema.parse(await res.json()).id;
        removedSchema.parse(await res.json()); return null;
      });
      if (account.current === owner && !controller.signal.aborted) apply(slug, id);
    } catch {
      if (account.current === owner && !controller.signal.aborted) {
        setFailed({ owner, key, kind: "write" });
      }
    } finally {
      if (operations.current.get(slug) === operation) {
        operations.current.delete(slug);
        setBusy((previous) => new Set([...previous].filter((value) => value !== slug)));
      }
    }
  }

  const ids = new Set(current ? [...candidates].flatMap(([slug, id]) => current.saved.has(slug) ? [id] : []) : []);
  const boundedSlugs = useMemo(() => new Set(key.split(",")), [key]);
  const pendingIds = new Set(owner ? [...candidates].flatMap(([slug, id]) =>
    !boundedSlugs.has(slug) || busy.has(slug) || !current || error ? [id] : []) : []);

  return {
    ids, pendingIds, error, toggle,
    retry: () => { setFailed(null); setSnapshot(null); setAttempt((n) => n + 1); },
    removed: (slug: string | undefined) => { if (owner && slug) apply(slug, null); },
  };
}
