-- 0065_users_language.sql
-- The Dashboard language of each user, which was known only to their browser: emails that no request of theirs
-- asks for (a lockout, a password change) need it on the server.
-- NULL means "not recorded yet": the sender then falls back to the site's default language.
-- The accepted values live in @beechcms/core (ACCOUNT_LANGUAGES), not in a CHECK that D1 could not alter later.
ALTER TABLE users ADD COLUMN language TEXT;
