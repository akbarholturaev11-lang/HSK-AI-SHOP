// The client keeps its bearer. The owner sees only the pairing link.
import { createHash, randomBytes } from "node:crypto";
import { fstatSync, openSync, readFileSync, closeSync, constants, writeFileSync } from "node:fs";
import { extname } from "node:path";

const [command, statePath, name, kind = "listing_capture"] = process.argv.slice(2);
const origin = "https://shop.hskai.app";
const protocol = "2025-06-18";
const TYPES = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".pdf": "application/pdf" };
if (!statePath || !["prepare", "check", "headers", "upload"].includes(command) || (command === "upload" && !TYPES[extname(name ?? "").toLowerCase()])) {
  throw Error("Usage: catalog-agent.mjs prepare <private-state-file> <agent-name>; check <private-state-file>; headers <private-state-file>; "
    + "or upload <private-state-file> <photo.jpg|png|webp|pdf> [listing_capture|supplier_document]");
}

function readToken() {
  const fd = openSync(statePath, constants.O_RDONLY | constants.O_NOFOLLOW);
  let token;
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || (stat.mode & 0o077) !== 0 || stat.size > 512) throw Error("Unsafe client state file");
    ({ token } = JSON.parse(readFileSync(fd, "utf8")));
  } finally {
    closeSync(fd);
  }
  if (typeof token !== "string" || !/^hska_[A-Za-z0-9_-]{43}$/.test(token)) throw Error("Invalid client state");
  return token;
}

if (command === "prepare") {
  if (!/^[a-z][a-z0-9_-]{1,39}$/.test(name ?? "")) throw Error("Invalid agent name");
  const token = "hska_" + randomBytes(32).toString("base64url");
  const digest = createHash("sha256").update(token).digest("hex");
  writeFileSync(statePath, JSON.stringify({ token }), { flag: "wx", mode: 0o600 });
  console.log(origin + "/admin/settings#" + new globalThis.URLSearchParams({ agent: name, pair: digest }));
} else if (command === "headers") {
  // For an MCP client that asks a command for its headers (Claude Code
  // "headersHelper"), so the bearer never sits in a config file.
  process.stdout.write(JSON.stringify({ Authorization: "Bearer " + readToken() }));
} else if (command === "upload") {
  const bytes = readFileSync(name);
  // The same file and kind always use the same key: a repeat finds the first upload.
  const key = "upl_" + createHash("sha256").update(kind + ":").update(bytes).digest("base64url");
  const res = await globalThis.fetch(origin + "/api/v1/agent/evidence?" + new globalThis.URLSearchParams({ kind }), {
    method: "POST", redirect: "error", signal: globalThis.AbortSignal.timeout(60000), body: bytes,
    headers: { Authorization: "Bearer " + readToken(), "Content-Type": TYPES[extname(name).toLowerCase()], "Idempotency-Key": key },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Error("Shop upload HTTP " + res.status + " " + (data.error?.code ?? ""));
  console.log(data.id);
} else {
  const token = readToken();
  async function rpc(method, params, id) {
    const res = await globalThis.fetch(origin + "/api/v1/agent/mcp", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token, "Content-Type": "application/json",
        Accept: "application/json, text/event-stream", "MCP-Protocol-Version": protocol,
      },
      redirect: "error",
      signal: globalThis.AbortSignal.timeout(10000),
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    });
    if (!res.ok) throw Error("Shop MCP " + method + " HTTP " + res.status);
    if (id === undefined) {
      if (res.status !== 202) throw Error("Unexpected MCP notification response");
      return;
    }
    const data = await res.json();
    if (data.id !== id || !data.result || data.error) throw Error("Invalid MCP response for " + method);
    return data.result;
  }
  const init = await rpc("initialize", { protocolVersion: protocol, capabilities: {}, clientInfo: { name: "shop-catalog-client", version: "1" } }, 1);
  if (init.protocolVersion !== protocol) throw Error("Unexpected MCP protocol version");
  await rpc("notifications/initialized");
  const { tools } = await rpc("tools/list", {}, 2);
  for (const needed of ["catalog_create_product_draft", "job_claim"]) {
    if (!tools?.some((tool) => tool.name === needed)) throw Error("Tool unavailable for this client: " + needed + ". Ask the owner to approve a new pairing link.");
  }
  const jobs = await rpc("tools/call", { name: "job_list", arguments: { view: "ready" } }, 3);
  if (jobs.isError) throw Error("job_list refused: " + jobs.structuredContent?.error?.code);
  console.log("Shop MCP: initialized; " + tools.length + " tools; " + jobs.structuredContent.jobs.length + " job(s) ready. No record was written.");
}
