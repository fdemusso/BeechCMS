---
title: Reference
description: Index of the API, package, configuration and security reference.
type: reference
---

# Reference

The Worker has two API surfaces. The Public API (`/api/v1/public/*`) takes an API key. The internal API (`/api/*`) takes a Dashboard session or an OAuth token. Locally the Worker is at `http://localhost:8789`; in production, at your Worker's URL.

## API

| Page | Covers |
|---|---|
| [Public API](/reference/public-api) | Key-based reads and writes |
| [Internal Content API](/reference/internal-content) | Entries, field rotation |
| [Drafts and trash API](/reference/drafts-and-trash-api) | Drafts, soft delete, purge |
| [Import and export API](/reference/import-export-api) | Bulk transfer |
| [Views and notifications API](/reference/views-and-notifications-api) | Saved views, notifications |
| [Seed builder](/reference/seed-builder) | Schema changes |
| [Media engine](/reference/media-engine) | Uploads and delivery |
| [Widget API](/reference/widget-api) | Dashboard data queries |
| [Dashboard layout API](/reference/dashboard-layout) | Layouts |
| [Automations API](/reference/automations-api) | Triggers and actions |
| [Auth endpoints](/reference/auth-endpoints) | Login, refresh, password reset |
| [Account API](/reference/account-api) | The signed-in account |
| [OAuth API](/reference/oauth-api) | Authorization server |
| [RBAC API](/reference/rbac-api) | Accounts, roles, invitations |
| [Error model](/reference/error-model) | Error responses |

## Packages

| Page | Package |
|---|---|
| [Client SDK](/reference/client-sdk) | `@beechcms/client` |
| [Forms React SDK](/reference/forms-react) | `@beechcms/forms-react` |
| [Search client](/reference/search-client) | `@beechcms/search-client` |
| [Widget SDK](/reference/widget-sdk) | `@beechcms/widget-sdk` |
| [MCP server](/reference/mcp-server) | `@beechcms/mcp` |

The generated [TypeScript API](/api/) lists package types and signatures.

## Configuration

| Page | Covers |
|---|---|
| [Configuration](/reference/configuration) | Variables, secrets and bindings |
| [App config](/reference/app-config) | `BeechConfig` |

## Security and internals

| Page | Covers |
|---|---|
| [Security stack](/reference/security-stack) | Authentication, permissions, limits, headers |
| [Threat map](/reference/threat-map) | Surfaces, defenses, open gaps |
| [Architecture reference](/reference/architecture) | Request pipeline, for contributors |
