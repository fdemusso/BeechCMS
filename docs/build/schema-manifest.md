---
title: Keep your content model in a schema manifest
description: Describe Seeds in beech.schema.ts, review changes in Git and apply them to D1 with the CLI.
type: how-to
---

# Keep your content model in a schema manifest

`beech.schema.ts` describes your content model in typed code. You write it with the DSL exported from `@beechcms/core/schema`, review it in Git like any other source file, and reconcile it with the database through an explicit plan-and-apply step.

> [!IMPORTANT]
> The manifest is the state you want, and D1 stays the runtime source of truth: the Worker never imports `beech.schema.ts`, and no deploy applies it. Nothing changes in your database until you run `beech schema apply`.

Use it to review schema changes in a pull request, to back up the model and to set up a new environment.

## Write the manifest

A scaffolded project already depends on `@beechcms/core`. Elsewhere, install it:

```bash
npm install @beechcms/core
```

| Helper | Purpose |
| :--- | :--- |
| `defineSchema({ seeds })` | Declares the root manifest. Stamps the manifest `version` for you |
| `defineSeed({ ... })` | Declares one content type (a Seed) and its branches |
| `defineField.<type>({ ... })` | Typed field constructors, one per branch type |
| `defineGroup(name, branches)` | A reusable field bundle, expanded at author time |

Import from `@beechcms/core/schema`, not `@beechcms/core`. The package root exports a legacy `defineSeed(seed: Seed): Seed` identity helper that takes the engine's `Seed` shape, including mandatory `br_*` branch ids. Importing that one into a manifest produces confusing type errors on every field.

The helpers give you type inference and autocomplete. They never validate, throw or perform I/O. `defineSchema()` returns a plain, JSON-serializable `BeechSchemaManifest` object.

### A complete manifest

```typescript
// beech.schema.ts
import { defineSchema, defineSeed, defineField, defineGroup } from '@beechcms/core/schema'

// One object with named sub-fields, stored in a single `seo` branch. Reuse the constant in any seed.
const seo = defineField.group({
  alias: 'seo',
  label: 'SEO',
  fields: [
    defineField.text({ alias: 'title', label: 'Search title' }),
    defineField.text({ alias: 'description', label: 'Search description' }),
    defineField.file({ alias: 'image', label: 'Sharing image', fileOptions: { accept: 'image' } }),
  ],
})

// A bundle of separate branches. Author-time only: it leaves no trace in the database.
const publishing = defineGroup('publishing', [
  defineField.date({ alias: 'published_at', label: 'Published on', format: 'datetime' }),
  defineField.boolean({ alias: 'featured', label: 'Featured' }),
])

export default defineSchema({
  seeds: [
    defineSeed({
      slug: 'authors',
      label: 'Author',
      labelPlural: 'Authors',
      displayNameAlias: 'name',
      allowPublicRead: true,
      branches: [
        defineField.text({ alias: 'name', label: 'Name', requiredOnCreate: true }),
        defineField.richtext({ alias: 'bio', label: 'Biography' }),
        defineField.text({
          alias: 'private_email',
          label: 'Contact email',
          policies: { classification: 'confidential' },
        }),
      ],
    }),

    defineSeed({
      slug: 'posts',
      label: 'Post',
      labelPlural: 'Posts',
      displayNameAlias: 'title',
      allowPublicRead: true,
      allowDrafts: true,
      branches: [
        defineField.text({ alias: 'title', label: 'Title', requiredOnCreate: true }),
        defineField.richtext({ alias: 'body', label: 'Body' }),
        defineField.file({ alias: 'cover', label: 'Cover image' }),
        defineField.tags({ alias: 'tags', label: 'Tags' }),
        defineField.relation({
          alias: 'author',
          label: 'Author',
          targetSeed: 'authors',
          onDelete: 'SET NULL',
        }),
        seo,
        publishing, // splices published_at + featured into this seed's branch list
      ],
    }),
  ],
})
```

## Seed options

| Key | Type | Notes |
| :--- | :--- | :--- |
| `slug` | `string` | Required. Also the physical table name: `content_{slug}` |
| `label` | `string` | Required. Singular UI label |
| `labelPlural` | `string` | Falls back to `label` |
| `displayNameAlias` | `string` | Required. Alias of the branch used as the entry's human-readable name |
| `allowPublicRead` | `boolean` | Enables `GET /api/v1/public/:seed`. Default `false` |
| `allowPublicPost` | `boolean` | Enables anonymous `POST /api/v1/public/:seed/add` (public forms). A secret-key write does not need it. Default `false` |
| `defaultPublicStatus` | `'draft' \| 'review' \| 'published'` | Status of an anonymous submission. Default `draft` |
| `allowPublicEdit` | `boolean` | Enables `PUT /api/v1/public/:seed/edit/:id`. Default `false` |
| `allowDrafts` | `boolean` | Generates the `content_{slug}_drafts` staging table. Default `false` |
| `softDelete` | `boolean` | Deprecated, ignored: every seed has a [Trash](/features/trash), and `deleted_at` is always present. Not compared by `beech schema diff` |
| `retentionDays` | `number` | Days a trashed entry is kept before the retention sweep purges it. Integer `0..36500`, overrides the global setting, `0` = never purge |
| `branches` | `ManifestBranch[]` | Required. Order is preserved. It is the physical column order |

## Branch constructors

| Constructor | Branch type | Constructor-specific requirement |
| :--- | :--- | :--- |
| `defineField.text()` | `text` | none |
| `defineField.number()` | `number` | `numberOptions` for min/max/step |
| `defineField.boolean()` | `boolean` | none |
| `defineField.date()` | `date` | `format: 'date' \| 'datetime'` |
| `defineField.richtext()` | `richtext` | Stores a TipTap AST envelope |
| `defineField.json()` | `json` | none |
| `defineField.file()` | `file` | `multiple: true` for an asset list |
| `defineField.tags()` | `tags` | `options` for a fixed vocabulary |
| `defineField.relation()` | `relation` | `targetSeed` is required at compile time |
| `defineField.repeater()` | `repeater` | `fields` is required at compile time |
| `defineField.group()` | `group` | `fields` is required at compile time |

Common branch keys: `alias` (the API field name and SQL column), `label`, `hint`, `requiredOnCreate`, `requiredOnUpdate`, `multiple`, `options`, `format`, `policies`, `targetSeed`, `onDelete`, `fields`.

For `relation`, `repeater` and `group`, the compiler rejects a missing option before `plan` would.

Never write a branch `id`. `br_01`-style ids are optional in the manifest and are filled in only so validation sees a complete Seed. The authoritative id assignment happens at apply time, where the stored id is matched by alias before any new one is minted. A hand-invented id collides with what the engine already minted.

## Reuse fields with `defineGroup`

`defineGroup()` exists so a set of separate branches, such as a publication date and a `featured` flag, is written once. `defineSeed()` splices its branches into the seed's own list at author time, and the group leaves no trace in the canonical JSON or the database. It only copies flat fields. To store one object of named sub-fields, use the `group` type with `defineField.group()` (see [Choose the right field type](/build/choosing-field-structure)).

## Apply the manifest

```bash
# 1. Snapshot the live schema into a reviewable file
npx beech schema export                 # → beech.schema.ts

# 2. Edit the manifest, commit it, open a PR

# 3. What differs between the manifest and the deployed schema? (exit 1 on drift)
npx beech schema diff

# 4. What would applying it change? (writes nothing)
npx beech schema plan

# 5. Apply through the control plane
npx beech schema apply

# 6. Refresh consumer types from the new live state
npx beech types generate
```

`export` sorts Seeds by slug and emits canonical JSON, so two exports of the same database are byte-identical and a Git diff shows only schema changes. The exported file imports `defineSchema` and embeds the seed payload as a JSON literal rather than a tree of `defineField` calls; a hand-authored manifest and an exported one erase to the same value.

> [!WARNING]
> `apply` never deletes a seed that is absent from the manifest, and never performs a drop, rename, or retype. Removing a field from `beech.schema.ts` does not drop the column. The server refuses destructive intent and names the endpoint that can perform it. See [Danger Zone Operations](/build/schema-modeling#danger-zone-operations).

The CLI never executes SQL and never opens D1 directly: every write goes through the control plane (`POST /api/seeds/:slug/mcp-*`). The first `plan` or `apply` authorizes the `beech-mcp-cli` OAuth client once; the grant is cached in `~/.beechcms/mcp-tokens.json` and revocable from **Settings → Connected apps**.

## Validate the manifest in a script

The same module powers the CLI, so scripts and CI jobs can use it directly:

| Export | Purpose |
| :--- | :--- |
| `validateManifest(manifest)` | Returns `SeedValidationIssue[]`: version check, serializability, and the engine's whole-set validation including cross-seed relation targets. Never throws |
| `toCanonicalJson(manifest)` / `fromCanonicalJson(json)` | Deterministic serialization round trip |
| `manifestToSeeds(manifest)` / `seedsToManifest(seeds)` | Bridge to the engine's `Seed[]` shape |
| `emitManifestModule(manifest)` | Renders the `beech.schema.ts` module source |

```typescript
import { validateManifest } from '@beechcms/core/schema'
import manifest from './beech.schema'

const issues = validateManifest(manifest)
const fatal = issues.filter((issue) => issue.fatal)

if (fatal.length > 0) {
  for (const issue of fatal) console.error(`${issue.slug}: ${issue.messages.join(', ')}`)
  process.exit(1)
}
```

Validation is cross-seed on purpose: a `relation` whose `targetSeed` does not exist in the manifest is caught here, before a plan is ever requested.

## Related

- [Model your content](/build/schema-modeling): Seed and Branch options, destructive changes.
- [CLI commands](/build/cli-workflows): every command and flag.
- [Protect fields with policies](/build/field-policies)
- [Client SDK](/reference/client-sdk): query with the generated types.
