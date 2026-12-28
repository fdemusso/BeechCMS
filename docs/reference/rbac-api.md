---
title: RBAC API
description: Routes that manage accounts, roles, scoped role assignments and invitations.
type: reference
---

# RBAC API

These routes manage who can sign in and what each account can do.

Routes under `/api/rbac` need `Authorization: Bearer <access_token>`. The invitation routes under `/auth/invitations` need no token. The permission model is described in [Roles and permissions](/manage/roles-permissions). Errors are [problem details](/reference/error-model).

## Authorization

| Route | Permission |
| --- | --- |
| `/api/rbac/users`, `/api/rbac/assignments`, `/api/rbac/invitations` | `manage_users` |
| `GET /api/rbac/roles` | `manage_users` or `manage_roles` |
| `POST`, `PUT`, `DELETE /api/rbac/roles` | `manage_roles` |

A route lets you in if you hold the permission on any scope. The handler then checks it on the scope of the target. When you administer some scopes but not the target's, the answer is `404 not-found`, so that you cannot probe for accounts.

OAuth tokens need `users:read` or `users:write`. Role changes, assignments, invitations and deactivations requested with an OAuth token become pending intents that the user approves. `POST /api/rbac/users` is closed to OAuth tokens.

## Errors

| `type` | Status | Meaning |
| --- | --- | --- |
| `invalid-json` | `400` | The body is not JSON |
| `validation-failed` | `422` | Invalid body, query or id |
| `not-found` | `404` | Missing, or outside your scopes |
| `forbidden` | `403` | You administer accounts, but not on this scope |
| `escalation-refused` | `403` | The change would grant a permission you do not hold |
| `email-taken` | `409` | The email is registered |
| `role-name-taken` | `409` | The role name is used |
| `system-role-immutable` | `409` | System roles cannot change |
| `last-global-admin` | `409` | No active global administrator would remain |
| `unknown-scope` | `422` | The scope is neither `*` nor an active Seed |
| `invitation-invalid` | `404` | Unknown, expired or used invitation |
| `invitation-revoked` | `409` | The issuer can no longer grant this role |
| `invitation-already-used` | `409` | An accepted invitation cannot be regenerated |

## Accounts

### List accounts

`GET /api/rbac/users?limit=100&offset=0`

`limit` is 1 to 100 and defaults to 100. Accounts come oldest first. You see your own account and every account whose assignments are all on scopes you administer. An account without assignments is visible only to a global administrator.

```json
{
  "users": [
    { "id": "...", "email": "editor@example.com", "name": null, "surname": null,
      "isActive": true, "createdAt": 1767225600, "assignments": [] }
  ],
  "nextOffset": null
}
```

The filter applies after paging, so a page can hold fewer than `limit` accounts. Follow `nextOffset` until it is `null`.

### Create an account

`POST /api/rbac/users`

```json
{ "email": "editor@example.com", "password": "a-long-password", "name": null, "surname": null }
```

| Field | Rule |
| --- | --- |
| `email` | A valid address, stored in lowercase |
| `password` | 8 to 128 characters, at most 72 bytes in UTF-8 |
| `name`, `surname` | Optional, at most 120 characters |

Response `201`: the account, with `assignments: []`. It has no permissions until you assign a role. Errors: `invalid-json`, `validation-failed`, `email-taken`.

### Get an account

`GET /api/rbac/users/:userId`

Response `200`: the account with its assignments.

### Activate or deactivate an account

`PATCH /api/rbac/users/:userId/active`

```json
{ "isActive": false }
```

Deactivating signs out every session of the account, and its remaining access tokens answer `403 account_disabled`.

Response `200`: `{ "id": "...", "isActive": false }`. Errors: `not-found`, `last-global-admin`.

## Roles

A role is a named set of permissions, without a scope of its own.

### List roles

`GET /api/rbac/roles`

Response `200`: `{ "roles": [...] }`, system roles included.

### Create a role

`POST /api/rbac/roles`

```json
{
  "name": "Blog editor",
  "description": "Writes and publishes posts.",
  "icon": "Briefcase",
  "permissions": ["content:read", "content:create", "content:update"]
}
```

| Field | Rule |
| --- | --- |
| `name` | 1 to 80 characters, unique |
| `description` | Optional, at most 400 characters |
| `icon` | Optional Dashboard icon name, at most 64 characters |
| `permissions` | At least one [permission](/manage/roles-permissions) |

Response `201`: `{ "id": "..." }`, with a `warnings` list when `icon` is not a Dashboard icon name. Errors: `escalation-refused`, `role-name-taken`, `validation-failed`.

### Update a role

`PUT /api/rbac/roles/:roleId`

Takes the same body and replaces the whole role. You must hold every permission of both the old and the new set. Response `200`: `{ "id": "..." }`, with `warnings` as above. Errors: `not-found`, `escalation-refused`, `system-role-immutable`, `role-name-taken`, `last-global-admin`.

### Delete a role

`DELETE /api/rbac/roles/:roleId`

Also removes every assignment and invitation that uses the role. Response `204`. Errors: `not-found`, `escalation-refused`, `system-role-immutable`, `last-global-admin`.

## Assignments

An assignment gives one account one role on one scope: `*` for everything, or a Seed slug.

### List assignments of an account

`GET /api/rbac/users/:userId/assignments`

```json
{
  "assignments": [
    { "id": "...", "userId": "...", "roleId": "...", "scope": "posts",
      "active": true, "roleName": "Blog editor",
      "permissions": ["content:read"] }
  ]
}
```

`active` is `false` when the Seed of the scope is deleted. The assignment stays and applies again if the Seed is restored.

### Assign a role

`POST /api/rbac/assignments`

```json
{ "userId": "...", "roleId": "...", "scope": "posts" }
```

You need `manage_users` on the scope and every permission of the role on it. Sending an existing combination again returns it.

Response `201`: `{ "id", "userId", "roleId", "scope" }`. Errors: `forbidden`, `escalation-refused`, `not-found`, `unknown-scope`, `validation-failed`.

### Remove an assignment

`DELETE /api/rbac/assignments/:assignmentId`

Response `204`. Errors: `not-found`, `last-global-admin`.

## Invitations

An invitation emails a link that creates an account with a role already assigned. It lasts 72 hours, and one invitation per email is pending at a time. Creating one needs the same permissions as an assignment.

### Invite

`POST /api/rbac/invitations`

```json
{ "email": "newcomer@example.com", "roleId": "...", "scope": "posts", "locale": "en" }
```

`locale` is `en` or `it` and selects the email language. Other values fall back to `en`.

Response `201`: `{ "id", "email", "roleId", "scope", "expiresAt", "emailQueued" }`. `emailQueued` is `false` when no [email provider](/reference/configuration) is configured. `true` means that the message was handed over for sending, not that it arrived. A Dashboard session also receives `inviteUrl`, and an OAuth token never does. Errors: `forbidden`, `escalation-refused`, `not-found`, `email-taken`, `unknown-scope`, `validation-failed`.

### List invitations

`GET /api/rbac/invitations?limit=100&offset=0`

Paged like accounts, newest first, limited to your scopes. Each entry carries `roleName` and a `status` of `pending`, `expired` or `accepted`.

### Regenerate or revoke

`POST /api/rbac/invitations/:invitationId/regenerate` sends a new link for a pending or expired invitation and restarts the 72 hours. The response is `{ "id", "expiresAt", "emailQueued" }`, with `inviteUrl` for a Dashboard session. Errors include `invitation-already-used`.

`DELETE /api/rbac/invitations/:invitationId` revokes it and answers `204`.

## Accept an invitation

These two routes need no token and are rate limited by IP address (`429` with `Retry-After`).

### Preview

`GET /auth/invitations/:token`

```json
{ "email": "newcomer@example.com", "roleName": "Blog editor", "scope": "posts" }
```

An unknown, expired or used token answers `404 invitation-invalid`.

### Accept

`POST /auth/invitations/accept`

```json
{ "token": "...", "password": "a-long-password", "name": null, "surname": null }
```

The password and name rules are those of [Create an account](#create-an-account). Response `201`: `{ "id", "email" }`. No session is returned, so the new user signs in with [`POST /auth/login`](/reference/auth-endpoints#post-auth-login).

| `type` | Status | When |
| --- | --- | --- |
| `invitation-invalid` | `404` | Unknown, expired or used token |
| `unknown-scope` | `422` | The Seed no longer exists |
| `invitation-revoked` | `409` | The issuer is inactive or has lost the authority |
| `email-taken` | `409` | The email is registered |
