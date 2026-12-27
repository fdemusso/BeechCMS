# BeechCMS — Release Guide

This document covers the independent package versioning scheme, intelligent Git Diff change detection, and how to cut releases using the automated release script (`scripts/release.mjs`).

---

## 🎯 Versioning Strategy

BeechCMS uses **independent per-package semantic versioning** with a preview channel. Each package in the monorepo has its own version and release lifecycle based on actual modifications.

| Format | Channel | npm / pnpm tag | Purpose |
|---|---|---|---|
| `<version>-preview.N` | Preview | `next` | Early adopters, feature branches, CI testing |
| `<version>` | Stable | `latest` | Production releases, default installation |

- **Preview builds**: Increment `N` (`0.6.0-preview.1` → `0.6.0-preview.2`) for every incremental preview publish.
- **Promoting to Stable**: Running a stable release promotes `0.6.0-preview.N` → `0.6.0`.
- **Semver Bumps**: When bumping `patch`, `minor`, or `major`, preview numbers reset to `1` (e.g. `0.6.0` → `0.7.0-preview.1`).

---

## 🧠 Smart Git Diff Detection

The release script detects which packages were modified since their last release by inspecting git history:

1. **Package Base Discovery**: Finds the latest tag matching `@beechcms/<pkg>@*` or `<pkg>@*` (or the last commit that touched `<package-dir>/package.json`).
2. **Git Diff Inspection**: Runs `git diff --name-only <baseRef>..HEAD -- <package-dir>` (and checks uncommitted working tree changes).
3. **Selective Bumping & Publishing**:
   - Only packages with file modifications are bumped and published to npm.
   - Unchanged packages are skipped (`💤 unchanged`).
4. **Dependency Cascading**:
   - When a package is bumped, all workspace dependencies pointing to it (`workspace:^<version>`) are automatically updated across all `package.json` files.
   - Consumer packages are automatically cascaded for a patch release (configurable via `--no-cascade`).
   - Special case: When `apps/dashboard` changes, `@beechcms/api` is automatically marked for release because compiled dashboard assets are bundled into `@beechcms/api`.

---

## 📋 Monorepo Packages

| Package | Directory | Published to npm | Description |
|---|---|---|---|
| `@beechcms/core` | `packages/core` | ✅ Yes | Botanical Engine, types, validation |
| `@beechcms/client` | `packages/client` | ✅ Yes | Universal TypeScript HTTP SDK & subpaths |
| `@beechcms/forms-react` | `packages/forms-react` | ✅ Yes | Secure React form toolkit & anti-bot |
| `@beechcms/widget-sdk` | `packages/widget-sdk` | ✅ Yes | Custom dashboard widgets SDK |
| `@beechcms/cli` | `packages/cli` | ✅ Yes | `npx beech` CLI (schema, types, forms, deploy, etc.) |
| `@beechcms/mcp` | `packages/mcp` | ✅ Yes | Model Context Protocol server & agent skill |
| `@beechcms/search-client` | `packages/search-client` | ✅ Yes | Client library for BeechCMS search endpoints |
| `@beechcms/api` | `apps/api` | ✅ Yes | Worker factory, migrations, dashboard bundle |
| `@beechcms/dashboard` | `apps/dashboard` | ❌ No | Bundled into `@beechcms/api/assets/dashboard` |
| `@beechcms/cms` | `.` (root) | ✅ Yes | Root scaffolder (`npx @beechcms/cms`) |

---

## 🚀 The Release Script

Located at `scripts/release.mjs`.

### Syntax

```bash
node scripts/release.mjs [bump] [options]
```

Or via pnpm shortcuts:

```bash
pnpm release                 # Stable release for modified packages
pnpm release:preview         # Preview release for modified packages
pnpm release:current         # Publish current versions as-is (no bump, no diff detection)
pnpm release patch           # Bump patch on modified packages
pnpm release minor           # Bump minor on modified packages
pnpm release major           # Bump major on modified packages
```

### Subcommands & Manual Management

| Command | Usage | Description |
|---|---|---|
| `list`, `ls` | `pnpm release list` | Displays a table of all packages, current versions, npm publish status, and git changes |
| `get` | `pnpm release get [pkg]` | Displays the current version for a package (or all packages if omitted) |
| `set` | `pnpm release set <pkg> <version>` | Sets the exact version for a package, updates internal dependencies across the workspace, and syncs lockfile |

### Release CLI Options & Flags

| Flag / Option | Alias | Description |
|---|---|---|
| `--preview` | | Publish to `next` tag with `-preview.N` suffix |
| `--dry-run` | | Simulate all steps (change detection, version math, tags) without modifying files or publishing |
| `--bump <type>` | `patch`, `minor`, `major` | Explicit semver increment type |
| `--filter <pkg>` | `-p <pkg>` | Target specific package(s), comma-separated (e.g. `-p client` or `-p client,forms-react`) |
| `--all` | `--force` | Force bump and release of ALL packages regardless of git diff |
| `--current` | | Publish packages at their **current** version — skips bump, git diff detection, and LICENSE update; just builds and publishes what's already in `package.json` |
| `--no-cascade` | | Do not bump dependent packages when an upstream package is bumped |
| `--since <ref>` | | Custom git ref/commit to compare diff against (default: auto-detected per package) |
| `--help` | `-h` | Display help manual |

---

## 🛠️ Version Management Examples

```bash
# List all packages in monorepo, versions, and modified status
pnpm release list

# Get current version of a package
pnpm release get client

# Manually set an exact version and auto-sync workspace dependencies
pnpm release set client 0.8.0-preview.2
```

---

## 💡 Common Workflows

### 1. Release only changed packages (Standard Stable Release)

```bash
# Releases only packages with git modifications since their last release
pnpm release patch
```

### 2. Preview Release

```bash
# Bumps preview number (-preview.N) on modified packages and publishes to npm @next
pnpm release:preview
```

### 3. Release a Single Specific Package

```bash
# Target only @beechcms/client
pnpm release -p client patch

# Or preview release for a single package
pnpm release -p forms-react --preview
```

### 4. Monorepo-Wide Release (Force All)

```bash
# Bumps and publishes all packages
pnpm release --all minor
```

### 5. Dry-Run Simulation

```bash
# View the release plan table without modifying any files
pnpm release --dry-run patch
```

### 6. Publish Current Versions (no bump)

Use this to (re-)publish packages exactly as they are — e.g. a previous publish failed partway, or a version was set manually via `pnpm release set` and never pushed to npm. No version bump, no git diff detection, no LICENSE change, no commit — only build, publish, and tag (skipping any tag that already exists).

```bash
# Publish current versions of all publishable packages
pnpm release:current

# Publish current version of a single package
pnpm release --current -p client

# Simulate without publishing
pnpm release --current --dry-run
```

---

## 🔄 Release Execution Pipeline

When executed, the script performs the following atomic steps:

1. **Diff Detection & Plan Display**: Analyzes git history and prints a table of changes and planned version increments.
2. **Version Bump & Dependency Sync**: Updates `"version"` in manifests and syncs all internal `workspace:^<version>` references.
3. **License Update**: Updates the Change Date in `LICENSE`.
4. **Lockfile Refresh**: Runs `pnpm install --no-frozen-lockfile` to ensure lockfile integrity.
5. **Build & Validation**: Runs `turbo run type-check --force` and `turbo run build --force`.
6. **Dashboard Asset Copy**: Copies compiled admin dashboard (`apps/dashboard/dist/admin`) into `@beechcms/api/assets/dashboard`.
7. **NPM Publish**: Publishes each bumped package to pnpm with `--access public --tag <next|latest>`.
8. **Git Commit & Tags**:
   - Commits modified `package.json` files and lockfile.
   - Tags each published package with `@beechcms/<pkg>@<version>`.
   - Tags root release `v<version>` when applicable.

> **With `--current`**: steps 2–4 (version bump, dependency sync, LICENSE update, lockfile refresh) are skipped entirely. The script goes straight to build → publish, then tags the published package(s) at their current version (git tag only, no commit) — skipping any tag that already exists.

---

## 🛡️ Atomic Rollback Safety

If any failure occurs during type checking, building, or lockfile installation:
- The script automatically **restores all `package.json` files and `LICENSE`** to their exact pre-release snapshot.
- No partial file changes are left behind.

---

## 🔐 Security releases

This section is the single source for vulnerabilities in BeechCMS: `woodpecker_hunter.md`, `bug_fixer.md` and the review stage point here. A release needs it when its `CHANGELOG.md` section has a `### Security` part that fixes something exploitable in a published version. Only the latest version is supported (`.github/SECURITY.md`): no backports, no advisories per old line.

**Reports from outside** arrive through GitHub private vulnerability reporting as advisories in `triage` state (or by email: create the draft yourself). `.github/SECURITY.md` promises an acknowledgement in 48 hours, an assessment in 7 days and a fix within 90; accept a valid report into a draft.

**Before the fix is out.** A vulnerability is tracked in a **draft** security advisory, never in a public issue. Everything committed to this public repository (commits, PR bodies, test names, sprint plans, review reports, changelog) states the rule that now holds, never how to break it.

```bash
# list drafts and published advisories
gh api repos/fdemusso/BeechCMS/security-advisories --jq '.[]|"\(.ghsa_id) \(.state) \(.summary)"'
# create a draft (advisory.json: summary, description, severity, vulnerabilities[] with
# package {ecosystem: "npm", name}, vulnerable_version_range, patched_versions)
gh api -X POST repos/fdemusso/BeechCMS/security-advisories --input advisory.json --jq .ghsa_id
```

**Order of a security release.** Each step needs the one before it.

1. Fixes merged into `devs`; `CHANGELOG.md` dated, with upgrade steps and breaking changes.
2. **The maintainer** publishes from `devs` (`pnpm release patch`, then `git push && git push --tags`). This comes before the merge into `master`, otherwise `auto-release.yml` publishes from `master` with generated notes.
3. PR `release: X (devs → master)`, squash merge once CI is green.
4. Check every package on npm, then complete the advisory drafts: affected range, patched version, upgrade steps, and a score. One advisory per patched version may group several findings; score the worst one with `-f cvss_vector_string='CVSS:3.1/...'` (GitHub derives the severity, so do not send `severity` with it). Check the preconditions in the code of the affected version before choosing the vector.
5. **The maintainer** publishes the advisories (a published advisory cannot go back to draft).
6. **The maintainer** deprecates the vulnerable versions, only in the packages whose own code had the flaw:
   ```bash
   pnpm deprecate "@beechcms/<pkg>@<X.Y.Z" "Security issues: upgrade to X.Y.Z or later. See https://github.com/fdemusso/BeechCMS/security/advisories" --otp <code>
   # with a passkey there is no code, and pnpm does not open the browser confirmation:
   pnpm dlx npm@latest deprecate "@beechcms/<pkg>@<X.Y.Z" "<same message>"
   ```
   Then confirm with `pnpm view @beechcms/<pkg>@<old version> deprecated`, one preview version included.
7. GitHub release with links to the advisories; close the milestone.

An agent prepares drafts and commands and checks the results; publishing packages, publishing advisories and deprecating are the maintainer's actions. A dependency update released by `auto-release.yml` needs no advisory of ours unless the flaw was exploitable through BeechCMS.

---

## 🤖 Dependency updates without a human

Dependabot keeps dependencies (security patches included) current and the release pipeline publishes them. Three workflows cooperate; none needs a person for a routine update.

| Workflow | Trigger | What it does |
|---|---|---|
| `dependabot-automerge.yml` | Dependabot PR to `master` | Regenerates a stale `pnpm-lock.yaml`, runs the guard, approves and enables auto-merge. The required checks (unit, integration, flow, e2e) still gate the merge. |
| `dependabot-maintenance.yml` | push to `master`, daily, manual | `keep-fresh` updates approved PRs that fell behind `master` (the ruleset requires up-to-date branches); `watchdog` (Mondays) opens one issue listing the PRs that will not merge by themselves. |
| `auto-release.yml` | daily 05:00 UTC, manual | Bumps and publishes the packages that changed since their last tag (nothing to do on most days), pushes the release commit and tags, creates the `v*` GitHub Release and merges `master` back into `devs`. Batching by day means several merged Dependabot PRs produce one patch bump, not one each. |

**Few PRs, few releases.** Dependabot opens version updates monthly, in one grouped PR (minor and patch only), and security updates as soon as they exist, also in one grouped PR. Routine major bumps are ignored on purpose (a major is a migration: do it by hand); a security update that needs a major still opens a PR and lands on the watchdog list. Release now instead of waiting for the daily run: `gh workflow run auto-release.yml`.

**The guard** (`scripts/lib/dependabot-guard.mjs`) refuses auto-merge, labels the PR `needs-review` and comments once when the PR:
- changes anything but `package.json`, `pnpm-lock.yaml` or workflow files;
- lowers a dependency range (a grouped update applies one target version to every directory, which downgrades packages that were ahead);
- bumps a major version.

Those PRs stay open on purpose; the watchdog issue lists them.

**Known limitation: mixed major versions across workspaces (PR #828, Oct 2026).** The first monthly `routine` PR (#828) lowered 24 ranges (`vitest` 5→4.1, `@vitest/coverage-v8` 5→4.1, `@types/node` 26→24, `@cloudflare/workers-types` 5→4). The guard caught it correctly. Cause: `apps/api` had to stay on vitest 4 because `@cloudflare/vitest-pool-workers` (0.23.0, since deprecated) had peer `vitest ^4.1`, while the other workspaces moved to vitest 5; Dependabot ignores majors and applies one target to every manifest, so it dragged everyone back. Mitigation at the time: `vitest` and `@vitest/*` were in the `ignore` list of `.github/dependabot.yml`, and `@types/node` / `workers-types` were aligned in every workspace. Resolved in #829: `apps/api` moved to `@cloudflare/vitest-plugin` (peer `vitest ^4.1 || ^5.0`), the whole workspace is on vitest 5 and the ignore entries are gone. Rule (still valid): when a dependency has to lag in one workspace, ignore it in Dependabot instead of leaving mixed ranges, and link the issue that removes the ignore.

**Release detection** compares each package with its latest `@beechcms/<pkg>@<version>` tag by tree, so it survives squash merges. A change to `devDependencies`, `scripts` or `version` alone does not release a package.

**Operating it**
- Pause the pipeline: `gh workflow disable auto-release.yml` (re-enable with `gh workflow enable auto-release.yml`).
- A failed release run opens an issue; a conflicting back-merge opens a `master` → `devs` pull request and fails the `Sync master into devs` job.
- Secrets used: `RELEASE_PAT` (push, approvals, issues), `NPM_TOKEN` (publish).
