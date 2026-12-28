// Synthetic MP4 files and a small catalog for the product video tests.
import { createHash } from "node:crypto";

const text = (s: string) => new TextEncoder().encode(s);
const join = (...parts: Uint8Array[]) => new Uint8Array(Buffer.concat(parts));
function box(type: string, ...body: Uint8Array[]): Uint8Array {
  const content = join(...body);
  const head = new Uint8Array(8);
  new DataView(head.buffer).setUint32(0, 8 + content.length);
  head.set(text(type), 4);
  return join(head, content);
}
const zeros = (n: number) => new Uint8Array(n);
const u32 = (...values: number[]) => {
  const out = new Uint8Array(values.length * 4);
  values.forEach((v, i) => new DataView(out.buffer).setUint32(i * 4, v));
  return out;
};

export interface Mp4Options {
  seconds?: number;
  video?: string;
  profile?: number;
  audio?: "aac" | "mp3" | "opus" | "none";
  order?: "fast" | "slow";
  brand?: string;
  extraMoov?: Uint8Array;
  mediaBytes?: number;
}

const track = (handler: string, entry: Uint8Array) => box("trak", box("mdia",
  box("hdlr", zeros(8), text(handler), zeros(12)),
  box("minf", box("stbl", box("stsd", u32(0, 1), entry)))));

export function mp4(o: Mp4Options = {}): Uint8Array {
  const picture = box(o.video ?? "avc1", zeros(78), box("avcC", new Uint8Array([1, o.profile ?? 100, 0, 31])));
  const objectType = o.audio === "mp3" ? 0x6b : 0x40;
  const sound = o.audio === "opus" ? box("Opus", zeros(28))
    : box("mp4a", zeros(28), box("esds", zeros(4), new Uint8Array([0x03, 0x80, 0x80, 0x80, 0x22, 0, 1, 0, 0x04, 0x80, 0x80, 0x80, 0x14, objectType, 0x15])));
  const moov = box("moov",
    box("mvhd", u32(0, 0, 0, 1000, Math.round((o.seconds ?? 20) * 1000)), zeros(80)),
    track("vide", picture), ...(o.audio === "none" ? [] : [track("soun", sound)]), o.extraMoov ?? zeros(0));
  const ftyp = box("ftyp", text(o.brand ?? "isom"), u32(512), text("isomavc1mp41"));
  const mdat = box("mdat", new Uint8Array(o.mediaBytes ?? 4096).map((_, i) => i % 251));
  return o.order === "slow" ? join(ftyp, mdat, moov) : join(ftyp, moov, mdat);
}
export const mvex = box("mvex", zeros(8));

export const contentDigest = (bytes: Uint8Array) => `sha-256=:${createHash("sha256").update(bytes).digest("base64")}:`;

// Miniflare's bucket proxy takes no stream of unknown length outside workerd,
// so a test bucket collects the request body first. The real stream is
// exercised against a running Worker (see the pull request).
export function collectingBucket(real: R2Bucket): R2Bucket {
  return new Proxy(real, {
    get(target, prop, receiver) {
      if (prop !== "put") {
        const value = Reflect.get(target, prop, receiver) as unknown;
        return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
      }
      return async (key: string, body: ReadableStream, options?: R2PutOptions) =>
        target.put(key, await new Response(body as unknown as BodyInit).arrayBuffer(), options);
    },
  });
}

export const id22 = (kind: string, name: string) => `${kind}_${name.padStart(22, "a")}`;

export interface SeedProduct {
  name: string;
  titleTj?: string;
  titleRu?: string;
  tags?: string[];
  status?: string;
  scope?: string;
  url?: string | null;
  expires?: string;
  stock?: number;
  china?: boolean;
}

// Product, one SKU and its offers, as rows: these tests are about reading them.
export function seedProduct(db: D1Database, p: SeedProduct, now = new Date()): D1PreparedStatement[] {
  const at = new Date(now.getTime() - 60_000).toISOString();
  const until = p.expires ?? new Date(now.getTime() + 3 * 3600_000).toISOString();
  const product = id22("prd", p.name);
  const sku = id22("sku", p.name);
  const n = String([...p.name].reduce((sum, ch) => sum * 31 % 1_000_003 + ch.charCodeAt(0), 7));
  const url = p.url === undefined ? `https://laklak.tj/tg/products/9${n}` : p.url;
  const scope = p.scope ?? "educational";
  return [
    db.prepare(`INSERT INTO products (id,slug,title_tj,title_ru,scope,category_ids,tags,status,created_by,created_at,updated_at,last_operation_key)
      VALUES (?,?,?,?,?,?,?,?,'fixture',?,?,?)`)
      .bind(product, `v-${p.name}`, p.titleTj ?? `Дафтар ${p.name}`, p.titleRu ?? `Тетрадь ${p.name}`, scope,
        scope === "educational" ? '["cat_writing"]' : "[]", JSON.stringify([...(p.tags ?? [])].sort()), p.status ?? "PUBLISHED", at, at, `op_p_${p.name}`),
    db.prepare(`INSERT INTO skus (id,product_id,variant_key,pack_qty,status,created_by,created_at,updated_at,last_operation_key)
      VALUES (?,?,'pack=1',1,'ACTIVE','fixture',?,?,?)`).bind(sku, product, at, at, `op_s_${p.name}`),
    ...(url === null ? [] : [db.prepare(`INSERT INTO offers (id,sku_id,channel,status,price_tjs_minor,availability_state,available_qty,destination_ref,observed_at,expires_at,created_by,created_at,updated_at,last_operation_key)
      VALUES (?,?,'laklak','PUBLISHED',3900,?,?,?,?,?,'fixture',?,?,?)`)
      .bind(id22("ofr", `l-${p.name}`), sku, p.stock === 0 ? "out_of_stock" : "in_stock", p.stock ?? 2, url, at, until, at, at, `op_l_${p.name}`)]),
    ...(p.china === true ? [db.prepare(`INSERT INTO offers (id,sku_id,channel,status,price_tjs_minor,availability_state,available_qty,eta_min_days,eta_max_days,observed_at,expires_at,created_by,created_at,updated_at,last_operation_key)
      VALUES (?,?,'china','PUBLISHED',4500,'in_stock',2,7,12,?,?,'fixture',?,?,?)`)
      .bind(id22("ofr", `c-${p.name}`), sku, at, until, at, at, `op_c_${p.name}`)] : []),
  ];
}

export function seedVideo(db: D1Database, product: string, name: string, status = "APPROVED", at = "2026-12-24T08:00:00.000Z"): D1PreparedStatement {
  return db.prepare(`INSERT INTO product_videos (id,product_id,object_key,sha256,byte_size,duration_seconds,languages,rights_state,status,created_by,created_at,updated_at,last_operation_key)
    VALUES (?,?,?,?,1000,20,'["tj","ru"]','VERIFIED_OWNED',?,'fixture',?,?,?)`)
    .bind(id22("vid", name), id22("prd", product), `video/${name}.mp4`, "a".repeat(64), status, at, at, `op_v_${name}`);
}

export function seedPhoto(db: D1Database, sku: string, name: string, status = "APPROVED", order = 0, at = "2026-12-24T08:00:00.000Z"): D1PreparedStatement[] {
  return [
    db.prepare(`INSERT INTO evidence_objects (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,created_at,last_operation_key)
      VALUES (?,'listing_capture','owner','fixture','image/png',1000,?,?,?,?)`).bind(id22("ev", name), "b".repeat(64), `evidence/${name}`, at, `op_e_${name}`),
    db.prepare(`INSERT INTO sku_media (id,sku_id,evidence_id,rights_state,accuracy_state,status,alt_tj,alt_ru,webp_object_key,webp_width,webp_height,webp_byte_size,webp_sha256,sort_order,created_by,created_at,updated_at,last_operation_key)
      VALUES (?,?,?,'VERIFIED_OWNED','APPROVED',?,'Акс','Фото',?,512,512,1000,?,?,'fixture',?,?,?)`)
      .bind(id22("med", name), id22("sku", sku), id22("ev", name), status, `media/${name}.webp`, "c".repeat(64), order, at, at, `op_m_${name}`),
  ];
}
