-- Adds the five media permissions to the closed permission vocabulary.
--
-- SQLite cannot alter a CHECK constraint, so `role_permissions` is rebuilt with the table-copy
-- pattern. Nothing references `role_permissions`, so dropping it trips no foreign key.
-- The backfill mirrors the gates the media routes had before (brief section 4): nobody loses access.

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
                   'media:delete_any'
               )),
    PRIMARY KEY (role_id, permission)
);

INSERT INTO role_permissions_dg_tmp (role_id, permission)
SELECT role_id, permission FROM role_permissions;

DROP TABLE role_permissions;

ALTER TABLE role_permissions_dg_tmp RENAME TO role_permissions;

INSERT OR IGNORE INTO role_permissions (role_id, permission)
SELECT role_id, 'media:read' FROM role_permissions WHERE permission = 'content:read';

INSERT OR IGNORE INTO role_permissions (role_id, permission)
SELECT role_id, 'media:upload' FROM role_permissions WHERE permission = 'content:create';

INSERT OR IGNORE INTO role_permissions (role_id, permission)
SELECT role_id, 'media:organize' FROM role_permissions WHERE permission = 'content:update';

INSERT OR IGNORE INTO role_permissions (role_id, permission)
SELECT role_id, 'media:delete' FROM role_permissions WHERE permission = 'content:delete';

INSERT OR IGNORE INTO role_permissions (role_id, permission)
SELECT role_id, 'media:delete_any' FROM role_permissions WHERE permission = 'manage_users';

INSERT OR IGNORE INTO role_permissions (role_id, permission)
SELECT r.id, 'media:read' FROM roles r WHERE r.name = 'SuperAdmin';

INSERT OR IGNORE INTO role_permissions (role_id, permission)
SELECT r.id, 'media:upload' FROM roles r WHERE r.name = 'SuperAdmin';

INSERT OR IGNORE INTO role_permissions (role_id, permission)
SELECT r.id, 'media:organize' FROM roles r WHERE r.name = 'SuperAdmin';

INSERT OR IGNORE INTO role_permissions (role_id, permission)
SELECT r.id, 'media:delete' FROM roles r WHERE r.name = 'SuperAdmin';

INSERT OR IGNORE INTO role_permissions (role_id, permission)
SELECT r.id, 'media:delete_any' FROM roles r WHERE r.name = 'SuperAdmin';
