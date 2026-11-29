-- =============================================================================
-- REFRESH TOKEN CONFIRMATION WINDOW: end of the 5-minute strong re-auth window
--
--     `confirmed_until` is the end (unix seconds) of the confirmation window
--     opened by strong re-authentication. It is read only through an active
--     row, so revocation, sign-out and expiry close the window with no extra
--     code. Refresh rotation copies it to the new row.
-- =============================================================================

ALTER TABLE refresh_tokens ADD COLUMN confirmed_until INTEGER;
