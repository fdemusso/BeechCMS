// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { Permission } from "@beechcms/core"
import { Eye, Plus, Edit, Trash2, Users, ShieldCheck, Chart, Layout, Layers, Images, Upload, FolderMove, GalleryRemove, Trash, Flash } from "@/components/icons"
import type { IconComponent } from "@/lib/icon-registry"

export interface PermissionMeta {
  readonly icon: IconComponent
  readonly translationKey: string
  readonly defaultLabel: string
}

export const PERMISSION_METADATA: Record<Permission, PermissionMeta> = {
  "content:read": { icon: Eye, translationKey: "rbac.permissions.content:read", defaultLabel: "Read content" },
  "content:create": { icon: Plus, translationKey: "rbac.permissions.content:create", defaultLabel: "Create content" },
  "content:update": { icon: Edit, translationKey: "rbac.permissions.content:update", defaultLabel: "Update content" },
  "content:delete": { icon: Trash2, translationKey: "rbac.permissions.content:delete", defaultLabel: "Delete content" },
  "manage_users": { icon: Users, translationKey: "rbac.permissions.manage_users", defaultLabel: "Manage users" },
  "manage_roles": { icon: ShieldCheck, translationKey: "rbac.permissions.manage_roles", defaultLabel: "Manage roles" },
  "view_analytics": { icon: Chart, translationKey: "rbac.permissions.view_analytics", defaultLabel: "View analytics" },
  "manage_layout": { icon: Layout, translationKey: "rbac.permissions.manage_layout", defaultLabel: "Manage dashboard layout" },
  "manage_seeds": { icon: Layers, translationKey: "rbac.permissions.manage_seeds", defaultLabel: "Manage content types" },
  "manage_automations": { icon: Flash, translationKey: "rbac.permissions.manage_automations", defaultLabel: "Manage automations" },
  "media:read": { icon: Images, translationKey: "rbac.permissions.media:read", defaultLabel: "Read media" },
  "media:upload": { icon: Upload, translationKey: "rbac.permissions.media:upload", defaultLabel: "Upload media" },
  "media:organize": { icon: FolderMove, translationKey: "rbac.permissions.media:organize", defaultLabel: "Organize media" },
  "media:delete": { icon: GalleryRemove, translationKey: "rbac.permissions.media:delete", defaultLabel: "Delete own media" },
  "media:delete_any": { icon: Trash, translationKey: "rbac.permissions.media:delete_any", defaultLabel: "Delete any media" },
}
