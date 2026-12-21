import { expect, it } from "vitest";
import { emptyRemedyDraft, remedyMayNeedPhoto, remedyReasons, selectRemedyReason } from "../src/account/return-history/remedyDraft";

it("does not infer receipt from arrival, preparation, unverified progress or an exception", () => {
  for (const stage of ["not_started", "cargo_accepted", "in_transit", "arrived_tj", "ready_for_collection",
    "out_for_delivery", "delivery_requested", "exception"] as const) {
    expect(remedyReasons(stage)).toEqual(["delay", "change_of_mind", "other"]);
  }
  expect(remedyReasons("received")).toEqual(["damaged", "defective", "wrong_or_missing", "other"]);
});

it("keeps a generic support path at both stages and asks about photo only where relevant", () => {
  expect(remedyReasons("ready_for_collection")).toContain("other");
  expect(remedyReasons("received")).toContain("other");
  expect(remedyMayNeedPhoto("delay")).toBe(false);
  expect(remedyMayNeedPhoto("other")).toBe(false);
  expect(remedyMayNeedPhoto("defective")).toBe(true);
});

it("keeps each applicable reason’s answer without transferring it to another branch", () => {
  const previous = { ...emptyRemedyDraft, reason: "damaged", note: "synthetic fixture explanation", photoUnavailable: true } as const;
  expect(selectRemedyReason("received", previous, "damaged")).toBe(previous);
  const other = selectRemedyReason("received", previous, "other");
  expect(other).toMatchObject({ reason: "other", note: "", photoUnavailable: false });
  const ownOther = { ...other, note: "synthetic alternate answer" };
  const restored = selectRemedyReason("received", ownOther, "damaged");
  expect(restored).toMatchObject({ reason: previous.reason, note: previous.note, photoUnavailable: previous.photoUnavailable });
  expect(previous.answersByReason).toEqual({});
  expect(selectRemedyReason("received", restored, "other")).toMatchObject({ reason: "other", note: ownOther.note, photoUnavailable: false });
  expect(selectRemedyReason("received", restored, "defective")).toMatchObject({ reason: "defective", note: "", photoUnavailable: false });
  expect(selectRemedyReason("ready_for_collection", emptyRemedyDraft, "defective")).toBe(emptyRemedyDraft);
});
