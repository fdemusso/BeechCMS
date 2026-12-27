---
title: Upgrade a project
description: Move a BeechCMS project to a newer version and go back if something fails.
type: how-to
---

# Upgrade a project

This guide moves a project created with `npx @beechcms/cms` to the latest version. It assumes the project is already [deployed](/build/deploy).

## Read what changed

Open [CHANGELOG.md](https://github.com/fdemusso/BeechCMS/blob/master/CHANGELOG.md) and read every entry between your version and the new one. Follow the breaking changes and the upgrade steps of each, oldest first: some ask for a change in `worker.ts` or `wrangler.jsonc`. Your versions are in `package.json`.

## Back up

Note the time and the current position of the production database, so that you can return to it:

```bash
npx wrangler d1 time-travel info <project-name>-db
```

Commit `package.json` and `package-lock.json`. For a copy of the files too, see [Back up and restore](/build/backup-and-restore).

## Update the packages

```bash
npx beech update
npm install --save-dev @beechcms/cli@latest
```

`beech update` does two things:

1. runs `npm install @beechcms/api@latest @beechcms/core@latest`
2. applies the migrations to your local database

It does not update the CLI or Wrangler, and it does not touch the production database. If the install fails, the command suggests `npm install --legacy-peer-deps`.

If the project has agent files from `beech agent setup`, refresh them:

```bash
npx beech agent setup --force
```

## Check locally

```bash
npm run dev
```

Sign in at `http://localhost:8789/admin` and open the content types you use. If your code reads content through `@beechcms/client`, update it too and regenerate the [types](/build/cli-workflows#types-generate).

## Update production

```bash
npx beech deploy
```

The command lists the pending migrations, asks before it applies them, and then deploys. From CI, [apply them first](/build/deploy#deploy-from-ci).

Then check the result as in [Deploy a project](/build/deploy#check-the-result).

## Go back

Migrations only go forward: BeechCMS ships no down migrations. To return to the previous version:

1. Restore `package.json` and `package-lock.json` from Git and run `npm install`.
2. Restore the database to the position you noted:

   ```bash
   npx wrangler d1 time-travel restore <project-name>-db --bookmark=<bookmark>
   ```

3. Deploy with `npx beech deploy`.

> [!WARNING]
> Restoring the database discards everything written after that position, including form submissions received in the meantime. Read [what to run after a restore](/build/backup-and-restore#after-a-restore).
