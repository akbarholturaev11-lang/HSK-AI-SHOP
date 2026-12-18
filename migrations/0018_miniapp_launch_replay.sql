-- Step 7.9. Single-use replay fence for verified Telegram Mini App initData
-- launch proofs (PLAN §3A, S05.04a).

CREATE TABLE miniapp_launch_replays (
  proof_digest TEXT PRIMARY KEY,
  telegram_user_id TEXT NOT NULL,
  auth_date INTEGER NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT NOT NULL
);

CREATE INDEX idx_miniapp_launch_replays_expires
  ON miniapp_launch_replays (expires_at);
