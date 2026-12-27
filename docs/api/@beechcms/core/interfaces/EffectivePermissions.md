[**BeechCMS**](../../../index.md)

***

[BeechCMS](../../../index.md) / [@beechcms/core](../index.md) / EffectivePermissions

# Interface: EffectivePermissions

A caller's resolved authority, computed once per request from their active
assignments. Purely additive: there is no negative permission and no conflict
resolution between roles.

## Properties

### byScope

> **byScope**: `ReadonlyMap`&lt;`string`, `ReadonlySet`&lt;`"content:read"` \| `"content:create"` \| `"content:update"` \| `"content:delete"` \| `"manage_users"` \| `"manage_roles"` \| `"view_analytics"` \| `"manage_layout"` \| `"manage_seeds"` \| `"media:read"` \| `"media:upload"` \| `"media:organize"` \| `"media:delete"` \| `"media:delete_any"` \| `"manage_automations"`&gt;&gt;

Permissions held at a specific seed slug, keyed by that slug.

***

### global

> **global**: `ReadonlySet`&lt;`"content:read"` \| `"content:create"` \| `"content:update"` \| `"content:delete"` \| `"manage_users"` \| `"manage_roles"` \| `"view_analytics"` \| `"manage_layout"` \| `"manage_seeds"` \| `"media:read"` \| `"media:upload"` \| `"media:organize"` \| `"media:delete"` \| `"media:delete_any"` \| `"manage_automations"`&gt;

Permissions held at [GLOBAL\_SCOPE](../variables/GLOBAL_SCOPE.md); they apply to every seed.
