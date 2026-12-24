// Step 5.2. The public product picture is a square WebP the owner has seen and
// approved (PLAN S06.05a). The admin page draws it from the original photo; the
// Worker checks the file and stores it, and never invents pixels.

export const SQUARE_WEBP = { minSide: 480, maxSide: 2048, maxBytes: 1_500_000 } as const;

const tag = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 4));
const le = (b: Uint8Array, at: number, n: number) => {
  let value = 0;
  for (let i = 0; i < n; i++) value |= (b[at + i] ?? 0) << (8 * i);
  return value >>> 0;
};

// Pixel size of a still WebP, or null when the file is not one.
export function readWebpSize(b: Uint8Array): { width: number; height: number } | null {
  if (b.length < 30 || tag(b, 0) !== "RIFF" || tag(b, 8) !== "WEBP") return null;
  const data = 20;
  switch (tag(b, 12)) {
    case "VP8X":
      if (((b[data] ?? 0) & 0x02) !== 0) return null; // animated
      return { width: le(b, data + 4, 3) + 1, height: le(b, data + 7, 3) + 1 };
    case "VP8L": {
      if (b[data] !== 0x2f) return null;
      const bits = le(b, data + 1, 4);
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    case "VP8 ":
      if (le(b, data + 3, 3) !== 0x2a019d) return null;
      return { width: le(b, data + 6, 2) & 0x3fff, height: le(b, data + 8, 2) & 0x3fff };
    default:
      return null;
  }
}

export function publicSquareSide(b: Uint8Array): number | null {
  const size = readWebpSize(b);
  if (size === null || size.width !== size.height || b.length > SQUARE_WEBP.maxBytes) return null;
  return size.width >= SQUARE_WEBP.minSide && size.width <= SQUARE_WEBP.maxSide ? size.width : null;
}
