-- =============================================================================
-- USER MFA ATTEMPTS: durable per-account bound on second-factor guesses
--
--     `attempt_count` is the number of verification attempts counted since
--     `attempt_window_started_at` (unix seconds). The window is a fixed
--     window: the first attempt after it elapses restarts it. It is the only
--     brute-force bound shared across Worker isolates, because the in-memory
--     limiters are per isolate. A successful verification clears both columns.
--
--     Deleting the user's row still clears everything, including the window.
-- =============================================================================

ALTER TABLE user_mfa ADD COLUMN attempt_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE user_mfa ADD COLUMN attempt_window_started_at INTEGER;
