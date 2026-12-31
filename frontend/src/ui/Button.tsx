// Shared button (responsive-and-states.md §5): 48 px primary, 44 px minimum
// touch target, pending spinner keeps the label and blocks a second tap,
// visible focus ring, pressed shade from approved tokens, reduced motion
// respected, and wrapping text so long TJ/RU labels never clip.
import type { ButtonHTMLAttributes, ReactNode } from "react";

type Variant = "primary" | "secondary";

const VARIANTS: Record<Variant, string> = {
  primary:
    "min-h-12 bg-cinnabar-dark text-paper-raised px-5 py-2.5 active:opacity-90",
  secondary:
    "min-h-11 border border-divider bg-paper-raised text-ink px-4 py-2 active:bg-card-surface",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  pending?: boolean;
  disabledReason?: string;
  children: ReactNode;
}

export function Button({
  variant = "secondary",
  pending = false,
  disabled,
  disabledReason,
  children,
  className = "",
  id,
  ...rest
}: ButtonProps) {
  const isDisabled = disabled === true || pending;
  const reasonId = disabledReason && isDisabled ? `${id ?? "btn"}-reason` : undefined;

  const button = (
    <button
      id={id}
      type="button"
      {...rest}
      disabled={isDisabled}
      aria-busy={pending || undefined}
      aria-describedby={reasonId ?? rest["aria-describedby"]}
      className={`inline-flex min-w-11 items-center justify-center gap-2 rounded-md text-center text-sm font-medium leading-snug whitespace-normal transition-opacity motion-reduce:transition-none disabled:opacity-60 ${VARIANTS[variant]} ${className}`}
    >
      {pending && (
        <span
          aria-hidden="true"
          className="size-4 shrink-0 rounded-full border-2 border-current border-t-transparent animate-spin motion-reduce:animate-none"
        />
      )}
      <span>{children}</span>
    </button>
  );

  if (!reasonId) return button;

  // As wide as the button alone would be: it must not shrink when the reason shows.
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      {button}
      <span id={reasonId} className="text-xs text-ink-secondary">
        {disabledReason}
      </span>
    </div>
  );
}

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  active?: boolean;
  children: ReactNode;
}

export function IconButton({
  label,
  active = false,
  className = "",
  children,
  ...rest
}: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={rest["aria-pressed"] ?? (active ? true : undefined)}
      {...rest}
      className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-ink transition-colors motion-reduce:transition-none active:bg-card-surface disabled:opacity-60 ${className}`}
    >
      {children}
    </button>
  );
}
