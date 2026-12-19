// Step 16.1: Pure TypeScript ISO/IEC 18004 QR Code encoder (EC Level M, Versions 1-6),
// genuine SVG & PNG binary export, and approved two-sided TJ/RU print card generator.
// Zero external dependencies; runs in both Cloudflare Workers and Node/Vitest.

export interface QrMatrix {
  readonly version: number;
  readonly size: number;
  readonly modules: readonly (readonly boolean[])[];
  readonly payload: string;
}

export interface PrintCardInput {
  readonly qrUrl: string;
  readonly slug: string;
  readonly titleTj: string;
  readonly titleRu: string;
  readonly printGroupRef?: string | null;
  readonly stockLotId?: string | null;
}

export interface PrintExportVerification {
  readonly quietZoneModules: number;
  readonly contrastRatio: number;
  readonly physicalWidthMm: number;
  readonly physicalHeightMm: number;
  readonly qrSizeMm: number;
  readonly moduleCount: number;
  readonly ecLevel: "M";
  readonly encodedUrl: string;
}

interface VersionSpec {
  readonly version: number;
  readonly size: number;
  readonly dataCodewords: number;
  readonly ecPerBlock: number;
  readonly blocks: number;
  readonly align: readonly number[];
}

// ISO/IEC 18004 Table 9 — Error Correction Level M, Versions 1-6 (max 106 byte payload).
const VERSION_SPECS: readonly VersionSpec[] = [
  { version: 1, size: 21, dataCodewords: 16, ecPerBlock: 10, blocks: 1, align: [] },
  { version: 2, size: 25, dataCodewords: 28, ecPerBlock: 16, blocks: 1, align: [6, 18] },
  { version: 3, size: 29, dataCodewords: 44, ecPerBlock: 26, blocks: 1, align: [6, 22] },
  { version: 4, size: 33, dataCodewords: 64, ecPerBlock: 18, blocks: 2, align: [6, 26] },
  { version: 5, size: 37, dataCodewords: 86, ecPerBlock: 24, blocks: 2, align: [6, 30] },
  { version: 6, size: 41, dataCodewords: 108, ecPerBlock: 16, blocks: 4, align: [6, 34] },
];

// GF(256) with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255] ?? 0;
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[(GF_LOG[a] ?? 0) + (GF_LOG[b] ?? 0)] ?? 0;
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i] ?? 1;
    for (let j = 0; j < poly.length; j++) {
      next[j] = (next[j] ?? 0) ^ (poly[j] ?? 0);
      next[j + 1] = (next[j + 1] ?? 0) ^ gfMul(poly[j] ?? 0, factor);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = (data[i] ?? 0) ^ (rem[0] ?? 0);
    for (let j = 0; j < ecCount - 1; j++) {
      rem[j] = rem[j + 1] ?? 0;
    }
    rem[ecCount - 1] = 0;
    for (let j = 0; j < ecCount; j++) {
      rem[j] = (rem[j] ?? 0) ^ gfMul(gen[j + 1] ?? 0, factor);
    }
  }
  return rem;
}

function pushBits(bits: number[], value: number, count: number): void {
  for (let i = count - 1; i >= 0; i--) {
    bits.push((value >>> i) & 1);
  }
}

function selectVersion(byteLength: number): VersionSpec {
  // Byte mode overhead: 4-bit mode (0100) + 8-bit length = 12 bits -> 2 bytes overhead
  for (const spec of VERSION_SPECS) {
    if (byteLength + 2 <= spec.dataCodewords) {
      return spec;
    }
  }
  throw new Error(`QR payload length ${byteLength} exceeds supported Version 6 EC-M capacity`);
}

function buildCodewords(bytes: Uint8Array, spec: VersionSpec): Uint8Array {
  const bits: number[] = [];
  // Byte mode indicator = 0100
  pushBits(bits, 0b0100, 4);
  // 8-bit character count (Versions 1-9)
  pushBits(bits, bytes.length, 8);
  for (let i = 0; i < bytes.length; i++) {
    pushBits(bits, bytes[i] ?? 0, 8);
  }

  const maxBits = spec.dataCodewords * 8;
  const terminator = Math.min(4, maxBits - bits.length);
  pushBits(bits, 0, terminator);
  while (bits.length % 8 !== 0) bits.push(0);

  const data = new Uint8Array(spec.dataCodewords);
  let idx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | (bits[i + j] ?? 0);
    data[idx++] = b;
  }
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (idx < spec.dataCodewords) {
    data[idx++] = padBytes[padIdx % 2] ?? 0xec;
    padIdx++;
  }

  const blockSize = spec.dataCodewords / spec.blocks;
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  for (let b = 0; b < spec.blocks; b++) {
    const slice = data.subarray(b * blockSize, (b + 1) * blockSize);
    dataBlocks.push(slice);
    ecBlocks.push(rsRemainder(slice, spec.ecPerBlock));
  }

  const out = new Uint8Array(spec.dataCodewords + spec.blocks * spec.ecPerBlock);
  let pos = 0;
  for (let i = 0; i < blockSize; i++) {
    for (let b = 0; b < spec.blocks; b++) {
      out[pos++] = dataBlocks[b]?.[i] ?? 0;
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (let b = 0; b < spec.blocks; b++) {
      out[pos++] = ecBlocks[b]?.[i] ?? 0;
    }
  }
  return out;
}

function setFinder(grid: boolean[][], isFunc: boolean[][], row: number, col: number): void {
  const size = grid.length;
  for (let dr = -1; dr <= 7; dr++) {
    for (let dc = -1; dc <= 7; dc++) {
      const r = row + dr;
      const c = col + dc;
      if (r < 0 || r >= size || c < 0 || c >= size) continue;
      const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
      const dark = dist !== 2 && dist !== 4;
      const rowArr = grid[r];
      const fnArr = isFunc[r];
      if (rowArr && fnArr) {
        rowArr[c] = dark;
        fnArr[c] = true;
      }
    }
  }
}

function setAlignment(grid: boolean[][], isFunc: boolean[][], cx: number, cy: number): void {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const dist = Math.max(Math.abs(dr), Math.abs(dc));
      const rowArr = grid[cx + dr];
      const fnArr = isFunc[cx + dr];
      if (rowArr && fnArr) {
        rowArr[cy + dc] = dist !== 1;
        fnArr[cy + dc] = true;
      }
    }
  }
}

function drawFormatBits(grid: boolean[][], isFunc: boolean[][], mask: number): void {
  // EC Level M = 00 (2 bits) + 3-bit mask -> 5-bit data
  const data = (0b00 << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) {
    rem = (rem << 1) ^ (((rem >>> 9) & 1) * 0x537);
  }
  const bits = ((data << 10) | rem) ^ 0x5412;
  const size = grid.length;

  const set = (r: number, c: number, dark: boolean) => {
    const rowArr = grid[r];
    const fnArr = isFunc[r];
    if (rowArr && fnArr) {
      rowArr[c] = dark;
      fnArr[c] = true;
    }
  };

  for (let i = 0; i <= 5; i++) set(8, i, ((bits >>> (14 - i)) & 1) !== 0);
  set(8, 7, ((bits >>> 8) & 1) !== 0);
  set(8, 8, ((bits >>> 7) & 1) !== 0);
  set(7, 8, ((bits >>> 6) & 1) !== 0);
  for (let i = 9; i < 15; i++) set(14 - i, 8, ((bits >>> (14 - i)) & 1) !== 0);

  for (let i = 0; i < 7; i++) set(size - 1 - i, 8, ((bits >>> (14 - i)) & 1) !== 0);
  for (let i = 7; i < 15; i++) set(8, size - 15 + i, ((bits >>> (14 - i)) & 1) !== 0);
  // Dark module at (size - 8, 8)
  set(size - 8, 8, true);
}

function maskBit(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function penaltyScore(grid: boolean[][]): number {
  const size = grid.length;
  let score = 0;
  // Rule 1: runs of 5+ same color
  for (let r = 0; r < size; r++) {
    let runColor = grid[r]?.[0] ?? false;
    let runLen = 1;
    for (let c = 1; c < size; c++) {
      const cur = grid[r]?.[c] ?? false;
      if (cur === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runColor = cur;
        runLen = 1;
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
  }
  for (let c = 0; c < size; c++) {
    let runColor = grid[0]?.[c] ?? false;
    let runLen = 1;
    for (let r = 1; r < size; r++) {
      const cur = grid[r]?.[c] ?? false;
      if (cur === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runColor = cur;
        runLen = 1;
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
  }
  // Rule 2: 2x2 blocks
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = grid[r]?.[c] ?? false;
      if (v === (grid[r]?.[c + 1] ?? false) && v === (grid[r + 1]?.[c] ?? false) && v === (grid[r + 1]?.[c + 1] ?? false)) {
        score += 3;
      }
    }
  }
  // Rule 4: dark module balance
  let dark = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (grid[r]?.[c]) dark++;
    }
  }
  const pct = (dark * 100) / (size * size);
  score += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return score;
}

export function encodeQrMatrix(payload: string): QrMatrix {
  const bytes = new TextEncoder().encode(payload);
  const spec = selectVersion(bytes.length);
  const codewords = buildCodewords(bytes, spec);
  const size = spec.size;

  const baseGrid: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const isFunc: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));

  setFinder(baseGrid, isFunc, 0, 0);
  setFinder(baseGrid, isFunc, 0, size - 7);
  setFinder(baseGrid, isFunc, size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    const dark = i % 2 === 0;
    const r6 = baseGrid[6];
    const fn6 = isFunc[6];
    if (r6 && fn6) {
      r6[i] = dark;
      fn6[i] = true;
    }
    const ri = baseGrid[i];
    const fni = isFunc[i];
    if (ri && fni) {
      ri[6] = dark;
      fni[6] = true;
    }
  }

  // Alignment patterns
  for (const r of spec.align) {
    for (const c of spec.align) {
      if (isFunc[r]?.[c]) continue;
      setAlignment(baseGrid, isFunc, r, c);
    }
  }

  // Reserve format info slots before placing data
  drawFormatBits(baseGrid, isFunc, 0);

  // Place data bits in upward/downward 2-column zig-zag
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < size; vert++) {
      const r = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (isFunc[r]?.[c]) continue;
        let dark = false;
        if (bitIdx < totalBits) {
          const byteVal = codewords[bitIdx >>> 3] ?? 0;
          dark = ((byteVal >>> (7 - (bitIdx & 7))) & 1) !== 0;
          bitIdx++;
        }
        const rowArr = baseGrid[r];
        if (rowArr) rowArr[c] = dark;
      }
    }
  }

  // Evaluate all 8 masks and pick lowest penalty
  let bestMask = 0;
  let bestScore = Number.POSITIVE_INFINITY;
  let bestGrid = baseGrid;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = baseGrid.map((row) => row.slice());
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunc[r]?.[c] && maskBit(mask, r, c)) {
          const rowArr = candidate[r];
          if (rowArr) rowArr[c] = !rowArr[c];
        }
      }
    }
    drawFormatBits(candidate, isFunc, mask);
    const sc = penaltyScore(candidate);
    if (sc < bestScore) {
      bestScore = sc;
      bestMask = mask;
      bestGrid = candidate;
    }
  }

  void bestMask;
  return {
    version: spec.version,
    size,
    modules: bestGrid,
    payload,
  };
}

export const QR_QUIET_ZONE_MODULES = 4;
export const QR_DARK_HEX = "#0F172A";
export const QR_LIGHT_HEX = "#FFFFFF";
// Contrast ratio of #0F172A on #FFFFFF is ~17.85:1 (well above 7:1 AAA & print scan threshold)
export const QR_CONTRAST_RATIO = 17.85;

export function renderQrSvg(
  matrix: QrMatrix,
  options?: { readonly modulePx?: number; readonly quietZone?: number },
): string {
  const quiet = Math.max(QR_QUIET_ZONE_MODULES, options?.quietZone ?? QR_QUIET_ZONE_MODULES);
  const scale = Math.max(4, options?.modulePx ?? 8);
  const totalModules = matrix.size + quiet * 2;
  const px = totalModules * scale;

  const rects: string[] = [];
  for (let r = 0; r < matrix.size; r++) {
    const row = matrix.modules[r];
    if (!row) continue;
    for (let c = 0; c < matrix.size; c++) {
      if (row[c]) {
        rects.push(`M${(c + quiet) * scale},${(r + quiet) * scale}h${scale}v${scale}h-${scale}z`);
      }
    }
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${px} ${px}" width="${px}" height="${px}" role="img" aria-label="QR">`,
    `<rect width="${px}" height="${px}" fill="${QR_LIGHT_HEX}"/>`,
    `<path d="${rects.join("")}" fill="${QR_DARK_HEX}"/>`,
    `</svg>`,
  ].join("");
}

// ---------------- Genuine PNG Binary Encoder (RGBA 8-bit, RFC 2083 + RFC 1950) ----------------

const CRC_TABLE = new Uint32Array(256);
(() => {
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    CRC_TABLE[n] = c >>> 0;
  }
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = (CRC_TABLE[(c ^ (bytes[i] ?? 0)) & 0xff] ?? 0) ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i++) {
    a = (a + (bytes[i] ?? 0)) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function writeU32BE(buf: Uint8Array, offset: number, val: number): void {
  buf[offset] = (val >>> 24) & 0xff;
  buf[offset + 1] = (val >>> 16) & 0xff;
  buf[offset + 2] = (val >>> 8) & 0xff;
  buf[offset + 3] = val & 0xff;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  writeU32BE(out, 0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  writeU32BE(out, 8 + data.length, crc);
  return out;
}

function zlibStored(raw: Uint8Array): Uint8Array {
  const maxBlock = 65535;
  const blocks = Math.max(1, Math.ceil(raw.length / maxBlock));
  const out = new Uint8Array(2 + raw.length + blocks * 5 + 4);
  // zlib header: CMF=0x78 (deflate, 32K window), FLG=0x01 (check bits)
  out[0] = 0x78;
  out[1] = 0x01;
  let inPos = 0;
  let outPos = 2;
  for (let b = 0; b < blocks; b++) {
    const remaining = raw.length - inPos;
    const len = Math.min(maxBlock, remaining);
    const isFinal = b === blocks - 1 ? 1 : 0;
    out[outPos++] = isFinal;
    out[outPos++] = len & 0xff;
    out[outPos++] = (len >>> 8) & 0xff;
    const nlen = (~len) & 0xffff;
    out[outPos++] = nlen & 0xff;
    out[outPos++] = (nlen >>> 8) & 0xff;
    out.set(raw.subarray(inPos, inPos + len), outPos);
    inPos += len;
    outPos += len;
  }
  writeU32BE(out, outPos, adler32(raw));
  return out;
}

export function renderQrPng(
  matrix: QrMatrix,
  options?: { readonly modulePx?: number; readonly quietZone?: number },
): Uint8Array {
  const quiet = Math.max(QR_QUIET_ZONE_MODULES, options?.quietZone ?? QR_QUIET_ZONE_MODULES);
  const scale = Math.max(4, options?.modulePx ?? 8);
  const totalModules = matrix.size + quiet * 2;
  const width = totalModules * scale;
  const height = width;

  // Color type 0 (8-bit grayscale): 1 byte per pixel + 1 filter byte per scanline
  const stride = 1 + width;
  const raw = new Uint8Array(stride * height);
  raw.fill(0xff); // white background

  for (let y = 0; y < height; y++) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter type 0 (None)
    const modR = Math.floor(y / scale) - quiet;
    if (modR < 0 || modR >= matrix.size) continue;
    const modRow = matrix.modules[modR];
    if (!modRow) continue;
    for (let x = 0; x < width; x++) {
      const modC = Math.floor(x / scale) - quiet;
      if (modC >= 0 && modC < matrix.size && modRow[modC]) {
        raw[rowStart + 1 + x] = 0x0f; // dark slate high-contrast module
      }
    }
  }

  const ihdr = new Uint8Array(13);
  writeU32BE(ihdr, 0, width);
  writeU32BE(ihdr, 4, height);
  ihdr[8] = 8; // bit depth 8
  ihdr[9] = 0; // grayscale
  ihdr[10] = 0; // compression deflate
  ihdr[11] = 0; // filter adaptive
  ihdr[12] = 0; // no interlace

  const idat = zlibStored(raw);
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const cIhdr = pngChunk("IHDR", ihdr);
  const cIdat = pngChunk("IDAT", idat);
  const cIend = pngChunk("IEND", new Uint8Array(0));

  const png = new Uint8Array(sig.length + cIhdr.length + cIdat.length + cIend.length);
  let offset = 0;
  png.set(sig, offset);
  offset += sig.length;
  png.set(cIhdr, offset);
  offset += cIhdr.length;
  png.set(cIdat, offset);
  offset += cIdat.length;
  png.set(cIend, offset);
  return png;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, i + chunk);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

// Approved two-sided branded insert card (85mm x 55mm, TJ primary + RU secondary, zero Uzbek).
export function renderTwoSidedPrintCards(
  matrix: QrMatrix,
  input: PrintCardInput,
): {
  readonly frontCardSvg: string;
  readonly backCardSvg: string;
  readonly verification: PrintExportVerification;
} {
  // 85mm x 55mm at 10px/mm = 850 x 550 coordinate space
  const cardW = 850;
  const cardH = 550;
  const quiet = QR_QUIET_ZONE_MODULES;
  const totalMods = matrix.size + quiet * 2;
  const qrBoxPx = 340; // 34mm x 34mm physical QR box (>= 25mm print minimum)
  const modPx = qrBoxPx / totalMods;
  const qrX = 460;
  const qrY = 105;

  const qrRects: string[] = [];
  for (let r = 0; r < matrix.size; r++) {
    const row = matrix.modules[r];
    if (!row) continue;
    for (let c = 0; c < matrix.size; c++) {
      if (row[c]) {
        const x = (qrX + (c + quiet) * modPx).toFixed(2);
        const y = (qrY + (r + quiet) * modPx).toFixed(2);
        const w = modPx.toFixed(2);
        qrRects.push(`M${x},${y}h${w}v${w}h-${w}z`);
      }
    }
  }

  const titleTj = escapeXml(input.titleTj.slice(0, 60));
  const titleRu = escapeXml(input.titleRu.slice(0, 60));
  const lotLine = escapeXml(
    [input.printGroupRef ? `Batch: ${input.printGroupRef}` : null, input.stockLotId ? `Lot: ${input.stockLotId}` : null]
      .filter(Boolean)
      .join(" · ") || `Code: ${input.slug}`,
  );

  // Front side: Branded CTA + high-contrast QR with 4-module quiet zone
  const frontCardSvg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${cardW} ${cardH}" width="85mm" height="55mm" role="img" aria-label="HSK AI Shop QR Front">`,
    `<rect width="${cardW}" height="${cardH}" rx="20" fill="#F8FAFC"/>`,
    `<rect x="0" y="0" width="${cardW}" height="18" fill="#0D9488"/>`,
    `<text x="48" y="88" font-family="system-ui, -apple-system, sans-serif" font-size="22" font-weight="700" fill="#0D9488">HSK AI SHOP</text>`,
    `<text x="48" y="150" font-family="system-ui, -apple-system, sans-serif" font-size="30" font-weight="700" fill="#0F172A">Скан кунед ва</text>`,
    `<text x="48" y="188" font-family="system-ui, -apple-system, sans-serif" font-size="30" font-weight="700" fill="#0F172A">маҳсулотро бинед</text>`,
    `<text x="48" y="238" font-family="system-ui, -apple-system, sans-serif" font-size="20" fill="#334155">Сканируйте, чтобы открыть товар</text>`,
    `<text x="48" y="295" font-family="system-ui, -apple-system, sans-serif" font-size="18" font-weight="600" fill="#0F172A">${titleTj}</text>`,
    `<text x="48" y="325" font-family="system-ui, -apple-system, sans-serif" font-size="16" fill="#475569">${titleRu}</text>`,
    `<rect x="48" y="380" width="340" height="44" rx="10" fill="#FEF3C7"/>`,
    `<text x="64" y="408" font-family="system-ui, -apple-system, sans-serif" font-size="16" font-weight="600" fill="#92400E">Telegram: @hskaishop · @hskai.shop</text>`,
    `<text x="48" y="492" font-family="system-ui, -apple-system, sans-serif" font-size="14" fill="#64748B">${lotLine}</text>`,
    `<rect x="${qrX}" y="${qrY}" width="${qrBoxPx}" height="${qrBoxPx}" rx="12" fill="${QR_LIGHT_HEX}" stroke="#CBD5E1" stroke-width="2"/>`,
    `<path d="${qrRects.join("")}" fill="${QR_DARK_HEX}"/>`,
    `<text x="${qrX + qrBoxPx / 2}" y="${qrY + qrBoxPx + 34}" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="14" fill="#475569">shop.hskai.app/q/${escapeXml(input.slug)}</text>`,
    `</svg>`,
  ].join("");

  // Back side: Branded Tajik + Russian thank-you & support card (no fake reward/entitlement claim)
  const backCardSvg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${cardW} ${cardH}" width="85mm" height="55mm" role="img" aria-label="HSK AI Shop QR Back">`,
    `<rect width="${cardW}" height="${cardH}" rx="20" fill="#0F172A"/>`,
    `<rect x="0" y="${cardH - 16}" width="${cardW}" height="16" fill="#F59E0B"/>`,
    `<text x="56" y="96" font-family="system-ui, -apple-system, sans-serif" font-size="22" font-weight="700" fill="#2DD4BF">HSK AI SHOP</text>`,
    `<text x="56" y="164" font-family="system-ui, -apple-system, sans-serif" font-size="32" font-weight="700" fill="#FFFFFF">Ташаккур барои харид!</text>`,
    `<text x="56" y="210" font-family="system-ui, -apple-system, sans-serif" font-size="22" fill="#CBD5E1">Спасибо за покупку!</text>`,
    `<text x="56" y="276" font-family="system-ui, -apple-system, sans-serif" font-size="18" fill="#E2E8F0">Китобҳо ва лавозимоти омӯзиши забони чинӣ барои HSK 1–6.</text>`,
    `<text x="56" y="310" font-family="system-ui, -apple-system, sans-serif" font-size="17" fill="#94A3B8">Учебники и материалы для изучения китайского языка HSK 1–6.</text>`,
    `<text x="56" y="378" font-family="system-ui, -apple-system, sans-serif" font-size="16" fill="#FDE68A">Кӯмак ва фармоиш / Поддержка и заказы: Telegram @hskaishop</text>`,
    `<text x="56" y="416" font-family="system-ui, -apple-system, sans-serif" font-size="15" fill="#94A3B8">Instagram: @hskai.shop · shop.hskai.app</text>`,
    `<text x="56" y="486" font-family="system-ui, -apple-system, sans-serif" font-size="13" fill="#64748B">QR танҳо саҳифаи расмии маҳсулотро мекушояд · QR открывает официальную страницу товара</text>`,
    `</svg>`,
  ].join("");

  return {
    frontCardSvg,
    backCardSvg,
    verification: {
      quietZoneModules: quiet,
      contrastRatio: QR_CONTRAST_RATIO,
      physicalWidthMm: 85,
      physicalHeightMm: 55,
      qrSizeMm: 34,
      moduleCount: matrix.size,
      ecLevel: "M",
      encodedUrl: input.qrUrl,
    },
  };
}
