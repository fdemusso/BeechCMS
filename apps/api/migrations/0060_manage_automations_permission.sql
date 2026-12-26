-- Adds `manage_automations` to the closed permission vocabulary, and records on each automation whether it may
-- read hidden and masked fields.
--
-- SQLite cannot alter a CHECK constraint, so `role_permissions` is rebuilt with the table-copy pattern of 0055.
-- Backfill: SuperAdmin, and every role that already holds all four content permissions. Any other role that could
-- edit automations through `content:update` loses them until an administrator grants the new permission.

CREATE TABLE IF NOT EXISTS role_permissions_dg_tmp (
    role_id    TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    permission TEXT NOT NULL CHECK (permission IN (
                   'content:read',
                   'content:create',
                   'content:update',
                   'content:delete',
                   'manage_users',
                   'manage_roles',
                   'view_analytics',
                   'manage_layout',
                   'manage_seeds',
                   'media:read',
                   'media:upload',
                   'media:organize',
                   'media:delete',
                   'media:delete_any',
                   'manage_automations'
               )),
    PRIMARY KEY (role_id, permission)
);

INSERT INTO role_permissions_dg_tmp (role_id, permission)
SELECT role_id, permission FROM role_permissions;

DROP TABLE role_permissions;

ALTER TABLE role_permissions_dg_tmp RENAME TO role_permissions;

INSERT OR IGNORE INTO role_permissions (role_id, permission)
SELECT role_id, 'manage_automations' FROM role_permissions
WHERE permission IN ('content:read', 'content:create', 'content:update', 'content:delete')
GROUP BY role_id HAVING COUNT(*) = 4;

INSERT OR IGNORE INTO role_permissions (role_id, permission)
SELECT r.id, 'manage_automations' FROM roles r WHERE r.name = 'SuperAdmin';

-- Existing automations keep the access they were written with: who saved them was not recorded, and a form reply
-- that addresses a confidential email must not stop with the upgrade.
ALTER TABLE automations ADD COLUMN concealed_access INTEGER NOT NULL DEFAULT 1 CHECK (concealed_access IN (0, 1));
