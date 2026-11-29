-- Lock chats to the device that made them.
-- Apply once against the production database at deploy time (BEFORE the new
-- server code starts serving). Safe to run more than once.
-- Existing chats keep owner_key_hash = NULL, so they are hidden from everyone
-- but not deleted.
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS owner_key_hash text;
CREATE INDEX IF NOT EXISTS chat_sessions_owner_key_hash_idx ON chat_sessions (owner_key_hash);
