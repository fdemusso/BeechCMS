-- =============================================================================
-- PASSWORD ATTEMPTS: durable per-account bound on password guesses
--
--     One row per account key: the SHA-256 of the normalized sign-in email,
--     never the address itself (the table also holds addresses typed by
--     strangers). `attempt_count` is the number of password checks since
--     `window_started_at` (unix seconds), capped at the limit + 1. The window
--     is fixed: the first attempt after it elapses restarts it.
--
--     It is the only password-guess bound shared across Worker isolates, the
--     in-memory limiters being per isolate. Unknown addresses get rows too,
--     so a refusal never tells whether an account exists. A correct password
--     or a completed password reset deletes the row; the cron deletes rows
--     whose window has elapsed.
-- =============================================================================

CREATE TABLE IF NOT EXISTS password_attempts (
  account_key        TEXT    NOT NULL PRIMARY KEY,
  attempt_count      INTEGER NOT NULL,
  window_started_at  INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_password_attempts_window_started_at ON password_attempts (window_started_at);
