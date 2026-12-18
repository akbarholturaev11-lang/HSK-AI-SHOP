// Shared card surface for operator screens.
import type { ReactNode } from "react";

export function Card({ title, children, labelledBy }: { title: string; children: ReactNode; labelledBy: string }) {
  return (
    <section aria-labelledby={labelledBy} className="rounded-md border border-divider bg-paper-raised p-5">
      <h2 id={labelledBy} className="mb-4 text-base font-semibold text-ink">
        {title}
      </h2>
      {children}
    </section>
  );
}

// Block message with Retry (responsive-and-states.md §5, server error).
export function BlockMessage({ text, action }: { text: string; action?: ReactNode }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md bg-cinnabar-soft px-4 py-3 text-sm text-ink">
      <span>{text}</span>
      {action}
    </div>
  );
}
