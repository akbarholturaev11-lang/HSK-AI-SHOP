// Step 3.7. Remote MCP adapter for the agent job API (PLAN S13.02b). Mounted
// at /api/v1/agent/mcp, inside the agent group, so the same Bearer agent
// credential check runs before any MCP message is read: a revoked or wrong
// credential gets the same 401 or 403 as on REST.
//
// Transport: stateless Streamable HTTP, one JSON-RPC 2.0 request per POST,
// answered with application/json. No session id, no server-sent events and
// no batches. PLAN leaves the transport open and prefers a simple stateless
// one; decided by default 2026-12-18 (register, task 3.7).
//
// Job calls go through runJobCommand; catalog draft preparation uses the
// existing product.create domain. Both reuse canonical authority and data.
// A refusal is a tool result with isError true and the same error code REST
// returns; JSON-RPC errors are only for malformed protocol messages.
import { Hono } from "hono";
import {
  MCP_CATALOG_DRAFT_TOOL,
  MCP_JOB_TOOLS,
  mcpCatalogDraftArgsSchema,
  mcpCatalogDraftTool,
  mcpJobToolList,
  type McpJobToolName,
} from "@hsk-ai-shop/shared";
import { createProduct } from "../catalog";
import { catalogErrorCode } from "../routes/errors";
import { fail, jsonBody, type AppEnv } from "../http";
import { JOB_BODY_BYTES, runJobCommand } from "./jobs-commands";

export const mcp = new Hono<AppEnv>();

export const MCP_PROTOCOL_VERSION = "2025-06-18";
const SERVER_INFO = { name: "hsk-ai-shop", version: "v1" };

type RpcId = string | number;
interface RpcRequest {
  jsonrpc: "2.0";
  id?: RpcId;
  method: string;
  params?: unknown;
}

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;

function isRequest(v: unknown): v is RpcRequest {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const r = v as Record<string, unknown>;
  const idOk = r.id === undefined || typeof r.id === "string" || (typeof r.id === "number" && Number.isSafeInteger(r.id));
  return r.jsonrpc === "2.0" && typeof r.method === "string" && idOk;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function toolResult(body: unknown, isError: boolean) {
  const structured = isObject(body) ? body : { value: body };
  return { content: [{ type: "text", text: JSON.stringify(structured) }], structuredContent: structured, isError };
}

mcp.post("/", async (c) => {
  const message = await jsonBody(c, JOB_BODY_BYTES);
  const reply = (id: RpcId | null, payload: { result: unknown } | { error: { code: number; message: string } }) =>
    c.json({ jsonrpc: "2.0", id, ...payload }, 200);
  if (message === undefined) return reply(null, { error: { code: PARSE_ERROR, message: "parse error" } });
  if (!isRequest(message)) return reply(null, { error: { code: INVALID_REQUEST, message: "invalid request" } });

  // A notification (no id) needs no answer.
  if (message.id === undefined) return c.body(null, 202);
  const id = message.id;
  const config = c.get("config");
  const principal = c.get("principal");
  // Production origin is already validated in env.ts. Remote preview is not
  // a catalog-write surface; production uses the same scoped catalog service.
  const catalogSurface = config.envName === "production" || ["localhost", "127.0.0.1", "[::1]"].includes(config.rpId);

  switch (message.method) {
    case "initialize":
      return reply(id, {
        result: { protocolVersion: MCP_PROTOCOL_VERSION, capabilities: { tools: { listChanged: false } }, serverInfo: SERVER_INFO },
      });
    case "ping":
      return reply(id, { result: {} });
    case "tools/list":
      return reply(id, { result: { tools: [
        ...mcpJobToolList(),
        ...(catalogSurface && principal.scopes.includes("catalog.prepare") ? [mcpCatalogDraftTool()] : []),
      ] } });
    case "tools/call": {
      const params = message.params;
      if (!isObject(params) || typeof params.name !== "string") {
        return reply(id, { error: { code: INVALID_PARAMS, message: "unknown tool" } });
      }
      const catalogTool = catalogSurface && params.name === MCP_CATALOG_DRAFT_TOOL;
      if (!catalogTool && !Object.hasOwn(MCP_JOB_TOOLS, params.name)) {
        return reply(id, { error: { code: INVALID_PARAMS, message: "unknown tool" } });
      }
      const args = params.arguments === undefined ? {} : params.arguments;
      if (!isObject(args)) return reply(id, { error: { code: INVALID_PARAMS, message: "arguments must be an object" } });
      if (catalogTool) {
        const parsed = mcpCatalogDraftArgsSchema.safeParse(args);
        if (!parsed.success) return reply(id, { result: toolResult({ error: { code: "invalid_request" } }, true) });
        const d = parsed.data;
        const outcome = await createProduct(c.env.SHOP_DB, principal, {
          key: d.operation_key,
          slug: d.slug,
          titleTj: d.title_tj,
          titleRu: d.title_ru,
          scope: "educational",
          categories: d.categories,
        });
        return reply(id, {
          result: outcome.outcome === "applied" || outcome.outcome === "replayed"
            ? toolResult({ product_id: outcome.productId }, false)
            : toolResult({ error: { code: catalogErrorCode(outcome.outcome) } }, true),
        });
      }
      const tool = MCP_JOB_TOOLS[params.name as McpJobToolName];
      const body: Record<string, unknown> = { ...args };
      let jobId: string | undefined;
      let operationKey: string | undefined;
      if (tool.command !== "job.claim" && "job_id" in body) {
        if (typeof body.job_id !== "string") {
          return reply(id, { result: toolResult({ error: { code: "invalid_request" } }, true) });
        }
        jobId = body.job_id;
        delete body.job_id;
      }
      if (tool.command !== "job.read" && "operation_key" in body) {
        if (typeof body.operation_key !== "string") {
          return reply(id, { result: toolResult({ error: { code: "invalid_request" } }, true) });
        }
        operationKey = body.operation_key;
        delete body.operation_key;
      }
      const outcome = await runJobCommand(c.env.SHOP_DB, principal, tool.command, {
        jobId,
        operationKey,
        body,
      });
      return reply(id, {
        result: outcome.ok ? toolResult(outcome.body, false) : toolResult({ error: { code: outcome.code } }, true),
      });
    }
    default:
      return reply(id, { error: { code: METHOD_NOT_FOUND, message: "method not found" } });
  }
});

// No server-sent event stream and no session to close.
mcp.all("/", (c) => fail(c, "method_not_allowed", { Allow: "POST" }));
