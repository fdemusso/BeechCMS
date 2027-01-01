---
title: OAuth API
description: The authorization code flow with PKCE, token and revocation endpoints, consent routes and scopes.
type: reference
---

# OAuth API

BeechCMS issues OAuth access tokens to registered clients, such as the [MCP server](/reference/mcp-server), so that they act for a user with a limited set of scopes.

The flow is the authorization code grant with PKCE (`S256`) for public clients. Errors are `{ "error", "error_description" }`.

## Clients

Clients are registered by the database migrations. There is no registration endpoint.

| `client_id` | Redirect URI | Scopes it can request |
| --- | --- | --- |
| `beech-mcp` | `http://127.0.0.1/oauth/callback` | All [scopes](#scopes) |
| `beech-mcp-cli` | `http://127.0.0.1/callback` | All except `agent:approve` |

A loopback redirect URI matches on any port.

## Authorize

`GET /oauth/authorize`

No authentication. Send the user's browser here.

| Parameter | Value |
| --- | --- |
| `response_type` | `code` |
| `client_id` | A registered client |
| `redirect_uri` | The client's redirect URI, without a fragment |
| `scope` | Space-separated scopes |
| `state` | Required |
| `code_challenge` | Base64url SHA-256 of the code verifier |
| `code_challenge_method` | `S256` |

A valid request answers `302` to the consent screen at `/admin/oauth/consent`. An unknown client or redirect URI answers `400` (`invalid_client` or `invalid_request`). Other errors redirect to `redirect_uri` with `error`, `error_description` and `state`: `invalid_request`, `unsupported_response_type` or `invalid_scope`.

After approval the client receives `code` at its redirect URI. A code lasts 60 seconds and works once.

## Token

`POST /oauth/token`

No authentication. The body is `application/x-www-form-urlencoded`.

| `grant_type` | Parameters |
| --- | --- |
| `authorization_code` | `code`, `redirect_uri`, `client_id`, `code_verifier` |
| `refresh_token` | `refresh_token`, `client_id`, and optionally a narrower `scope` |

Response `200`, with `Cache-Control: no-store`:

```json
{
  "access_token": "<opaque token>",
  "token_type": "Bearer",
  "expires_in": 900,
  "refresh_token": "<opaque token>",
  "scope": "content:read schema:read"
}
```

Refresh tokens last 30 days and rotate on every use. Reusing an old refresh token, or redeeming a code twice, revokes every token issued from that authorization.

| Status | `error` | When |
| --- | --- | --- |
| `401` | `invalid_client` | Unknown or disabled client |
| `400` | `invalid_request`, `unsupported_grant_type`, `invalid_scope` | Malformed request |
| `400` | `invalid_grant` | Unknown, expired or used code or token, a mismatch, an inactive user or revoked consent |
| `429` | `invalid_request` | Rate limited, with `Retry-After` |
| `500` | `server_error` | Unexpected error |

## Revoke

`POST /oauth/revoke`

No authentication. Form body: `token`, `client_id` and optionally `token_type_hint`. Answers `200 {}` even for an unknown token. When the token belongs to the client, every token of the same authorization is revoked. A missing parameter answers `400`, and rate limiting `429`.

## Consent routes

The consent screen and the account's list of authorized apps use these routes. They take a Dashboard access token, not an OAuth token.

### Describe a request

`GET /oauth/authorize/request`

Takes the authorize parameters. Response `200`:

```json
{
  "client": { "clientId": "beech-mcp", "name": "BeechCMS MCP Server" },
  "requestedScopes": ["schema:read"],
  "newScopes": ["schema:read"],
  "deniedScopes": [],
  "consentRequired": true,
  "redirectUri": "http://127.0.0.1:53000/oauth/callback",
  "state": "..."
}
```

`deniedScopes` are scopes the user's permissions cannot grant.

### Submit the decision

`POST /oauth/authorize/consent`

JSON body: the authorize parameters plus `approved`. Response `200`: `{ "redirectTo": "..." }`. The address carries `code`, or `error=access_denied` when the user refuses or no scope can be granted.

### List authorizations

`GET /oauth/consents`

```json
[
  {
    "clientId": "beech-mcp",
    "name": "BeechCMS MCP Server",
    "scopes": ["schema:read"],
    "grantedAt": 1767225600,
    "updatedAt": 1767225600,
    "lastIssuedAt": null,
    "hasActiveTokens": false
  }
]
```

### Revoke an authorization

`DELETE /oauth/consents/:clientId`

Response `200`: `{ "revoked": true, "tokensRevoked": 2 }`. The app's pending [agent intents](/reference/mcp-server#approval-lifecycle-beech-confirm) expire. An app you never authorized answers `404 not_found`.

## Scopes

A scope limits which operations a token can call. The user's [permissions](/manage/roles-permissions) still apply to every call, and you can grant only scopes your permissions can use.

| Scope | Needed to grant it |
| --- | --- |
| `schema:read`, `content:read`, `content:write`, `settings:read`, `settings:write`, `analytics:read`, `agent:read`, `agent:approve` | Any active account |
| `schema:write` | `manage_seeds` |
| `content:delete` | `content:delete` |
| `media:read` | `media:read` |
| `media:write` | One of `media:upload`, `media:organize`, `media:delete`, `media:delete_any` |
| `automations:read`, `automations:write` | `manage_automations` |
| `users:read`, `users:write` | `manage_users` or `manage_roles` |

## Using an access token

Send it as `Authorization: Bearer <access_token>` to `/api` routes. Some routes are closed to OAuth tokens, such as [rotating a hashed field](/reference/internal-content#rotate-hashed-field) and custom routes.

| Status | Body | When |
| --- | --- | --- |
| `401` | `{ "error": "Unauthorized" }`, with `WWW-Authenticate: Bearer error="invalid_token"` | Unknown or expired token |
| `403` | `{ "error": "insufficient_scope", "error_description": "..." }` | The token lacks the scope, or the route is closed to OAuth |
