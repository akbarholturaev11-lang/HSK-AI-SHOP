// The client keeps its bearer. The owner sees only the pairing link.
import { createHash, randomBytes } from "node:crypto";
import { fstatSync, openSync, readFileSync, closeSync, constants, writeFileSync } from "node:fs";

const [command, statePath, name] = process.argv.slice(2);
const origin = "https://shop.hskai.app";
const protocol = "2025-06-18";
if (!statePath || !["prepare", "check"].includes(command)) {
  throw Error("Usage: catalog-agent.mjs prepare <private-state-file> <agent-name>; or check <private-state-file>");
}

if (command === "prepare") {
  if (!/^[a-z][a-z0-9_-]{1,39}$/.test(name ?? "")) throw Error("Invalid agent name");
  const token = "hska_" + randomBytes(32).toString("base64url");
  const digest = createHash("sha256").update(token).digest("hex");
  writeFileSync(statePath, JSON.stringify({ token }), { flag: "wx", mode: 0o600 });
  console.log(origin + "/admin/settings#" + new globalThis.URLSearchParams({ agent: name, pair: digest }));
} else {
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
  const result = await rpc("tools/list", {}, 2);
  if (!result.tools?.some((tool) => tool.name === "catalog_create_product_draft")) throw Error("Catalog draft tool unavailable for this client");
  console.log("Shop MCP: initialized; catalog draft tool discovered. No catalog record was written.");
}
