// C03.1 description (owner, 2026-12-30): its first lines are in view, and a tap
// on the text or its heading opens the rest and folds it back. A text that fits
// in those lines has nothing to open. The whole text is always in the page, so
// screen readers and search engines read it folded too.
import { useId, useLayoutEffect, useRef, useState } from "react";

const LINES = 4;

export const needsFold = (textHeight: number, lineHeight: number): boolean => textHeight > LINES * lineHeight + 1;

export function ProductDescription({ heading, text }: { heading: string; text: string }) {
  const id = useId();
  const block = useRef<HTMLElement>(null);
  const body = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);

  useLayoutEffect(() => {
    const target = body.current;
    if (!target) return;
    // Also after the phone is turned or the letters are made larger.
    const measure = () => setLong(needsFold(target.scrollHeight, parseFloat(getComputedStyle(target).lineHeight)));
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(target);
    return () => watch.disconnect();
  }, [text]);

  const folding = useRef(false);
  useLayoutEffect(() => {
    if (!folding.current || !block.current) return;
    folding.current = false;
    // Folded from far down a long text: its beginning would be above the screen.
    const { top } = block.current.getBoundingClientRect();
    if (top < parseFloat(getComputedStyle(block.current).scrollMarginTop)) block.current.scrollIntoView();
  }, [open]);

  const toggle = () => {
    folding.current = open;
    setOpen(!open);
  };

  return (
    <section
      ref={block}
      data-testid="product-description"
      className="shop-product-description scroll-mt-[calc(4.5rem+env(safe-area-inset-top))] rounded-md border border-divider px-3 pb-3"
    >
      <h2 className="text-base font-bold">
        {long ? (
          <button type="button" aria-expanded={open} aria-controls={id} onClick={toggle} className="flex min-h-11 w-full items-center justify-between gap-2 text-left">
            {heading}
            <svg aria-hidden="true" viewBox="0 0 24 24" className={`size-4 shrink-0 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth={2}><path d="m6 9 6 6 6-6" /></svg>
          </button>
        ) : <span className="flex min-h-11 items-center">{heading}</span>}
      </h2>
      <p
        id={id}
        ref={body}
        // A tap on the text does the same as the heading; selecting words does not.
        onClick={long ? () => { if (!window.getSelection()?.toString()) toggle(); } : undefined}
        className={`whitespace-pre-line break-words text-base leading-relaxed text-ink-secondary ${long ? "cursor-pointer" : ""} ${open ? "" : "line-clamp-4"}`}
      >
        {text}
      </p>
    </section>
  );
}
