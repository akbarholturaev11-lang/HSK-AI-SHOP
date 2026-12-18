// Shared button (responsive-and-states.md §5): 48 px primary, 44 px minimum
// touch target, pending spinner keeps the label and blocks a second tap,
// visible focus ring, reduced motion respected.
import type { ButtonHTMLAttributes, ReactNode } from "react";

type Variant = "primary" | "secondary";

const VARIANTS: Record<Variant, string> = {
  primary: "min-h-12 bg-cinnabar-dark text-paper-raised px-5",
  secondary: "min-h-11 border border-divider bg-paper-raised text-ink px-4",
};

export function Button({
  variant = "secondary",
  pending = false,
  disabled,
  children,
  className = "",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; pending?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled === true || pending}
      aria-busy={pending || undefined}
      className={`inline-flex min-w-11 items-center justify-center gap-2 rounded-md text-sm font-medium disabled:opacity-60 ${VARIANTS[variant]} ${className}`}
    >
      {pending && (
        <span
          aria-hidden="true"
          className="size-4 rounded-full border-2 border-current border-t-transparent animate-spin motion-reduce:animate-none"
        />
      )}
      {children}
    </button>
  );
}
