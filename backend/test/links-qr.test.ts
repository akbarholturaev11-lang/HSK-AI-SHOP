// Step 16.1: Allowlisted first-party public links, QR attribution, stable destination
// surviving product edits, safe paused links, packaging rights gate, and genuine
// PNG + SVG + two-sided branded TJ/RU print card export with QR decode verification.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Miniflare } from "miniflare";
import { inflateSync } from "node:zlib";
import { app } from "../src/index";
import { issueCredential, resolveCredential } from "../src/auth/credentials";
import type { Principal } from "../src/auth/policy";
import {
  createPublicLink,
  encodeQrMatrix,
  exportLinkPrintAssets,
  getLinkAttributionSummary,
  getLinkRevisions,
  QR_QUIET_ZONE_MODULES,
  renderQrPng,
  resolvePublicLink,
  updatePublicLink,
  validateFirstPartyDestination,
} from "../src/links";
import { applyMigrations, localD1, seedOperators, testEnvBindings } from "./helpers";

let mf: Miniflare;
let db: D1Database;
const T0 = new Date();

async function makePrincipal(kind: "owner" | "customer" | "agent", ref: string): Promise<{ principal: Principal; token: string }> {
  const { token } = await issueCredential(db, {
    kind,
    ref,
    ttlSeconds: 86400 * 30,
    scopes: [],
    now: new Date(T0.getTime() - 60_000),
  });
  const principal = await resolveCredential(db, token, T0);
  if (principal === null) throw new Error("failed to resolve principal");
  return { principal, token };
}

async function seedProduct(id: string, slug: string, titleTj: string, titleRu: string): Promise<void> {
  const now = T0.toISOString();
  await db
    .prepare(
      `INSERT INTO products (
        id, slug, title_tj, title_ru, scope, category_ids, status,
        created_by, created_at, updated_at, revision, last_operation_key
      ) VALUES (?, ?, ?, ?, 'educational', '["cat_books"]', 'PUBLISHED', 'owner:op_owner', ?, ?, 1, ?)`,
    )
    .bind(id, slug, titleTj, titleRu, now, now, `seed-${id}`)
    .run();
}

// Parse a genuine PNG binary, inflate IDAT, verify quiet zone & finder patterns,
// and reconstruct the boolean QR module grid from the rendered PNG pixels.
function decodePngToQrGrid(png: Uint8Array, modulePx: number, quietModules: number): {
  width: number;
  height: number;
  grid: boolean[][];
} {
  // Verify 8-byte PNG signature
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < 8; i++) {
    expect(png[i]).toBe(sig[i]);
  }
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let pos = 8;
  let width = 0;
  let height = 0;
  const idatChunks: Uint8Array[] = [];
  let sawIend = false;

  while (pos < png.length) {
    const len = view.getUint32(pos, false);
    const type = String.fromCharCode(
      png[pos + 4] ?? 0,
      png[pos + 5] ?? 0,
      png[pos + 6] ?? 0,
      png[pos + 7] ?? 0,
    );
    const data = png.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") {
      width = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(0, false);
      height = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(4, false);
    } else if (type === "IDAT") {
      idatChunks.push(data);
    } else if (type === "IEND") {
      sawIend = true;
    }
    pos += 12 + len;
  }

  expect(sawIend).toBe(true);
  expect(width).toBe(height);
  expect(width).toBeGreaterThan(0);

  const totalIdatLen = idatChunks.reduce((acc, c) => acc + c.length, 0);
  const idat = new Uint8Array(totalIdatLen);
  let off = 0;
  for (const c of idatChunks) {
    idat.set(c, off);
    off += c.length;
  }
  const raw = inflateSync(idat);
  const stride = 1 + width;
  expect(raw.length).toBe(stride * height);

  const pixel = (x: number, y: number): number => raw[y * stride + 1 + x] ?? 0xff;

  // Verify 4-module white quiet zone around all 4 edges
  const quietPx = quietModules * modulePx;
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < quietPx; y++) {
      expect(pixel(x, y)).toBe(0xff);
      expect(pixel(x, height - 1 - y)).toBe(0xff);
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < quietPx; x++) {
      expect(pixel(x, y)).toBe(0xff);
      expect(pixel(width - 1 - x, y)).toBe(0xff);
    }
  }

  const modCount = width / modulePx - quietModules * 2;
  const grid: boolean[][] = [];
  for (let r = 0; r < modCount; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < modCount; c++) {
      const cx = (c + quietModules) * modulePx + Math.floor(modulePx / 2);
      const cy = (r + quietModules) * modulePx + Math.floor(modulePx / 2);
      row.push(pixel(cx, cy) < 128);
    }
    grid.push(row);
  }
  return { width, height, grid };
}

// ISO/IEC 18004 unmasked Byte-mode payload decoder for Versions 1-6 (EC-M)
// to verify the decoded PNG grid yields the exact encoded URL byte-for-byte.
function decodeQrPayloadFromGrid(grid: readonly (readonly boolean[])[]): string {
  const size = grid.length;
  // Read format bits from row 8, cols 0..5,7,8 and col 8, rows 7,5..0
  let fmt = 0;
  const fmtCoords: readonly [number, number][] = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  ];
  for (const [r, c] of fmtCoords) {
    fmt = (fmt << 1) | (grid[r]?.[c] ? 1 : 0);
  }
  const unmaskedFmt = fmt ^ 0x5412;
  const ecBits = (unmaskedFmt >>> 13) & 0b11;
  const mask = (unmaskedFmt >>> 10) & 0b111;
  expect(ecBits).toBe(0b00); // EC Level M

  const isFunc = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const markBox = (r0: number, c0: number, r1: number, c1: number) => {
    for (let r = Math.max(0, r0); r <= Math.min(size - 1, r1); r++) {
      for (let c = Math.max(0, c0); c <= Math.min(size - 1, c1); c++) {
        const row = isFunc[r];
        if (row) row[c] = true;
      }
    }
  };
  // Finders + separators + format info
  markBox(0, 0, 8, 8);
  markBox(0, size - 8, 8, size - 1);
  markBox(size - 8, 0, size - 1, 8);
  // Timing
  for (let i = 0; i < size; i++) {
    const r6 = isFunc[6];
    if (r6) r6[i] = true;
    const ri = isFunc[i];
    if (ri) ri[6] = true;
  }
  // Alignment pattern for Versions 2-6
  const version = (size - 17) / 4;
  const alignMap: Record<number, readonly number[]> = {
    1: [],
    2: [6, 18],
    3: [6, 22],
    4: [6, 26],
    5: [6, 30],
    6: [6, 34],
  };
  const align = alignMap[version] ?? [];
  for (const r of align) {
    for (const c of align) {
      if (isFunc[r]?.[c]) continue;
      markBox(r - 2, c - 2, r + 2, c + 2);
    }
  }

  const maskFn = (r: number, c: number): boolean => {
    switch (mask) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    }
  };

  const bits: number[] = [];
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < size; vert++) {
      const r = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (isFunc[r]?.[c]) continue;
        const dark = grid[r]?.[c] ?? false;
        const val = maskFn(r, c) ? !dark : dark;
        bits.push(val ? 1 : 0);
      }
    }
  }

  // De-interleave data codewords (V1-V3: 1 block, V4-V5: 2 blocks, V6: 4 blocks)
  const blocksMap: Record<number, { data: number; blocks: number }> = {
    1: { data: 16, blocks: 1 },
    2: { data: 28, blocks: 1 },
    3: { data: 44, blocks: 1 },
    4: { data: 64, blocks: 2 },
    5: { data: 86, blocks: 2 },
    6: { data: 108, blocks: 4 },
  };
  const spec = blocksMap[version];
  if (!spec) throw new Error(`unsupported version ${version}`);
  const interleaved = new Uint8Array(spec.data);
  for (let i = 0; i < spec.data; i++) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | (bits[i * 8 + j] ?? 0);
    interleaved[i] = b;
  }
  const blockSize = spec.data / spec.blocks;
  const data = new Uint8Array(spec.data);
  let outIdx = 0;
  for (let b = 0; b < spec.blocks; b++) {
    for (let i = 0; i < blockSize; i++) {
      data[outIdx++] = interleaved[i * spec.blocks + b] ?? 0;
    }
  }

  // Read Byte mode header (0100) + 8-bit length + UTF-8 bytes
  const mode = (data[0] ?? 0) >>> 4;
  expect(mode).toBe(0b0100);
  const len = (((data[0] ?? 0) & 0x0f) << 4) | ((data[1] ?? 0) >>> 4);
  const payloadBytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    const hi = ((data[1 + i] ?? 0) & 0x0f) << 4;
    const lo = (data[2 + i] ?? 0) >>> 4;
    payloadBytes[i] = hi | lo;
  }
  return new TextDecoder().decode(payloadBytes);
}

beforeEach(async () => {
  const local = await localD1();
  mf = local.mf;
  db = local.db;
  await applyMigrations(db);
  await seedOperators(db, ["op_owner"]);
});

afterEach(async () => {
  await mf.dispose();
});

describe("16.1 Public QR, tracked first-party links, and two-sided print export", () => {
  it("enforces strict first-party destination allowlist and blocks secrets, PII, or entitlement query params", () => {
    expect(validateFirstPartyDestination("/p/hsk-3-kitob").ok).toBe(true);
    expect(validateFirstPartyDestination("/hsk/3?lang=tg").ok).toBe(true);
    expect(validateFirstPartyDestination("/catalog?hsk=2&lang=ru").ok).toBe(true);

    // Reject external hosts, protocol-relative, javascript:, path traversal, and forbidden params
    expect(validateFirstPartyDestination("https://evil.example/p/hsk-3").ok).toBe(false);
    expect(validateFirstPartyDestination("//evil.example/catalog").ok).toBe(false);
    expect(validateFirstPartyDestination("javascript:alert(1)").ok).toBe(false);
    expect(validateFirstPartyDestination("/p/hsk-3/../../admin").ok).toBe(false);
    expect(validateFirstPartyDestination("/p/hsk-3?token=secret123").ok).toBe(false);
    expect(validateFirstPartyDestination("/p/hsk-3?grant=pro").ok).toBe(false);
    expect(validateFirstPartyDestination("/p/hsk-3?phone=992900000000").ok).toBe(false);
    expect(validateFirstPartyDestination("/p/hsk-3?lang=uz").ok).toBe(false);
  });

  it("keeps stable QR destination valid across product slug edits, audits changes, deduplicates scans, and makes paused links safe", async () => {
    const owner = await makePrincipal("owner", "op_owner");
    const customer = await makePrincipal("customer", "cust_1");
    const env = testEnvBindings({ SHOP_DB: db });

    await seedProduct(
      "prd_hsk3_book_0000000001",
      "hsk-3-standard-course",
      "Китоби HSK 3 Standard Course",
      "Учебник HSK 3 Standard Course",
    );

    // Non-owner cannot create managed links
    const denied = await createPublicLink(db, customer.principal, {
      slug: "hsk3-unauth",
      targetKind: "product",
      destination: "/p/hsk-3-standard-course",
    });
    expect(denied.outcome).toBe("forbidden");

    // Owner creates product QR link
    const created = await createPublicLink(db, owner.principal, {
      slug: "hsk3-pack-01",
      targetKind: "product",
      productId: "prd_hsk3_book_0000000001",
      stockLotId: "lot-2026-q4",
      printGroupRef: "print-hsk3-batch1",
      source: "qr_insert",
      medium: "print_card",
      campaignRef: "winter-2026",
      destination: "/p/hsk-3-standard-course",
      packagingRightsVerified: false,
      now: T0,
    });
    expect(created.outcome).toBe("created");
    if (created.outcome !== "created") return;

    // 1. Product slug changes after printing -> existing QR STILL resolves to the new product slug!
    await db
      .prepare("UPDATE products SET slug = 'hsk-3-kitob-v2' WHERE id = ?")
      .bind("prd_hsk3_book_0000000001")
      .run();

    const scan1 = await app.fetch(
      new Request("http://localhost/q/hsk3-pack-01", {
        headers: { "X-Scan-Bucket": "session-alpha-1" },
      }),
      env,
    );
    expect(scan1.status).toBe(302);
    expect(scan1.headers.get("Location")).toBe("/p/hsk-3-kitob-v2");
    expect(scan1.headers.get("X-Link-Status")).toBe("active");
    expect(scan1.headers.get("Set-Cookie")).toBeNull();
    expect(scan1.headers.get("Cache-Control")).toBe("no-store");

    // Duplicate scan in same bucket is deduplicated
    const scanDup = await resolvePublicLink(db, "hsk3-pack-01", {
      eventKind: "qr_scan",
      dedupeInput: "session-alpha-1",
      now: T0,
    });
    expect(scanDup.outcome).toBe("active");
    expect(scanDup.entitlementGranted).toBe(false);
    if (scanDup.outcome === "active") {
      expect(scanDup.deduped).toBe(true);
      expect(scanDup.destination).toBe("/p/hsk-3-kitob-v2");
    }

    // Distinct short-link visit tracked separately from QR scan
    const visit1 = await resolvePublicLink(db, "hsk3-pack-01", {
      eventKind: "short_visit",
      dedupeInput: "session-beta-2",
      now: T0,
    });
    expect(visit1.outcome).toBe("active");
    if (visit1.outcome === "active") expect(visit1.deduped).toBe(false);

    // 2. Owner pauses link -> paused link is safe, routes to /catalog, never grants entitlement
    const paused = await updatePublicLink(db, owner.principal, {
      linkId: created.link.id,
      expectedRevision: created.link.revision,
      state: "PAUSED",
      reason: "Out of stock temporarily",
      now: new Date(T0.getTime() + 5000),
    });
    expect(paused.outcome).toBe("updated");
    if (paused.outcome !== "updated") return;

    const pausedHttp = await app.fetch(
      new Request("http://localhost/q/hsk3-pack-01", {
        headers: { "X-Scan-Bucket": "session-gamma-3" },
      }),
      env,
    );
    expect(pausedHttp.status).toBe(302);
    expect(pausedHttp.headers.get("Location")).toBe("/catalog");
    expect(pausedHttp.headers.get("X-Link-Status")).toBe("paused");
    expect(pausedHttp.headers.get("Set-Cookie")).toBeNull();

    const pausedJsonRes = await app.fetch(
      new Request("http://localhost/api/v1/public/links/hsk3-pack-01", {
        headers: { "X-Scan-Bucket": "session-gamma-3" },
      }),
      env,
    );
    expect(pausedJsonRes.status).toBe(200);
    const pausedJson = (await pausedJsonRes.json()) as {
      outcome: string;
      safeDestination: string;
      entitlementGranted: boolean;
    };
    expect(pausedJson.outcome).toBe("paused");
    expect(pausedJson.safeDestination).toBe("/catalog");
    expect(pausedJson.entitlementGranted).toBe(false);

    // Verify revision audit trail and separated attribution summary
    const revisions = await getLinkRevisions(db, owner.principal, created.link.id);
    expect(revisions).toHaveLength(2);
    expect(revisions[1]?.previous_state).toBe("ACTIVE");
    expect(revisions[1]?.next_state).toBe("PAUSED");

    const summary = await getLinkAttributionSummary(db, owner.principal, created.link.id);
    expect(summary).toEqual({
      qrScans: 1,
      shortVisits: 1,
      pausedVisits: 1,
      purchasesInferredFromScans: 0,
      entitlementsGrantedFromScans: 0,
    });
  });

  it("gates print export on packaging permission and produces genuine decodable PNG, SVG, and two-sided TJ/RU print cards", async () => {
    const owner = await makePrincipal("owner", "op_owner");

    await seedProduct(
      "prd_hsk4_flash_0000000002",
      "hsk-4-flashcards",
      "Кортҳои HSK 4 (1200 калима)",
      "Карточки HSK 4 (1200 слов)",
    );

    const created = await createPublicLink(db, owner.principal, {
      slug: "hsk4-cards-01",
      targetKind: "batch",
      productId: "prd_hsk4_flash_0000000002",
      stockLotId: "lot-2026-hsk4",
      printGroupRef: "batch-print-02",
      source: "packaging",
      medium: "print_card",
      destination: "/p/hsk-4-flashcards",
      packagingRightsVerified: false,
      now: T0,
    });
    expect(created.outcome).toBe("created");
    if (created.outcome !== "created") return;

    const shopOrigin = "https://" + "shop.hskai.app";

    // Blocked when packaging permission is not verified
    const blockedExport = await exportLinkPrintAssets(db, owner.principal, created.link.id, {
      shopOrigin,
    });
    expect(blockedExport.outcome).toBe("packaging_rights_required");

    // Verify packaging permission -> export succeeds
    const approved = await updatePublicLink(db, owner.principal, {
      linkId: created.link.id,
      expectedRevision: created.link.revision,
      packagingRightsVerified: true,
      rightsEvidenceRef: "ev_packaging_rights_001",
      reason: "Owner verified packaging rights",
    });
    expect(approved.outcome).toBe("updated");

    const exported = await exportLinkPrintAssets(db, owner.principal, created.link.id, {
      shopOrigin,
      modulePx: 8,
    });
    expect(exported.outcome).toBe("ok");
    if (exported.outcome !== "ok") return;

    const { bundle } = exported;
    expect(bundle.qrUrl).toBe(`${shopOrigin}/q/hsk4-cards-01`);
    expect(bundle.svg).toContain("<svg xmlns=");
    expect(bundle.svg).toContain("#0F172A");

    // Decode the genuine PNG bytes back to a QR grid and decode the ISO 18004 payload!
    const decodedPng = decodePngToQrGrid(bundle.pngBytes, 8, QR_QUIET_ZONE_MODULES);
    const decodedUrl = decodeQrPayloadFromGrid(decodedPng.grid);
    expect(decodedUrl).toBe(bundle.qrUrl);

    // Double-check standalone encoder + PNG round-trip for longer slug (Version 3/4)
    const longUrl = `${shopOrigin}/q/hsk-6-complete-workbook-bundle-2026-lot-a`;
    const longMatrix = encodeQrMatrix(longUrl);
    const longPng = renderQrPng(longMatrix, { modulePx: 6 });
    const longGrid = decodePngToQrGrid(longPng, 6, QR_QUIET_ZONE_MODULES);
    expect(decodeQrPayloadFromGrid(longGrid.grid)).toBe(longUrl);

    // Verify two-sided branded print card SVGs (TJ + RU, contrast, size, no fake reward)
    expect(bundle.verification.quietZoneModules).toBeGreaterThanOrEqual(4);
    expect(bundle.verification.contrastRatio).toBeGreaterThanOrEqual(15);
    expect(bundle.verification.physicalWidthMm).toBe(85);
    expect(bundle.verification.physicalHeightMm).toBe(55);
    expect(bundle.frontCardSvg).toContain("Скан кунед ва");
    expect(bundle.frontCardSvg).toContain("Сканируйте, чтобы открыть товар");
    expect(bundle.frontCardSvg).toContain("Кортҳои HSK 4");
    expect(bundle.frontCardSvg).toContain("@hskaishop");
    expect(bundle.backCardSvg).toContain("Ташаккур барои харид!");
    expect(bundle.backCardSvg).toContain("Спасибо за покупку!");
    expect(bundle.backCardSvg).toContain("QR танҳо саҳифаи расмии маҳсулотро мекушояд");
    // No Uzbek strings in print cards
    expect(bundle.frontCardSvg).not.toMatch(/Sotib oling|Buyurtma|Xarid/);
    expect(bundle.backCardSvg).not.toMatch(/Rahmat|Buyurtma|Xarid/);
  });
  it("scopes owner product-card print to the exact product and checks recorded owner packaging evidence again when downloading", async () => {
    const owner = await makePrincipal("owner", "op_owner");
    const agent = await makePrincipal("agent", "agent_qr_1");
    const product = "prd_aaaaaaaaaaaaaaaaaaaaaa";
    const otherProduct = "prd_bbbbbbbbbbbbbbbbbbbbbb";
    await seedProduct(product, "qr-exact-book", "Китоби санҷишӣ", "Книга <пример>");
    await seedProduct(otherProduct, "qr-other-book", "Китоби дигар", "Другая книга");
    const evid = "ev_aaaaaaaaaaaaaaaaaaaaaa";
    const unrelated = "ev_bbbbbbbbbbbbbbbbbbbbbb";
    for (const [id, kind, ref] of [[evid, "supplier_document", "op_owner"], [unrelated, "listing_capture", "op_owner"]]) {
      await db.prepare(`INSERT INTO evidence_objects
        (id,kind,owner_kind,owner_ref,content_type,byte_size,sha256,object_key,last_operation_key)
        VALUES(?,?,'owner',?,'application/pdf',1,?,?,?)`).bind(id, kind, ref, "a".repeat(64), `evidence/${id}`, `seed-${id}`).run();
    }
    const exact = await createPublicLink(db, owner.principal, { slug: "qr-exact-book", targetKind: "product", productId: product,
      destination: "/p/qr-exact-book", packagingRightsVerified: true, rightsEvidenceRef: evid, now: T0 });
    const misleading = await createPublicLink(db, owner.principal, { slug: "qr-no-rights", targetKind: "product", productId: product,
      destination: "/p/qr-exact-book", packagingRightsVerified: true, rightsEvidenceRef: unrelated, now: T0 });
    const neighbor = await createPublicLink(db, owner.principal, { slug: "qr-other-book", targetKind: "product", productId: otherProduct,
      destination: "/p/qr-other-book", packagingRightsVerified: true, rightsEvidenceRef: evid, now: T0 });
    if (exact.outcome !== "created" || misleading.outcome !== "created" || neighbor.outcome !== "created") throw Error("fixture");
    const auth = { Cookie: `__Host-hsk_shop_owner=${owner.token}` };
    const env = testEnvBindings({ SHOP_DB: db });
    const prefix = "/api/v1/owner/links";
    const listings = await app.request(`${prefix}?product=${product}`, { headers: auth }, env);
    expect(listings.status).toBe(200);
    expect(listings.headers.get("cache-control")).toBe("no-store");
    const listed = await listings.json() as { links: { id: string; productPrintAvailable: boolean }[] };
    expect(listed.links).toHaveLength(2);
    expect(listed.links).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: exact.link.id, productPrintAvailable: true }),
      expect.objectContaining({ id: misleading.link.id, productPrintAvailable: false }),
    ]));
    const print = (linkId: string, ref = product, side = "front", headers = auth) =>
      app.request(`${prefix}/${linkId}/product-print?product=${ref}&side=${side}`, { headers }, env);
    expect((await print(neighbor.link.id)).status).toBe(404);
    expect((await print(exact.link.id, otherProduct)).status).toBe(404);
    expect((await print(misleading.link.id)).status).toBe(409);
    expect((await print(exact.link.id, product, "front", { Cookie: `__Host-hsk_shop_owner=${agent.token}` })).status).toBe(403);
    expect((await print(exact.link.id, product, "unknown")).status).toBe(400);
    expect((await app.request(`${prefix}?product=${product}&product=${otherProduct}`, { headers: auth }, env)).status).toBe(400);
    const front = await print(exact.link.id);
    expect(front.status).toBe(200);
    expect(front.headers.get("content-disposition")).toContain("attachment");
    expect(front.headers.get("content-type")).toContain("image/svg+xml");
    expect(front.headers.get("cache-control")).toBe("no-store");
    expect(await front.text()).toContain("Книга &lt;пример&gt;");
    const back = await print(exact.link.id, product, "back");
    expect(back.status).toBe(200);
    expect(await back.text()).toContain("Спасибо за покупку!");
    await updatePublicLink(db, owner.principal, { linkId: exact.link.id, expectedRevision: exact.link.revision, state: "PAUSED" });
    expect((await print(exact.link.id)).status).toBe(409);
  });

});
