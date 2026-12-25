// S06.07a: which steps the owner is offered on an agent job, and the agent
// connection row.
import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { ownerJobControlSchema } from "@hsk-ai-shop/shared";
import { AgentAccessRow } from "../src/admin/access/AgentAccessRow";
import type { AccessClient } from "../src/admin/access/api";
import { jobStepBody, jobSteps, SAVED, STEP, type Step } from "../src/admin/jobs/steps";

const job = { kind: "catalog.source_check", state: "QUEUED", external_effect_state: "NONE", owner_holding: false } as const;

describe("owner steps on an agent job", () => {
  it("offers only what the server accepts in that state", () => {
    expect(jobSteps(job)).toEqual(["take_over", "cancel"]);
    expect(jobSteps({ ...job, state: "BLOCKED" })).toEqual(["take_over", "unblock", "cancel"]);
    expect(jobSteps({ ...job, state: "FAILED" })).toEqual(["take_over"]);
    expect(jobSteps({ ...job, state: "BLOCKED", external_effect_state: "UNKNOWN" })).toEqual(["take_over"]);
    const held = { ...job, state: "RUNNING", owner_holding: true } as const;
    expect(jobSteps(held)).toEqual(["complete", "hand_back", "cancel"]);
    expect(jobSteps({ ...held, external_effect_state: "UNKNOWN" })).toEqual(["done", "not_done", "hand_back"]);
    // An intake ends in its own screen, when its offer exists.
    expect(jobSteps({ ...held, kind: "catalog.intake" })).toEqual(["hand_back", "cancel"]);
    for (const state of ["SUCCEEDED", "CANCELLED"] as const) expect(jobSteps({ ...job, state })).toEqual([]);
  });

  it("sends a valid request and says what happened for every step", () => {
    for (const step of Object.keys(STEP) as Step[]) {
      expect(ownerJobControlSchema.safeParse(jobStepBody(step, 3)).success, step).toBe(true);
      expect(STEP[step] && SAVED[step], step).toBeTruthy();
    }
    expect(jobStepBody("not_done", 3)).toEqual({ action: "settle", effect: "NONE", expected_revision: 3 });
  });
});

it("lets the owner choose how long an agent stays connected", () => {
  const client = { catalogAgents: () => Promise.resolve([]) } as unknown as AccessClient;
  const html = (uzbek: boolean) => renderToString(<AgentAccessRow client={client} lang="tj" uzbek={uzbek} pendingGrant={{ name: "claude-code", digest: "a".repeat(64) }} />);
  expect(html(true)).toMatch(/aria-pressed="false"[^>]*>1 кун.*aria-pressed="true"[^>]*>30 кун.*aria-pressed="false"[^>]*>90 кун/);
  expect(html(false)).not.toMatch(/[ўЎҳ]?кун</);
  expect(html(false)).toContain("30 рӯз");
});
