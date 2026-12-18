// Step 6.1: Approved G0-07 palette tokens (mirrors frontend/src/index.css) and
// WCAG 2.1 contrast ratio verification helpers.

export const PALETTE = {
  ink: "#211d17",
  inkSecondary: "#665d50",
  paperRaised: "#ffffff",
  cinnabarDark: "#b23530",
  cardSurface: "#fbf6ed",
  jadeInk: "#175b3a",
  goldInk: "#725000",
  divider: "#eae0cc",
  cinnabarSoft: "#fdebe7",
  jadeSoft: "#e3f4ea",
  goldSoft: "#faf0d3",
  blue: "#2e86c1",
  blueSoft: "#e8f2fa",
  paper: "#fdf9f0",
} as const;

export type PaletteToken = keyof typeof PALETTE;

function linearChannel(hexByte: number): number {
  const s = hexByte / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) throw new Error(`Invalid hex color: ${hex}`);
  const r = linearChannel(Number.parseInt(m[1] ?? "00", 16));
  const g = linearChannel(Number.parseInt(m[2] ?? "00", 16));
  const b = linearChannel(Number.parseInt(m[3] ?? "00", 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(foregroundHex: string, backgroundHex: string): number {
  const l1 = relativeLuminance(foregroundHex);
  const l2 = relativeLuminance(backgroundHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function meetsWcagAA(foregroundHex: string, backgroundHex: string, largeOrUi = false): boolean {
  return contrastRatio(foregroundHex, backgroundHex) >= (largeOrUi ? 3.0 : 4.5);
}
