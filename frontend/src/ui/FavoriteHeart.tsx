// One heart for every place a product can be saved. On a photo it has no plate
// behind it, so it never covers the goods: a see-through body and a white line
// stay visible on any picture. When the buyer taps it, red spreads from its
// middle and a light ring with sparks runs out. `burst` counts taps: hearts that
// were already saved when the page opened stay still.
import { useId } from "react";

const HEART = "M12 20.5s-7-4.35-9-8.5C1.5 8.85 3.6 5.5 6.9 5.5c1.9 0 3.4 1.05 5.1 2.75 1.7-1.7 3.2-2.75 5.1-2.75 3.3 0 5.4 3.35 3.9 6.5-2 4.15-9 8.5-9 8.5Z";
const SPARKS = [30, 90, 150, 210, 270, 330] as const;

export function FavoriteHeart({ saved, burst = 0, onImage = false }: { saved: boolean; burst?: number; onImage?: boolean }) {
  const clip = `heart-${useId().replace(/[^A-Za-z0-9]/g, "")}`;
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" data-saved={saved} data-live={burst > 0}
      className={`favorite-heart size-6 overflow-visible ${onImage ? "favorite-heart-on-image" : ""}`}>
      <clipPath id={clip}><path d={HEART} /></clipPath>
      {onImage && <path d={HEART} className="fill-ink/40" />}
      <g clipPath={`url(#${clip})`}><circle cx="12" cy="13" r="12" className="favorite-heart-fill fill-cinnabar-dark" /></g>
      <path d={HEART} fill="none" strokeWidth={onImage ? 1.6 : 1.7} strokeLinecap="round" strokeLinejoin="round"
        className={onImage ? "stroke-paper-raised" : saved ? "stroke-cinnabar-dark" : "stroke-current"} />
      {burst > 0 && saved && <g key={burst} className="favorite-heart-burst">
        <circle cx="12" cy="13" r="11" fill="none" strokeWidth="1.4" className="favorite-heart-ring stroke-cinnabar-dark" />
        {SPARKS.map((angle) => <g key={angle} transform={`rotate(${String(angle)} 12 13)`}><circle cx="12" cy="13" r="1.3" className="favorite-heart-spark fill-cinnabar-dark" /></g>)}
      </g>}
    </svg>
  );
}
