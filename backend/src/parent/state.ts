// The last catalog snapshot sent to HSK AI and its result (migration 0095).
import type { ParentSnapshotOutcome } from "@hsk-ai-shop/shared";

export interface SnapshotState {
  attempted_at: string | null;
  accepted_at: string | null;
  outcome: ParentSnapshotOutcome | null;
  offers: number | null;
  revision: number;
}

export async function readSnapshotState(db: D1Database): Promise<SnapshotState> {
  const row = await db.prepare("SELECT attempted_at, accepted_at, outcome, offers, revision FROM parent_snapshot_state WHERE id = 'catalog'")
    .first<SnapshotState>();
  if (row === null) throw new Error("parent snapshot state is missing");
  return row;
}
