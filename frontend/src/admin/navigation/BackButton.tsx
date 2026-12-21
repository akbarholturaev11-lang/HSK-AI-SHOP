export function AdminBackButton({ onBack }: { onBack: () => void }) {
  return <button type="button" className="shop-admin-back" onClick={onBack} data-testid="shop-admin-back" lang="uz-Cyrl">
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className="size-4 shrink-0"><path d="m15 6-6 6 6 6" /></svg>
    Орқага
  </button>;
}
