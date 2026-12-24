// A valid lossless square WebP of one colour (VP8L, RFC 9649), for tests only.
export interface Rgb {
  r: number;
  g: number;
  b: number;
}

// LSB-first bit writer for RFC 9649 VP8L bitstreams.
class BitWriter {
  private buf: number[] = [];
  private acc = 0;
  private bits = 0;

  write(value: number, count: number) {
    this.acc |= (value & ((1 << count) - 1)) << this.bits;
    this.bits += count;
    while (this.bits >= 8) {
      this.buf.push(this.acc & 0xff);
      this.acc >>>= 8;
      this.bits -= 8;
    }
  }

  finish(): Uint8Array {
    if (this.bits > 0) this.buf.push(this.acc & 0xff);
    return new Uint8Array(this.buf);
  }
}

// Writes a 1-symbol VP8L simple prefix code (RFC 9649 §4.2.2).
// When every pixel uses one exact channel value, each pixel encodes in 0 bits.
function writeSingleSymbolCode(w: BitWriter, symbol: number) {
  w.write(1, 1); // is_simple_code = 1
  w.write(0, 1); // num_symbols - 1 = 0 (1 symbol)
  w.write(1, 1); // is_first_8bits = 1
  w.write(symbol & 0xff, 8);
}

// Encodes a valid, lossless square 1:1 VP8L WebP image preserving exact RGB.
export function encodeSquareVp8lWebp(size: number, rgb: Rgb): Uint8Array {
  const dim = Math.max(1, Math.min(16384, Math.trunc(size)));
  const w = new BitWriter();
  // VP8L signature + header (width-1, height-1, alpha_is_used=0, version=0).
  w.write(0x2f, 8);
  w.write(dim - 1, 14);
  w.write(dim - 1, 14);
  w.write(0, 1); // alpha_is_used = 0
  w.write(0, 3); // version = 0
  // Bitstream header: no transforms, no color cache, no meta Huffman.
  w.write(0, 1);
  w.write(0, 1);
  w.write(0, 1);
  // 5 prefix code tables: Green, Red, Blue, Alpha, Distance.
  writeSingleSymbolCode(w, rgb.g);
  writeSingleSymbolCode(w, rgb.r);
  writeSingleSymbolCode(w, rgb.b);
  writeSingleSymbolCode(w, 255);
  writeSingleSymbolCode(w, 0);

  const vp8l = w.finish();
  const pad = vp8l.length % 2;
  const riffSize = 4 + 8 + vp8l.length + pad;
  const out = new Uint8Array(8 + riffSize);
  const view = new DataView(out.buffer);
  out.set([0x52, 0x49, 0x46, 0x46], 0); // "RIFF"
  view.setUint32(4, riffSize, true);
  out.set([0x57, 0x45, 0x42, 0x50], 8); // "WEBP"
  out.set([0x56, 0x50, 0x38, 0x4c], 12); // "VP8L"
  view.setUint32(16, vp8l.length, true);
  out.set(vp8l, 20);
  return out;
}

// Reads dimensions and exact RGB from a lossless VP8L WebP generated here.
export function inspectWebpSquare(bytes: Uint8Array): { width: number; height: number; rgb: Rgb } | null {
  if (bytes.length < 25) return null;
  const tag = String.fromCharCode(...bytes.subarray(0, 4));
  const webp = String.fromCharCode(...bytes.subarray(8, 12));
  const chunk = String.fromCharCode(...bytes.subarray(12, 16));
  if (tag !== "RIFF" || webp !== "WEBP" || chunk !== "VP8L" || bytes[20] !== 0x2f) return null;

  let bitPos = 21 * 8;
  const readBits = (n: number): number => {
    let val = 0;
    for (let i = 0; i < n; i++) {
      const byteIdx = bitPos >> 3;
      const bitIdx = bitPos & 7;
      val |= (((bytes[byteIdx] ?? 0) >> bitIdx) & 1) << i;
      bitPos++;
    }
    return val;
  };

  const width = readBits(14) + 1;
  const height = readBits(14) + 1;
  readBits(4); // alpha + version
  const hasTransform = readBits(1);
  const hasCache = readBits(1);
  const hasMeta = readBits(1);
  if (hasTransform !== 0 || hasCache !== 0 || hasMeta !== 0) return { width, height, rgb: { r: 0, g: 0, b: 0 } };

  const readSingle = (): number | null => {
    const simple = readBits(1);
    const numMinus1 = readBits(1);
    const first8 = readBits(1);
    if (simple !== 1 || numMinus1 !== 0) return null;
    return readBits(first8 === 1 ? 8 : 1);
  };
  const g = readSingle();
  const r = readSingle();
  const b = readSingle();
  if (g === null || r === null || b === null) return null;
  return { width, height, rgb: { r, g, b } };
}
