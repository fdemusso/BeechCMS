-- Idempotency records used to keep the whole 201 response, submitted fields included, in clear text.
-- A replay now rebuilds the response from the retry itself, so only the entry's id and slug are kept.
-- Live records stay usable across the upgrade, except for submissions with protected fields: their fingerprint is
-- now keyed, so a retry of one sent before the upgrade answers 409 until its record expires.

DELETE FROM public_idempotency_keys WHERE expires_at < unixepoch() OR NOT json_valid(response_body);

UPDATE public_idempotency_keys
SET response_body = json_object('id', json_extract(response_body, '$.id'), 'slug', json_extract(response_body, '$.slug'));
