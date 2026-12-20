import "../admin.css";

// Reads the enrollment grant from the fragment once and removes it from the
// address bar, so the single-use link does not stay in history.
export function takeGrant(loc: { hash: string }, replace: (url: string) => void, path: string): string | null {
  const m = /^#grant=([A-Za-z0-9_-]{10,200})$/.exec(loc.hash);
  if (loc.hash !== "") replace(path);
  return m?.[1] ?? null;
}

/** Stable first paint for the independently loaded operator bundle. */
export function AdminRouteSkeleton() {
  return <div aria-busy="true" data-testid="shop-admin-shell-loading" className="shop-admin min-h-dvh bg-paper text-ink">
    <header className="min-h-16 border-b border-divider" />
    <main className="mx-auto max-w-[560px] px-4 py-12">
      <div aria-hidden="true" className="space-y-4 rounded-[16px] border border-divider p-5 motion-safe:animate-pulse">
        <div className="h-7 w-40 rounded-sm bg-card-surface" />
        <div className="h-5 w-3/4 rounded-sm bg-card-surface" />
        <div className="h-12 w-36 rounded-md bg-card-surface" />
      </div>
    </main>
  </div>;
}
