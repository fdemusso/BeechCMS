![beechLogoDark.png](../docs/public/images/beechLogoDark.png)

# BeechCMS

**A headless CMS your client can run for $0 a month.**

You build the site. You hand it over. Your client edits their own content for as long as they like, on their own Cloudflare account, with no hosting bill and no maintenance contract.

BeechCMS runs entirely on Cloudflare: a Worker for the API and the Dashboard, D1 (SQLite) for the database, R2 for media and Queues for background jobs. All four are included in Cloudflare's free plan, within [daily and monthly limits](https://developers.cloudflare.com/workers/platform/pricing/). [What is BeechCMS](https://fdemusso.github.io/BeechCMS/start/) describes the parts.

**See it running:** [a construction company's website](https://impresa-edile-web.demusso1617.workers.dev). Its blog, photos and content are all managed through BeechCMS, on the free tier. A read-only guest login for the Dashboard is in progress.

> [!NOTE]
> **Beta, on the way to 1.0.** Pin a version and keep a [backup](https://fdemusso.github.io/BeechCMS/build/backup-and-restore). In a load test on Cloudflare's free plan, 10 visits a second for 10 minutes gave 0 failed requests out of 24,000 (p95 91 ms). Public reads had no errors up to about 40 visits a second ([method and limits](https://fdemusso.github.io/BeechCMS/testing#load-tests)).

## Quick start

```bash
npx @beechcms/cms@latest my-app
```

You need Node.js 22.19 or later. The wizard scaffolds the project and installs its dependencies. Add `--yes` to skip the wizard and use the starter template.

Then start it:

```bash
cd my-app
npm run dev
```

`npm run dev` applies the database migrations, then serves the API and the Dashboard at `http://localhost:8789/admin`, where you create your administrator account. Local development, media uploads included, needs no Cloudflare account.

Next, [build your first project](https://fdemusso.github.io/BeechCMS/start/first-project), connect it to [React, Next.js, Astro or another framework](https://fdemusso.github.io/BeechCMS/start/#where-to-go-next), and [deploy it](https://fdemusso.github.io/BeechCMS/build/deploy).

## Why Beech

### Your client pays nothing to keep it running

The project runs in the client's own Cloudflare account, which is the only account it needs. Two optional features can add a cost: [email](https://fdemusso.github.io/BeechCMS/build/configure-email) goes through a delivery provider, and Cloudflare bills [image resizing](https://fdemusso.github.io/BeechCMS/build/serve-media#resize-with-presets) under its Images pricing.

Editors have [their own guides](https://fdemusso.github.io/BeechCMS/manage/), written without code, that you can hand over with the site.

### Real SQL tables, not JSON blobs

BeechCMS compiles every content type into its own D1 table. Numbers are stored as `REAL` and dates as `INTEGER`, so SQL can compare and sum them, and [full-text search](https://fdemusso.github.io/BeechCMS/features/search) uses SQLite FTS5. The [architecture page](https://fdemusso.github.io/BeechCMS/resources/architecture) describes the data model.

### Declarative content modeling: Seeds, Branches and Fruit

A **Seed** is a content type, a **Branch** is one of its fields, and a **Fruit** is a saved entry. You can [model content in the Dashboard](https://fdemusso.github.io/BeechCMS/build/schema-modeling) or in code, with the `@beechcms/core/schema` DSL.

The code version is a [schema manifest](https://fdemusso.github.io/BeechCMS/build/schema-manifest), `beech.schema.ts`: typed, reviewed in Git and applied with the CLI. D1 stays the runtime authority, and no deploy applies the manifest.

```typescript
// beech.schema.ts
import { defineSchema, defineSeed, defineField, defineGroup } from '@beechcms/core/schema'

// Reusable bundle of Branches, expanded at author time
const seo = defineGroup('seo', [
  defineField.text({ alias: 'meta_title', label: 'Meta title' }),
  defineField.text({ alias: 'meta_description', label: 'Meta description' }),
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
          alias: 'contact_email',
          label: 'Contact email',
          policies: { classification: 'Confidential', privacy: 'encrypt', public: false },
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
        seo, // Adds meta_title and meta_description to this Seed
      ],
    }),
  ],
})
```

Compare the manifest with the database, then apply it:

```bash
npx beech schema export   # Write the live schema to beech.schema.ts
npx beech schema diff     # Compare the manifest with the database
npx beech schema plan     # Preview the changes, write nothing
npx beech schema apply    # Apply the additive changes
npx beech types generate  # Generate TypeScript types from the database
npx beech types check     # Exit with 1 if the generated types are out of date
```

`apply` only adds. It never drops, renames or retypes a Branch. The [CLI reference](https://fdemusso.github.io/BeechCMS/build/cli-workflows) lists every command and flag.

### Type-safe queries with the client SDK

Read your content with `@beechcms/client`. With the generated types it infers the shape of each entry, and it can filter by a relation or include the related entries in the same request:

```typescript
import { createBeechServerClient } from '@beechcms/client/server'

const beech = createBeechServerClient({
  baseUrl: 'https://cms.example.com',
  secretKey: process.env.BEECH_SECRET_KEY!,
})

// Published entries, newest first, with the author expanded in the same request
const { data: posts, error } = await beech
  .collection('posts')
  .include(['author'])
  .orderBy('created_at', 'desc')
  .limit(10)
  .list()
```

The [client SDK reference](https://fdemusso.github.io/BeechCMS/reference/client-sdk) covers filters, pagination and writes. Without TypeScript, call the [Public API](https://fdemusso.github.io/BeechCMS/reference/public-api) over HTTP.

### What editors and developers get

- **[Views](https://fdemusso.github.io/BeechCMS/features/editorial-views):** show the same entries as a table, a kanban board or a gallery, and save each view for the team.
- **[Drafts](https://fdemusso.github.io/BeechCMS/features/drafts):** prepare changes to a published entry without touching the live version.
- **[Media library](https://fdemusso.github.io/BeechCMS/manage/media-library):** folders, search and the entries that use each file. [Private files](https://fdemusso.github.io/BeechCMS/build/serve-media#use-private-files) open through short-lived signed links.
- **[Import and export](https://fdemusso.github.io/BeechCMS/manage/import-and-export):** CSV and NDJSON files, imported in the background.
- **[Entry templates](https://fdemusso.github.io/BeechCMS/build/entry-templates):** prepared values for new entries, for people and for agents.
- **[Localization](https://fdemusso.github.io/BeechCMS/features/localization):** translate single fields and keep one entry for all languages.
- **[Alt text and SEO](https://fdemusso.github.io/BeechCMS/build/seo-and-images):** describe images, mark decorative ones and fill the meta tags of your site.
- **[Forms](https://fdemusso.github.io/BeechCMS/build/add-forms):** let visitors submit entries, with bot protection and no key in the browser.
- **[Automations](https://fdemusso.github.io/BeechCMS/build/create-automations):** send an email or a [signed webhook](https://fdemusso.github.io/BeechCMS/build/verify-webhooks), or write an entry, when content changes or on a schedule.
- **[Roles and permissions](https://fdemusso.github.io/BeechCMS/manage/roles-permissions):** custom roles, assigned per content type, and invitations.
- **[Field policies](https://fdemusso.github.io/BeechCMS/build/field-policies):** encrypt or hash a value, and keep it out of the Public API.
- **[Trash](https://fdemusso.github.io/BeechCMS/features/trash):** restore deleted entries until their retention time ends.
- **[AI assistants](https://fdemusso.github.io/BeechCMS/start/mcp):** Claude Code, Cursor and other MCP clients can inspect the schema, plan additive changes and run scripts with your permissions.

### A dependency, not a boilerplate

Your project holds the configuration and [your own hooks](https://fdemusso.github.io/BeechCMS/build/business-rules). The API and the Dashboard come from `@beechcms/api`, so an update is a package update: follow [Upgrade a project](https://fdemusso.github.io/BeechCMS/build/upgrade).

## Built with

Cloudflare Workers, Hono v4, D1 (SQLite), R2, Queues, React 19 with Vite 8, Tailwind CSS v4 with shadcn/ui, TanStack Query v5, TipTap v3, Zod v4, `jose` JWT with bcryptjs for auth, Turborepo v2 and Vitest v5. Monorepo packages: `@beechcms/core` (the Botanical Engine and the schema manifest DSL), `@beechcms/client` (fluent query builder), `@beechcms/cli`, `@beechcms/mcp`, `@beechcms/forms-react`, `@beechcms/widget-sdk`, `@beechcms/search-client`.

## Documentation

Full docs: https://fdemusso.github.io/BeechCMS/

- [Start](https://fdemusso.github.io/BeechCMS/start/): what BeechCMS is, the first project and the framework guides.
- [Build](https://fdemusso.github.io/BeechCMS/build/): model content, show it on a site, extend and deploy.
- [Manage](https://fdemusso.github.io/BeechCMS/manage/): daily work in the Dashboard, for editors and administrators.
- [How it works](https://fdemusso.github.io/BeechCMS/features/): the reasons behind each feature, and its limits.
- [Reference](https://fdemusso.github.io/BeechCMS/reference/): APIs, packages, configuration and security.
- [Contribute](https://fdemusso.github.io/BeechCMS/resources/): repository setup, architecture and [tests](https://fdemusso.github.io/BeechCMS/testing).

## Security

BeechCMS runs a [Coordinated Vulnerability Disclosure](SECURITY.md) process. Report a vulnerability privately with [Report a vulnerability](https://github.com/fdemusso/BeechCMS/security/advisories/new), never in a public issue. Fixes go into the latest release, and published [advisories](https://github.com/fdemusso/BeechCMS/security/advisories) list the affected versions. Before you go live, read the [threat map](https://fdemusso.github.io/BeechCMS/reference/threat-map).

## Contributing

Pull requests are welcome and target `devs`: read the [contributing guide](CONTRIBUTING.md) first, then [set up the repository](https://fdemusso.github.io/BeechCMS/resources/development).

## Why I built this

In 2025 I lost a €2,000 contract for a React website for a construction company. They needed a blog with photos of new builds and a contact form. WordPress had already burned them once, and every other option meant a dedicated backend, hosting and a managed database. The running costs pushed my quote above what a bigger agency with its own tooling could offer.

So I built the CMS I needed. Workers, D1 and R2 on Cloudflare's free tier made the whole backend free to run. BeechCMS is my first serverless project: I learned Workers and D1 by building it, and it is heading toward a public 1.0.

The name came from the beech wood desktop I had just finished building, while I was staring at a CMS with no name. Then the model fell into place: seeds, branches, fruit.

## Licensing

| Package | License | Details |
|---|---|---|
| `@beechcms/*` (`core`, `client`, `cli`, `mcp`, `widget-sdk`, `forms-react`, `search-client`) | MIT | Free for any use, including commercial |
| `apps/api` | BUSL-1.1 | Free for self-hosting; see the Additional Use Grant |
| `apps/dashboard` | BUSL-1.1 | Free for self-hosting; see the Additional Use Grant |

Self-hosting is always free. The BUSL-1.1 only restricts offering BeechCMS as a CMS-as-a-Service to third parties. On the Change Date stated in [`LICENSE`](../LICENSE), these components convert automatically to GPL v2+.

More detail in the [licensing guide](https://github.com/fdemusso/BeechCMS/blob/master/docs/LICENSING.md). For commercial licensing inquiries: demusso1617@gmail.com
