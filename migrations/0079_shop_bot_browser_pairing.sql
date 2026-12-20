-- Pairing permission is bound to the exact initiating Shop credential.
-- Preexisting NULL challenges cannot authorize a real Telegram binding.
ALTER TABLE shop_bot_pair_challenges
  ADD COLUMN initiating_credential_id TEXT;
