// Step 3.7. Agent job REST routes, mounted under /api/v1/agent/jobs, so the
// group guard has already resolved a live agent credential. Each route only
// reads the request and hands it to the shared command layer, which the MCP
// adapter uses too.
//
//   GET  /?view=                 jobs in the caller's scope
//   POST /claim                 next eligible job, or the one named by job_id
//   GET  /:id                   job, checkpoint and current outputs
//   POST /:id/renew             extend the lease
//   POST /:id/checkpoint        save progress and partial outputs
//   POST /:id/release           give the job back to the queue
//   POST /:id/block, /unblock   hold a job on a missing input, and undo it
//   POST /:id/retry, /fail      safe retry with backoff, or a final failure
//   POST /:id/complete          finish the job
// Writes carry the Idempotency-Key header; holder writes also carry the lease
// generation and the expected revision in the body.
import { Hono } from "hono";
import { OPERATION_KEY_HEADER } from "@hsk-ai-shop/shared";
import { fail, type AppContext, type AppEnv } from "../http";
import { JOB_BODY_BYTES, runJobCommand, type JobCommand } from "../adapters/jobs-commands";

export const jobs = new Hono<AppEnv>();

async function run(c: AppContext, command: JobCommand, jobId?: string) {
  let body: unknown = {};
  if (command === "job.list") {
    const listView = c.req.query("view");
    body = listView === undefined ? {} : { view: listView };
  } else if (command !== "job.read") {
    // An empty body means no optional fields; anything else must be JSON.
    const text = await c.req.text();
    if (text.length > JOB_BODY_BYTES) return fail(c, "invalid_request");
    if (text.length > 0) {
      const type = c.req.header("Content-Type") ?? "";
      if (!type.toLowerCase().startsWith("application/json")) return fail(c, "invalid_request");
      try {
        body = JSON.parse(text) as unknown;
      } catch {
        return fail(c, "invalid_request");
      }
    }
  }
  const outcome = await runJobCommand(c.env.SHOP_DB, c.get("principal"), command, {
    jobId,
    operationKey: c.req.header(OPERATION_KEY_HEADER),
    body,
  });
  return outcome.ok ? c.json(outcome.body, 200) : fail(c, outcome.code);
}

jobs.get("/", (c) => run(c, "job.list"));
jobs.post("/claim", (c) => run(c, "job.claim"));
jobs.get("/:id", (c) => run(c, "job.read", c.req.param("id")));
jobs.post("/:id/renew", (c) => run(c, "job.renew", c.req.param("id")));
jobs.post("/:id/checkpoint", (c) => run(c, "job.checkpoint", c.req.param("id")));
jobs.post("/:id/release", (c) => run(c, "job.release", c.req.param("id")));
jobs.post("/:id/block", (c) => run(c, "job.block", c.req.param("id")));
jobs.post("/:id/unblock", (c) => run(c, "job.unblock", c.req.param("id")));
jobs.post("/:id/retry", (c) => run(c, "job.retry", c.req.param("id")));
jobs.post("/:id/fail", (c) => run(c, "job.fail", c.req.param("id")));
jobs.post("/:id/complete", (c) => run(c, "job.complete", c.req.param("id")));
