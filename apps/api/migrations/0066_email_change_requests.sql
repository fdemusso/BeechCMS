-- 0066_email_change_requests.sql
-- A new account address waiting to be confirmed from the link sent to it. Until then `users.email` is unchanged.
-- One row per user: asking again replaces the row, so only the latest link works. Hash-only at rest, like
-- password_reset_tokens. The row goes away when the change is confirmed or cancelled, or the password changes.
CREATE TABLE email_change_requests (
    user_id     TEXT    NOT NULL PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    new_email   TEXT    NOT NULL,
    token_hash  TEXT    NOT NULL,
    expires_at  INTEGER NOT NULL
);
