-- Self-service cancellation: each registration can carry one private token.
-- Only the SHA-256 of the token is stored, so a leaked database cannot be used
-- to cancel other people's seats. The raw token is shown to the attendee once,
-- on the confirmation screen.
-- Applied with: wrangler d1 migrations apply gather (tracked, runs once).

ALTER TABLE registrations ADD COLUMN cancel_token_hash TEXT;

-- One live cancellation token per registration. NULL means "no link issued";
-- SQLite treats NULLs as distinct, so the many NULL seed rows stay valid.
CREATE UNIQUE INDEX IF NOT EXISTS idx_registrations_cancel_token
  ON registrations (cancel_token_hash)
  WHERE cancel_token_hash IS NOT NULL;
