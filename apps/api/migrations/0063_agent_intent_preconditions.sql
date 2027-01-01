-- The conditional headers of an agent request, so an approval is refused when the content changed after the request.
-- Filled in by the gate when the request named no version.
ALTER TABLE agent_intents ADD COLUMN if_match TEXT;
ALTER TABLE agent_intents ADD COLUMN if_none_match TEXT;

-- Requests already waiting were stored without a version: approving one could overwrite later edits.
UPDATE agent_intents SET status = 'expired', decided_at = unixepoch() WHERE status = 'pending';

-- Retention deletes by expiry, oldest first.
CREATE INDEX idx_agent_intents_expires_at ON agent_intents (expires_at);
