// Step 3.3. Evidence file checks. The declared type must match the bytes;
// anything else (executables, scripts, SVG, HTML, archives, polyglots) is
// refused. Images are rewritten without metadata segments, so text hidden in
// EXIF, XMP, comments or PNG text chunks (including embedded instructions or
// GPS data) is never stored, and bytes after the image end are dropped.
// PDFs cannot be rewritten here: a PDF with active content markers is
// refused, and PDFs are only ever served as a sandboxed attachment.

export const EVIDENCE_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export type EvidenceType = (typeof EVIDENCE_TYPES)[number];

export const MAX_EVIDENCE_BYTES = 10 * 1024 * 1024;

export type SniffResult = { ok: true; type: EvidenceType; bytes: Uint8Array } | { ok: false };

const startsWith = (b: Uint8Array, sig: readonly number[], at = 0) =>
  b.length >= at + sig.length && sig.every((v, i) => b[at + i] === v);

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

export function detectType(b: Uint8Array): EvidenceType | null {
  if (startsWith(b, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(b, ascii("RIFF")) && startsWith(b, ascii("WEBP"), 8)) return "image/webp";
  if (startsWith(b, ascii("%PDF-"))) return "application/pdf";
  return null;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

// The rotation a phone camera records (1–8), or null. Nothing else is read.
function jpegOrientation(segment: Uint8Array): number | null {
  if (!startsWith(segment, ascii("Exif\0\0"), 4) || segment.length < 24) return null;
  const tiff = segment.subarray(10);
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  const little = view.getUint16(0) === 0x4949;
  if (!little && view.getUint16(0) !== 0x4d4d) return null;
  const ifd = view.getUint32(4, little);
  if (ifd + 2 > tiff.length) return null;
  const entries = view.getUint16(ifd, little);
  for (let n = 0, at = ifd + 2; n < entries && at + 12 <= tiff.length; n++, at += 12) {
    if (view.getUint16(at, little) !== 0x0112) continue;
    const value = view.getUint16(at + 8, little);
    return value >= 1 && value <= 8 ? value : null;
  }
  return null;
}

// A new EXIF segment that holds the rotation and nothing from the file.
const orientationSegment = (value: number) => new Uint8Array([
  0xff, 0xe1, 0, 34, ...ascii("Exif\0\0"), 0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8,
  0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, value, 0, 0, 0, 0, 0, 0,
]);

// JPEG: keep APP0 (JFIF), ICC profiles in APP2 and every coding segment;
// drop APP1–APP15 otherwise (EXIF, XMP, IPTC, vendor data) and comments. A
// sideways phone photo keeps only its rotation number.
// Stops at the end-of-image marker; trailing bytes are not kept.
function cleanJpeg(b: Uint8Array): Uint8Array | null {
  const parts: Uint8Array[] = [b.subarray(0, 2)];
  let i = 2;
  const icc = ascii("ICC_PROFILE\0");
  let rotated = false;
  while (i < b.length) {
    if (b[i] !== 0xff) return null;
    while (b[i + 1] === 0xff) i++; // fill bytes
    const marker = b[i + 1];
    if (marker === undefined) return null;
    if (marker === 0xd9) {
      parts.push(b.subarray(i, i + 2));
      return concat(parts);
    }
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      parts.push(b.subarray(i, i + 2));
      i += 2;
      continue;
    }
    if (i + 4 > b.length) return null;
    const len = ((b[i + 2] ?? 0) << 8) | (b[i + 3] ?? 0);
    const end = i + 2 + len;
    if (len < 2 || end > b.length) return null;
    const isApp = marker >= 0xe1 && marker <= 0xef;
    const keepIcc = marker === 0xe2 && startsWith(b, icc, i + 4);
    if (!(isApp && !keepIcc) && marker !== 0xfe) parts.push(b.subarray(i, end));
    const orientation = marker === 0xe1 && !rotated ? jpegOrientation(b.subarray(i, end)) : null;
    if (orientation !== null && orientation !== 1) {
      parts.push(orientationSegment(orientation));
      rotated = true;
    }
    i = end;
    if (marker === 0xda) {
      // Entropy-coded data runs to the next marker that is not a stuffed
      // 0xFF00 or a restart marker.
      let j = i;
      while (j + 1 < b.length) {
        if (b[j] === 0xff) {
          const n = b[j + 1] ?? 0;
          if (n !== 0x00 && !(n >= 0xd0 && n <= 0xd7)) break;
        }
        j++;
      }
      if (j + 1 >= b.length) return null;
      parts.push(b.subarray(i, j));
      i = j;
    }
  }
  return null;
}

// PNG: drop text, EXIF and time chunks; stop at IEND.
const PNG_DROP = new Set(["tEXt", "zTXt", "iTXt", "eXIf", "tIME"]);

function cleanPng(b: Uint8Array): Uint8Array | null {
  const parts: Uint8Array[] = [b.subarray(0, 8)];
  let i = 8;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  while (i + 12 <= b.length) {
    const len = view.getUint32(i);
    const end = i + 12 + len;
    if (end > b.length) return null;
    const type = String.fromCharCode(...b.subarray(i + 4, i + 8));
    if (!/^[A-Za-z]{4}$/.test(type)) return null;
    if (!PNG_DROP.has(type)) parts.push(b.subarray(i, end));
    i = end;
    if (type === "IEND") return concat(parts);
  }
  return null;
}

// WebP: drop EXIF and XMP chunks and clear their VP8X flags; bytes past the
// RIFF size are not kept.
function cleanWebp(b: Uint8Array): Uint8Array | null {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 12) return null;
  const riffEnd = 8 + view.getUint32(4, true);
  if (riffEnd > b.length || riffEnd < 12) return null;
  const chunks: Uint8Array[] = [];
  let i = 12;
  while (i < riffEnd) {
    if (i + 8 > riffEnd) return null;
    const fourcc = String.fromCharCode(...b.subarray(i, i + 4));
    const size = view.getUint32(i + 4, true);
    const end = i + 8 + size + (size % 2);
    if (end > riffEnd) return null;
    if (fourcc !== "EXIF" && fourcc !== "XMP ") {
      const chunk = b.slice(i, end);
      if (fourcc === "VP8X" && chunk.length > 8) chunk[8] = (chunk[8] ?? 0) & ~0x0c;
      chunks.push(chunk);
    }
    i = end;
  }
  const body = concat(chunks);
  const head = new Uint8Array(12);
  head.set(b.subarray(0, 12));
  new DataView(head.buffer).setUint32(4, 4 + body.length, true);
  return concat([head, body]);
}

// Markers of active PDF content. A match refuses the file.
const PDF_ACTIVE = /\/(?:JavaScript|JS|Launch|EmbeddedFile|RichMedia|XFA|SubmitForm|ImportData)\b/;

function checkPdf(b: Uint8Array): Uint8Array | null {
  let text = "";
  for (let i = 0; i < b.length; i += 65536) text += String.fromCharCode(...b.subarray(i, i + 65536));
  if (!text.includes("%%EOF")) return null;
  return PDF_ACTIVE.test(text) ? null : b;
}

// Checks one upload. `declared` is the client's Content-Type; it must equal
// the detected type exactly.
export function inspectEvidence(bytes: Uint8Array, declared: string): SniffResult {
  if (bytes.length === 0 || bytes.length > MAX_EVIDENCE_BYTES) return { ok: false };
  const type = detectType(bytes);
  if (type === null || type !== declared) return { ok: false };
  const cleaned =
    type === "image/jpeg"
      ? cleanJpeg(bytes)
      : type === "image/png"
        ? cleanPng(bytes)
        : type === "image/webp"
          ? cleanWebp(bytes)
          : checkPdf(bytes);
  return cleaned === null ? { ok: false } : { ok: true, type, bytes: cleaned };
}
