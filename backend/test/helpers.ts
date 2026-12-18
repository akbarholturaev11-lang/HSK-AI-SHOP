import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

const here = dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS_DIR = join(here, "../../migrations");
export const WRANGLER_CONFIG = join(here, "../wrangler.jsonc");

// Minimal JSONC reader for our own config: full-line // comments only.
export function readWranglerConfig(): Record<string, unknown> {
  const text = readFileSync(WRANGLER_CONFIG, "utf8")
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n");
  return JSON.parse(text) as Record<string, unknown>;
}

// Local test bindings only. No network, no parent resources.
export function testEnvBindings(overrides: Record<string, unknown> = {}) {
  return {
    SHOP_DB: {},
    SHOP_MEDIA: {},
    SHOP_ENV: "test",
    RELEASE_FLAGS: "{}",
    SHOP_ORIGIN: "http://localhost:5173",
    ...overrides,
  } as Record<string, unknown>;
}

export async function localD1(): Promise<{ mf: Miniflare; db: D1Database }> {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      compatibilityDate: "2026-12-01",
      script: "export default { fetch() { return new Response(null, { status: 404 }); } }",
      d1Databases: ["SHOP_DB"],
    }),
  );
  const db = (await mf.getD1Database("SHOP_DB")) as unknown as D1Database;
  return { mf, db };
}

// Fixture runner compatible with wrangler's d1_migrations bookkeeping.
export async function applyMigrations(db: D1Database): Promise<string[]> {
  await db
    .prepare(
      "CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)",
    )
    .run();
  const applied = new Set(
    (await db.prepare("SELECT name FROM d1_migrations").all<{ name: string }>()).results.map(
      (r) => r.name,
    ),
  );
  const ran: string[] = [];
  for (const file of readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort()) {
    if (applied.has(file)) continue;
    const sql = readFileSync(join(MIGRATIONS_DIR, file), "utf8")
      .split("\n")
      .filter((line) => !line.trimStart().startsWith("--"))
      .join("\n");
    const statements = sql
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => db.prepare(s));
    statements.push(db.prepare("INSERT INTO d1_migrations (name) VALUES (?)").bind(file));
    await db.batch(statements);
    ran.push(file);
  }
  return ran;
}
