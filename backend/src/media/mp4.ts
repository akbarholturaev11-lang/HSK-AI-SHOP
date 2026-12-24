// Product video file check (PLAN S12.04g). Reads only the box headers and the
// movie header from storage, never the whole file:
//   - MP4 whose movie header comes before the picture data, so a phone can
//     start it while it downloads;
//   - one H.264 picture track in a profile phones play, and AAC sound if there
//     is a sound track at all;
//   - length 5–120 seconds, taken from the file, never from the client.
// Nothing is converted here: a file that does not fit is refused with a reason.
import type { VideoRejection } from "@hsk-ai-shop/shared";

export const MAX_VIDEO_BYTES = 20 * 1024 * 1024;
export const MIN_VIDEO_SECONDS = 5;
export const MAX_VIDEO_SECONDS = 120;
// The movie header of a two-minute clip is far smaller than this.
const MAX_MOOV_BYTES = 2 * 1024 * 1024;
const MAX_TOP_LEVEL_BOXES = 64;
// Constrained Baseline/Baseline, Main, Extended and High, all 8-bit 4:2:0.
const H264_PROFILES = new Set([66, 77, 88, 100]);
const AAC_OBJECT_TYPE = 0x40;

export type Mp4Result = { ok: true; durationSeconds: number } | { ok: false; reason: VideoRejection };
// Returns exactly the bytes asked for, or fewer at the end of the file.
export type ReadRange = (offset: number, length: number) => Promise<Uint8Array>;

interface Box { type: string; body: Uint8Array }
class BadMp4 extends Error {}

const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const fourcc = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 4));

// Header of the box at `at`. `limit` is where the parent ends. null: not a box.
function boxHeader(b: Uint8Array, at: number, room: number): { type: string; header: number; size: number } | null {
  if (b.length < at + 8) return null;
  const v = view(b);
  const type = fourcc(b, at + 4);
  if (!/^[\x20-\x7e\xa9]{4}$/.test(type)) return null;
  const small = v.getUint32(at);
  if (small === 1) {
    if (b.length < at + 16) return null;
    const size = Number(v.getBigUint64(at + 8));
    return size < 16 || size > room ? null : { type, header: 16, size };
  }
  const size = small === 0 ? room : small;
  return size < 8 || size > room ? null : { type, header: 8, size };
}

function children(b: Uint8Array, from = 0): Box[] {
  const out: Box[] = [];
  for (let at = from; at < b.length;) {
    // QuickTime writers may end a container with four zero bytes.
    if (b.length - at < 8) break;
    const head = boxHeader(b, at, b.length - at);
    if (head === null) throw new BadMp4();
    out.push({ type: head.type, body: b.subarray(at + head.header, at + head.size) });
    at += head.size;
  }
  return out;
}

const child = (b: Uint8Array, type: string, from = 0): Uint8Array => {
  const found = children(b, from).find((box) => box.type === type);
  if (found === undefined) throw new BadMp4();
  return found.body;
};

function durationOf(mvhd: Uint8Array): number {
  const v = view(mvhd);
  const long = v.getUint8(0) === 1;
  const scale = v.getUint32(long ? 20 : 12);
  const units = long ? Number(v.getBigUint64(24)) : v.getUint32(16);
  if (scale === 0) throw new BadMp4();
  return units / scale;
}

// The first sample description of a track: its codec name and its content.
function sampleEntry(mdia: Uint8Array): Box {
  const stsd = child(child(child(mdia, "minf"), "stbl"), "stsd");
  const entry = children(stsd, 8)[0];
  if (entry === undefined) throw new BadMp4();
  return entry;
}

function isPlayableH264(entry: Box): boolean {
  if (entry.type !== "avc1" && entry.type !== "avc3") return false;
  const avcC = child(entry.body, "avcC", 78);
  return H264_PROFILES.has(view(avcC).getUint8(1));
}

// The object type of an MPEG-4 audio entry, from its esds descriptor chain.
function isAac(entry: Box): boolean {
  if (entry.type !== "mp4a") return false;
  // A QuickTime version 1 sound entry carries 16 more bytes.
  const esds = child(entry.body, "esds", view(entry.body).getUint16(8) === 1 ? 44 : 28);
  let at = 4;
  const descriptor = (tag: number) => {
    if (esds[at] !== tag) throw new BadMp4();
    at += 1;
    while (((esds[at] ?? 0) & 0x80) !== 0) at += 1;
    at += 1;
  };
  descriptor(0x03);
  const flags = esds[at + 2] ?? 0;
  if ((flags & 0xe0) !== 0) return false; // Optional fields no phone export writes.
  at += 3;
  descriptor(0x04);
  return esds[at] === AAC_OBJECT_TYPE;
}

function inspectMovie(moov: Uint8Array): Mp4Result {
  const boxes = children(moov);
  // A fragmented file keeps its pictures and length elsewhere.
  if (boxes.some((box) => box.type === "mvex")) return { ok: false, reason: "not_mp4" };
  let pictures = 0;
  for (const trak of boxes.filter((box) => box.type === "trak")) {
    const mdia = child(trak.body, "mdia");
    const handler = fourcc(child(mdia, "hdlr"), 8);
    if (handler === "vide") {
      if (!isPlayableH264(sampleEntry(mdia))) return { ok: false, reason: "video_codec" };
      pictures += 1;
    } else if (handler === "soun" && !isAac(sampleEntry(mdia))) {
      return { ok: false, reason: "audio_codec" };
    }
  }
  if (pictures !== 1) return { ok: false, reason: "video_codec" };
  const seconds = durationOf(child(moov, "mvhd"));
  if (seconds < MIN_VIDEO_SECONDS) return { ok: false, reason: "too_short" };
  if (seconds > MAX_VIDEO_SECONDS) return { ok: false, reason: "too_long" };
  return { ok: true, durationSeconds: Math.ceil(seconds) };
}

export async function inspectMp4(size: number, read: ReadRange): Promise<Mp4Result> {
  const notMp4 = { ok: false, reason: "not_mp4" } as const;
  let moov: Uint8Array | null = null;
  let media = false;
  let at = 0;
  try {
    for (let n = 0; at < size; n += 1) {
      const head = n < MAX_TOP_LEVEL_BOXES ? boxHeader(await read(at, 16), 0, size - at) : null;
      // The first box names the format; a box larger than the file is a cut upload.
      if (head === null || (n === 0 && head.type !== "ftyp")) return notMp4;
      // A QuickTime movie renamed to .mp4 does not play on every phone.
      if (n === 0 && fourcc(await read(at + head.header, 4), 0) === "qt  ") return notMp4;
      if (head.type === "moov") {
        if (media) return { ok: false, reason: "not_faststart" };
        if (moov !== null || head.size > MAX_MOOV_BYTES) return notMp4;
        moov = await read(at + head.header, head.size - head.header);
        if (moov.length !== head.size - head.header) return notMp4;
      } else if (head.type === "mdat") {
        media = true;
      }
      at += head.size;
    }
    return moov === null || !media ? notMp4 : inspectMovie(moov);
  } catch (err) {
    // Every offset above is read through DataView, which throws past the end.
    if (err instanceof BadMp4 || err instanceof RangeError) return notMp4;
    throw err;
  }
}
