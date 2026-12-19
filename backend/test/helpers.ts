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
      r2Buckets: ["SHOP_MEDIA"],
    }),
  );
  const db = (await mf.getD1Database("SHOP_DB")) as unknown as D1Database;
  return { mf, db };
}

// Step 3.3: local D1 plus the private R2 bucket, both in Miniflare.
export async function localStack(): Promise<{ mf: Miniflare; db: D1Database; media: R2Bucket }> {
  const { mf, db } = await localD1();
  const media = (await mf.getR2Bucket("SHOP_MEDIA")) as unknown as R2Bucket;
  return { mf, db, media };
}

// Splits a migration on ";" but keeps a CREATE TRIGGER ... BEGIN ... END
// body together, as wrangler does.
export function splitStatements(sql: string): string[] {
  const out: string[] = [];
  let current = "";
  for (const piece of sql.split(";")) {
    current = current === "" ? piece : `${current};${piece}`;
    const inTrigger = /^\s*CREATE\s+TRIGGER\b/i.test(current) && !/\bEND\s*$/i.test(current.trim());
    if (!inTrigger) {
      if (current.trim() !== "") out.push(current.trim());
      current = "";
    }
  }
  if (current.trim() !== "") out.push(current.trim());
  return out;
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
    const statements = splitStatements(sql).map((s) => db.prepare(s));
    statements.push(db.prepare("INSERT INTO d1_migrations (name) VALUES (?)").bind(file));
    await db.batch(statements);
    ran.push(file);
  }
  return ran;
}

// Holds the first `parties` operation_journal lookups until all of them have
// read, so every caller sees "no prior result" before any batch commits. This
// forces the same-key race deterministically instead of relying on timing.
export function journalLookupBarrier(parties: number) {
  let arrived = 0;
  let release: () => void = () => undefined;
  const open = new Promise<void>((resolve) => (release = resolve));
  return (real: D1Database): D1Database =>
    new Proxy(real, {
      get(target, prop, receiver) {
        if (prop !== "prepare") return Reflect.get(target, prop, receiver) as unknown;
        return (sql: string) => {
          const stmt = target.prepare(sql);
          if (!sql.startsWith("SELECT payload_hash")) return stmt;
          return {
            bind: (...values: unknown[]) => {
              const bound = stmt.bind(...values);
              return {
                first: async <T>() => {
                  const row = await bound.first<T>();
                  if (arrived < parties) {
                    arrived += 1;
                    if (arrived === parties) release();
                    await open;
                  }
                  return row;
                },
              };
            },
          };
        };
      },
    }) as D1Database;
}

// Owner credentials are live only for an active operator row (review fix
// after 3.2), so tests that issue owner tokens create their operators first.
export async function seedOperators(db: D1Database, ids: readonly string[]): Promise<void> {
  for (const id of ids) {
    await db.prepare("INSERT OR IGNORE INTO operators (id, display_name) VALUES (?, ?)").bind(id, `Operator ${id}`).run();
  }
}
