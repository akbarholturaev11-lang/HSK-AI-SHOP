// The one look of every sign-in screen: the HSK AI mark, a short title and the
// two ways in. The brand marks are the ones HSK AI's own sign-in page uses.
import type { ReactNode } from "react";
import googleUrl from "../../assets/google.svg";
import telegramUrl from "../../assets/telegram.svg";
import { Logo } from "../../ui/Logo";
import type { C11Provider } from "./state";

const MARK: Record<C11Provider, string> = { google: googleUrl, telegram: telegramUrl };

export function EntryLayout({ title, note, children }: { title: string; note: ReactNode; children: ReactNode }) {
  return <div className="mx-auto w-full max-w-[360px] pb-6 pt-[clamp(0.75rem,9dvh,6rem)] text-ink">
    <div className="mb-8 text-center">
      <span className="inline-block overflow-hidden rounded-[18px]"><Logo size={64} /></span>
      <h2 className="mt-5 text-[28px] font-semibold leading-9 tracking-tight">{title}</h2>
      <p className="mx-auto mt-2 max-w-[300px] text-[15px] leading-[22px] text-ink-secondary">{note}</p>
    </div>
    {children}
  </div>;
}

export function ProviderButton({ provider, label, pending = false, disabled = false, onClick }: {
  provider: C11Provider; label: string; pending?: boolean; disabled?: boolean; onClick?: () => void;
}) {
  return <button type="button" disabled={disabled || pending} aria-busy={pending || undefined} onClick={onClick}
    data-c11-provider={provider}
    className="relative flex min-h-14 w-full items-center justify-center rounded-[16px] border border-divider bg-paper-raised px-12 py-3 text-[16px] font-medium leading-5 text-ink transition-colors hover:bg-card-surface active:bg-card-surface disabled:text-ink-secondary motion-reduce:transition-none">
    {pending
      ? <span aria-hidden="true" className="absolute left-4 size-6 animate-spin rounded-full border-2 border-divider border-t-ink motion-reduce:animate-none" />
      : <img src={MARK[provider]} alt="" width={24} height={24} className={`absolute left-4 size-6 ${disabled ? "opacity-50" : ""}`} />}
    {label}
  </button>;
}
