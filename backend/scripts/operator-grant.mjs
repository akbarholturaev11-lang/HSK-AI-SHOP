// Step 3.2. Local command that creates an operator (first run) and a
// one-time passkey enrollment grant valid for 3 minutes. The owner runs it
// on their own machine; the link it prints opens the enrollment screen.
// Works against the local D1 only: it refuses any SHOP_ENV other than local.
// With --print-sql it touches no database at all: it prints the statements for
// the owner to run in the production D1 console, and a link valid 15 minutes.
//
//   npm run -w backend operator:grant -- --name "Akbarshoh"      first operator
//   npm run -w backend operator:grant -- --operator <id>          another passkey
//   ... --parent-subject <id>   step 4.5: also link the operator to its owner
//                               account in the parent Admin PWA (bridge)
//   ... --print-sql             production: print SQL instead of writing
//
// The grant token is shown once, in the URL fragment, so it never reaches a
// server log. Only its SHA-256 digest is stored.
import { getPlatformProxy } from "wrangler";
import { webcrypto as crypto } from "node:crypto";

const GRANT_TTL_MS = 3 * 60 * 1000;
const args = process.argv.slice(2);
const arg = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

function base64url(bytes) {
  return Buffer.from(bytes).toString("base64url");
}
async function digest(token) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Buffer.from(hash).toString("hex");
}

const parentSubjectPattern = /^[A-Za-z0-9:._-]{1,128}$/;

if (args.includes("--print-sql")) {
  const existing = arg("--operator"), name = arg("--name"), subject = arg("--parent-subject");
  if (existing ? !/^[A-Za-z0-9_-]{1,64}$/.test(existing) : !name || name.length > 80) {
    throw new Error('give --name "Display name" (1–80 characters) or --operator <id>');
  }
  if (subject !== undefined && !parentSubjectPattern.test(subject)) throw new Error("--parent-subject: 1–128 of A-Z a-z 0-9 : . _ -");
  const operatorId = existing ?? crypto.randomUUID();
  const quote = (value) => `'${value.replaceAll("'", "''")}'`;
  const token = "hskg_" + base64url(crypto.getRandomValues(new Uint8Array(32)));
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  console.log([
    ...(existing ? [] : [`INSERT INTO operators (id, display_name) VALUES (${quote(operatorId)}, ${quote(name)});`]),
    ...(subject === undefined ? [] : [`UPDATE operators SET parent_subject = ${quote(subject)} WHERE id = ${quote(operatorId)};`]),
    "INSERT INTO operator_enrollment_grants (id, operator_id, token_digest, expires_at)",
    `  SELECT ${quote(crypto.randomUUID())}, id, ${quote(await digest(token))}, ${quote(expiresAt)} FROM operators WHERE id = ${quote(operatorId)} AND status = 'active';`,
    "",
    `-- operator: ${operatorId}`,
    `-- then open before ${expiresAt}, on the owner's own device, and share it with nobody:`,
    `-- https://shop.hskai.app/admin/enroll#grant=${token}`,
  ].join("\n"));
  process.exit(0);
}

const proxy = await getPlatformProxy({ configPath: new URL("../wrangler.jsonc", import.meta.url).pathname, persist: true });
try {
  const { SHOP_DB: db, SHOP_ENV, SHOP_ORIGIN } = proxy.env;
  if (SHOP_ENV !== "local") throw new Error("operator:grant runs against the local database only");
  let operatorId = arg("--operator");
  const name = arg("--name");
  if (!operatorId) {
    if (!name || name.length > 80) throw new Error('give --name "Display name" (1–80 characters) or --operator <id>');
    operatorId = crypto.randomUUID();
    await db.prepare("INSERT INTO operators (id, display_name) VALUES (?, ?)").bind(operatorId, name).run();
  } else {
    const row = await db.prepare("SELECT status FROM operators WHERE id = ?").bind(operatorId).first();
    if (!row || row.status !== "active") throw new Error("no active operator with that id");
  }
  const parentSubject = arg("--parent-subject");
  if (parentSubject !== undefined) {
    if (!parentSubjectPattern.test(parentSubject)) throw new Error("--parent-subject: 1–128 of A-Z a-z 0-9 : . _ -");
    await db.prepare("UPDATE operators SET parent_subject = ? WHERE id = ?").bind(parentSubject, operatorId).run();
    console.log(`parent subject: ${parentSubject}`);
  }
  const token = "hskg_" + base64url(crypto.getRandomValues(new Uint8Array(32)));
  const expiresAt = new Date(Date.now() + GRANT_TTL_MS).toISOString();
  await db
    .prepare("INSERT INTO operator_enrollment_grants (id, operator_id, token_digest, expires_at) VALUES (?, ?, ?, ?)")
    .bind(crypto.randomUUID(), operatorId, await digest(token), expiresAt)
    .run();
  console.log(`operator: ${operatorId}`);
  console.log(`valid until: ${expiresAt}`);
  console.log(`open: ${SHOP_ORIGIN}/admin/enroll#grant=${token}`);
} finally {
  await proxy.dispose();
}
