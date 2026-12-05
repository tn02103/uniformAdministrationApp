
## Getting Started
### First Steps
- create .env
- run `npm i`
- connect to database or create database
### Start Project:
- `npm run dev` to start in development mode
- `npm run build` & `npm run start` to start project as Production build

## .env
All configuration is read at runtime. `npm run build` needs no env vars and no database, so one build can serve every stage.
```
DATABASE_URL="postgres://{{username}}:{{password}}@{{url}}/{{database}}"
DATABASE_URL_SHADOW=Database for prisma migrations
STAGE={{DEV | BETA | PRO}}
SITE_URL=public base URL of the app, e.g. https://uniform.example.org (used for robots.txt and sitemap.xml; defaults to http://localhost:3021)
IRON_SESSION_COOKIE_NAME=name of the ironSession cookie
IRON_SESSION_KEY=complex password at least 32 characters long
REFRESH_TOKEN_KEY=secret to generate refreshtoken at least 32 characters long
DEFAULT_REDIRECT_URL=optional fallback target of /api/redirects
CRON_SECRET=bearer token of the cron routes (/api/cron/*), at least 32 characters: `openssl rand -hex 32`. Without it the cron routes answer 503 and do nothing
EMAIL_HOST, EMAIL_PORT, EMAIL_USER, EMAIL_PASSWORD=SMTP server for outgoing mails
USER_PASSWORD=password used in db Seed
TEST_USER_PASSWORD=password used by tests
TEST_WORKERS=amount of playwrigt workers
DEV_ORIGINS=optional JSON array of extra origins allowed to access the dev server, e.g. ["192.168.0.10"]
```
Do not add `NEXT_PUBLIC_*` variables: they are inlined at build time. The only exception is `NEXT_PUBLIC_STAGE=TEST`, which `npm run build:test` sets for the E2E test build.

## Database/ Prisma
### To initialize:
- add DATABASE_URL to .env
- run `npx prisma db push` to create tables
- run `npx prisma db seed` to fill tables with DEV-Data


### Migrations
- run `npx prisma migrate deploy` for migrations in production server
- run `npx prisma migrate dev` to generate new migration on dev Server
- run `npx prisma migrate reset` to reset the database. Since Prisma 7 it no longer runs the seed: run `npx prisma db seed` afterwards (or use `npm run db:reset`).


## Docker
One image serves every stage (Dev, Beta, Pro). It contains no secrets and no configuration: everything comes from the runtime env vars listed above. The cluster nodes are amd64.

Build:
```
docker build --platform linux/amd64 -t uniform-administration .
```
CI passes the published version as `--build-arg APP_VERSION=<version>`. It is written into the image's `package.json` before the build, so `/api/version` shows the full version, including the sha of a Dev snapshot. Without it, the version from `package.json` is used.

The image contains:
- `/app`: the Next.js standalone server, started by default (`node server.js`) on port `3000`. It runs as user `node` and logs to stdout/stderr only.
- `/app/migrate`: the Prisma CLI, `schema.prisma`, the migrations and the seed bundled into one JS file (`prisma/seed.mjs`). Run migration commands from this directory.

Commands (`$DATABASE_URL` must be reachable from the container):
```
# start the app; /api/version needs no database and no auth
docker run -p 3000:3000 -e DATABASE_URL -e SITE_URL -e IRON_SESSION_COOKIE_NAME -e IRON_SESSION_KEY -e REFRESH_TOKEN_KEY uniform-administration

# apply migrations (Beta, Pro)
docker run --rm -w /app/migrate -e DATABASE_URL uniform-administration prisma migrate deploy

# reset the database and seed it with DEV data (Dev only: deletes all data)
docker run --rm -w /app/migrate -e DATABASE_URL -e USER_PASSWORD uniform-administration sh -c "prisma migrate reset --force && prisma db seed"
```


## Helm
The chart in `charts/uniform-administration` deploys the image with a Deployment, Service, Ingress (Traefik) and ConfigMap. It contains **no database and no Secrets**. All values are documented in [values.yaml](charts/uniform-administration/values.yaml).

- Secret env vars (`DATABASE_URL`, session keys, `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY`, …) come from an existing Secret, referenced by `existingSecret`.
- Non-secret env vars (`STAGE`, `SITE_URL`, …) go in `env` and are rendered into the ConfigMap.
- The database is migrated by an initContainer before the app starts. If it fails, the app does not start:
  - `migration.mode: deploy` runs `prisma migrate deploy` (Beta, Pro).
  - `migration.mode: reset` resets the database and seeds it on every pod start (Dev only; requires `replicaCount: 1`).
- Probes: liveness uses `/api/version` (no database), so a database outage never restarts the pod. Readiness uses `/api/health/ready`: it answers `200` only while the database responds within 2 seconds, otherwise `503`, and the pod gets no traffic.
- `strategy` defaults to `Recreate`. Set it to `RollingUpdate` for zero-downtime updates; migrations must then be compatible with the version still running.
- CronJob `<release>-anonymize` (`cronJobs.anonymization`, on by default): once a day it sends `POST /api/cron/anonymize` to the Service (cluster-internal) with `Authorization: Bearer $CRON_SECRET`. The route anonymizes resigned members of organisations with anonymization mode `AFTER_DAYS` once their waiting period has passed. **`existingSecret` must contain the key `CRON_SECRET`**, otherwise the job's pod does not start. The job fails on any non-2xx answer; its log shows the counts of the run. To trigger a run by hand: `kubectl create job --from=cronjob/<release>-anonymize anonymize-manual`.
- `ingress.blockCronRoutes` (on by default) blocks `/api/cron/*` at the Ingress with a Traefik Middleware: requests from outside get `404`, only the CronJobs inside the cluster reach the cron routes. It needs Traefik with the `kubernetescrd` provider; the chart refuses to render it with another `ingress.className`. `CRON_SECRET` stays the primary protection.
- `version` and `appVersion` in `Chart.yaml` are placeholders: CI sets both to the app version when it publishes the chart.
- The chart sets the env var `APP_VERSION` to the image tag. The app shows it (and `/api/version` returns it); without it, the app falls back to `package.json`. A Pro release reuses the beta image, so this is how it shows `2.9.0` instead of `2.9.0-beta.2`.

Check the chart with the example values for Dev and Pro:
```
helm lint charts/uniform-administration -f charts/uniform-administration/ci/dev-values.yaml
helm lint charts/uniform-administration -f charts/uniform-administration/ci/pro-values.yaml
helm template pro charts/uniform-administration -f charts/uniform-administration/ci/pro-values.yaml
```


## Dev snapshots
Every push to `develop` runs the workflow [Dev snapshot](.github/workflows/dev-snapshot.yml). It can also be started by hand (`workflow_dispatch`). It never runs for pull requests.
1. It publishes the image and the chart as a snapshot version. `package.json` holds the next version as `X.Y.Z-snapshot` (e.g. `2.8.2-snapshot`); the workflow inserts the short commit sha: `2.8.2-a1b2c3d-snapshot`. The source is not changed. The build is done by the shared workflow [publish.yml](.github/workflows/publish.yml), which the release workflows use too. If you re-run the workflow for the same commit, the published snapshot is reused. An existing version is never overwritten.
2. **Only if the repo variable `DEV_AUTO_DEPLOY` is `true`** (currently off): it commits the new version to the Dev app in the ArgoCD repo. The chart's image tag defaults to its `appVersion`, so this one value updates both the chart and the image. ArgoCD then syncs Dev (auto-sync must be on for the Dev app).
3. It deletes snapshot versions older than 30 days from GHCR ([snapshot-cleanup.yml](.github/workflows/snapshot-cleanup.yml), also runs daily). It always keeps the newest 5 snapshots. The same workflow deletes beta versions 30 days after their Pro release (see [Releases](#releases)). It never deletes Pro versions or untagged versions. To see what it would delete, start the workflow by hand with `dry-run` enabled.

One-time setup for the automatic deployment (Settings → Secrets and variables → Actions). Publishing needs none of it:

| Name | Type | Value |
|---|---|---|
| `DEV_AUTO_DEPLOY` | variable | `true` turns the automatic deployment on. Without it, the workflow only publishes. |
| `ARGOCD_REPO` | variable | ArgoCD repo as `owner/name` |
| `ARGOCD_DEV_FILE` | variable | Path of the file in that repo that holds the Dev version, e.g. `apps/dev/uniform-administration.yaml` |
| `ARGOCD_DEV_VERSION_PATH` | variable, optional | [yq](https://mikefarah.gitbook.io/yq) path of the version in that file. Default: `.spec.source.targetRevision`. The path must already exist. |
| `ARGOCD_BRANCH` | variable, optional | Branch of the ArgoCD repo. Default: the repo's default branch. |
| `ARGOCD_TOKEN` | secret | Fine-grained personal access token. Repository access: **only** the ArgoCD repo. Permissions: **Contents: Read and write** (Metadata: read-only is added automatically). |

After the first publish, set the visibility of both GHCR packages (`uniform-administration` and `charts/uniform-administration`) to **public** in the package settings. New packages start as private.


## Releases
Releases are started by hand: **Actions → Release Beta / Release Pro → Run workflow**, on the branch you release from. Both workflows have a `dry-run` option: it runs every step (checks, build, chart, merge simulation, release notes) but tags, pushes, publishes and opens nothing. The job summary shows what would have happened.

### Versions
- `package.json` on a branch holds the **next** version as `X.Y.Z-snapshot`. Only the Pro release changes it; you never edit it for a release.
- Every release has a Git tag: Beta `vX.Y.Z-beta.N`, Pro `vX.Y.Z`. Tags are never deleted or moved. An existing tag or GHCR version makes the run fail before anything is published.
- Image `ghcr.io/tn02103/uniform-administration:<version>` and chart `oci://ghcr.io/tn02103/charts/uniform-administration` `<version>`, both public.

### Beta ([release-beta.yml](.github/workflows/release-beta.yml))
Input `bump` decides the version, based on `package.json` `X.Y.Z-snapshot`:

| `bump` | Version (from `2.8.2-snapshot`) |
|---|---|
| `patch` | `2.8.2-beta.N` |
| `minor` | `2.9.0-beta.N` |
| `major` | `3.0.0-beta.N` |

`N` starts at 1 and counts up with every Beta of that version. The run fails if `vX.Y.Z` is already released.

1. Runs all PR checks ([mergeRequests.yml](.github/workflows/mergeRequests.yml)): lint, DAL unit and integration tests, component tests, build, E2E.
2. Tags `vX.Y.Z-beta.N` on exactly the tested commit.
3. Builds image and chart `X.Y.Z-beta.N` from the tag and publishes them.
4. Opens a PR in the ArgoCD repo that sets the Beta version. Merge it to deploy Beta.

### Pro ([release-pro.yml](.github/workflows/release-pro.yml))
Start it on the branch of the tested beta. Input `beta` (e.g. `2.9.0-beta.2`) is optional; by default the newest beta on the branch that has no Pro release yet is promoted.

1. Tags `vX.Y.Z` on the commit of the beta.
2. Copies the image `X.Y.Z-beta.N` to `X.Y.Z` in the registry (no rebuild, same digest) and publishes the chart `X.Y.Z` from the tag.
3. Creates the GitHub Release `vX.Y.Z` with generated release notes. It is marked "Latest" only if it is the highest version.
4. Opens a PR in the ArgoCD repo that sets the Pro version.
5. Sets the branch to the next patch snapshot `X.Y.(Z+1)-snapshot` (unless it already holds a higher version).
6. A release from `releases/vX.Y.x` is merged into `develop`. Conflicts only in the version of `package.json` / `package-lock.json` are resolved (the higher version wins). On any other conflict, or if the push to `develop` is rejected, a PR `releases/vX.Y.x` → `develop` is opened instead: merge it by hand.
7. Creates `releases/vX.Y.x` at the tag, or moves it forward to the tag, and sets it to `X.Y.(Z+1)-snapshot` too, so a patch can be released from it right away. If that branch has changes that are not in the tag, it is not touched and the job fails: merge the branch into `develop` and fix it by hand.
8. Deletes old release branches: for the newest major the newest 5 `releases/vX.Y.x` stay, for each older major only its newest one. Tags stay.
9. If `develop` changed, starts the Dev snapshot (pushes by the workflow do not start workflows on their own).

Beta versions are deleted from GHCR 30 days after their Pro release. Pro versions are never deleted.

### Which branch?
- **Minor or major release:** Beta on `develop` with `bump: minor` / `major`, test it, then Pro on `develop`.
- **Patch, `develop` has no unreleased features:** Beta on `develop` with `bump: patch`, then Pro on `develop`.
- **Patch, `develop` already has unreleased features:** put the fix on `releases/vX.Y.x` (PR against that branch), then Beta on `releases/vX.Y.x` with `bump: patch`, then Pro on `releases/vX.Y.x`. The Pro release merges the fix into `develop`. Only `patch` is allowed on release branches.
- **Dependency and security updates** are patches: merge them into the branch, run Beta (`patch`), check Beta, run Pro.

### If a run fails
- Before the tag exists (checks, version, configuration): fix the cause and start a new run.
- After the tag exists (e.g. a registry or ArgoCD error): open the run and use **Re-run failed jobs**. A new run would create the next beta, or fail because `vX.Y.Z` already exists.

### One-time setup
Settings → Environments: create the environments `beta` and `pro` (optionally with required reviewers). In each, add:

| Name | Type | Value |
|---|---|---|
| `ARGOCD_RELEASE_TOKEN` | environment secret | Fine-grained personal access token. Repository access: **only** the ArgoCD repo. Permissions: **Contents: Read and write**, **Pull requests: Read and write**. Environment secrets are never available to pull request runs. |

Settings → Secrets and variables → Actions → Variables (in addition to `ARGOCD_REPO`, `ARGOCD_DEV_VERSION_PATH` and `ARGOCD_BRANCH` from [Dev snapshots](#dev-snapshots), which apply here as well):

| Name | Value |
|---|---|
| `ARGOCD_BETA_FILE` | Path of the file in the ArgoCD repo that holds the Beta version, e.g. `apps/beta/uniform-administration.yaml` |
| `ARGOCD_PRO_FILE` | Path of the file in the ArgoCD repo that holds the Pro version |

Settings → Actions → General → Workflow permissions: enable **Allow GitHub Actions to create and approve pull requests** (for the merge PR). If `develop` or `releases/*` are protected, allow `github-actions` to push to them, otherwise the Pro release cannot set the next snapshot version.

The branch `release` is no longer used. Delete it after the first Pro release with these workflows.


## Playwright
To initialize:
- run command `npx playwright install`
- create `staticDataIds.json` in test -> testData and run test `generateTestIdSet` one time
- make sure you have a production build -> run `npm run build`

To run test use command `npx playwright test`

