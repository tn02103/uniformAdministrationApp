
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
REDIS_ENABLED=true to store rate limits and the refresh idempotency cache in Redis (shared by all instances). Without it, or while Redis is down, the app uses per-instance memory
REDIS_HOST, REDIS_PORT (default 6379), REDIS_PASSWORD=Redis connection, used if REDIS_ENABLED=true
USER_PASSWORD=password used in db Seed
TEST_USER_PASSWORD=password used by tests
TEST_WORKERS=amount of playwrigt workers
DEV_ORIGINS=optional JSON array of extra origins allowed to access the dev server, e.g. ["192.168.0.10"]
```
Do not add `NEXT_PUBLIC_*` variables: they are inlined at build time. The only exception is `NEXT_PUBLIC_STAGE=TEST`, which `npm run build:test` sets for the E2E test build.

## E2E tests with emails
Emails go to [Mailpit](https://mailpit.axllent.org/), a local SMTP sink. Start it once:
```bash
docker run -d --name mailpit -p 1025:1025 -p 8025:8025 axllent/mailpit
```
With `EMAIL_HOST=localhost` and `EMAIL_PORT=1025` in `.env`, every email the app sends lands in Mailpit (web UI: http://localhost:8025). E2E tests read them with `MailpitClient` (`tests/_playwrightConfig/helpers/mailpitClient.ts`; URL from `MAILPIT_URL`, default `http://localhost:8025`). All tests share one inbox and run in parallel, so a test gives its user a unique address with `assignUniqueEmail()` and waits for the email with `waitForMessage({ to })`. Never clear the inbox from a test. In CI, Mailpit runs as a service container of the E2E job.

## Database/ Prisma
### To initialize:
- add DATABASE_URL to .env
- run `npx prisma db push` to create tables
- run `npx prisma db seed` to fill tables with DEV-Data


### Migrations
- run `npx prisma migrate deploy` for migrations in production server
- run `npx prisma migrate dev` to generate new migration on dev Server
- run `npx prisma migrate reset` to reset the database. Since Prisma 7 it no longer runs the seed: run `npx prisma db seed` afterwards (or use `npm run db:reset`).


## Deployment
One image and one Helm chart for all stages; all configuration comes from runtime env vars. Details: [docs/image-and-chart.md](docs/image-and-chart.md).

| Stage | Started by | Version | Deployed by |
|---|---|---|---|
| Dev | every push to `develop` | `X.Y.Z-<sha>-snapshot` | commit to the ArgoCD repo (only if `DEV_AUTO_DEPLOY` is `true`) |
| Beta | hand: **Release Beta** | `X.Y.Z-beta.N` | PR in the ArgoCD repo, merge it |
| Pro | hand: **Release Pro** | `X.Y.Z`, same image as the beta | PR in the ArgoCD repo, merge it |
| PR preview | label `preview` on a PR | image `pr-<number>-<sha8>` | ArgoCD finds the PR itself: `https://pr-<number>.dev.uniformadmin.com` |

`package.json` holds the **next** version as `X.Y.Z-snapshot`. Releases are Git tags (`vX.Y.Z-beta.N`, `vX.Y.Z`); tags and published versions are never overwritten.

- **How to release:** [docs/playbooks/release.md](docs/playbooks/release.md)
- **Something failed:** [docs/playbooks/troubleshooting.md](docs/playbooks/troubleshooting.md)

### PR previews
Add the label **`preview`** to a PR (not from a fork) to get its own instance at `https://pr-<number>.dev.uniformadmin.com`
with seed data. It follows every new commit. Remove the label or close the PR to delete it. The link appears in the
PR's preview comment and as **View deployment**. Details: [docs/preview.md](docs/preview.md).

### Workflows
| Workflow | Trigger | Does |
|---|---|---|
| [Validate PR](.github/workflows/mergeRequests.yml) | PR, called by Release Beta | lint, tests, build, E2E |
| [Dev snapshot](.github/workflows/dev-snapshot.yml) | push to `develop`, hand | publish snapshot, deploy Dev, clean up GHCR |
| [Release Beta](.github/workflows/release-beta.yml) | hand (`bump`, `dry-run`) | checks, tag, publish, ArgoCD PR |
| [Release Pro](.github/workflows/release-pro.yml) | hand (`beta`, `dry-run`) | tag, promote image, GitHub Release, ArgoCD PR, branch upkeep |
| [Clean up GHCR](.github/workflows/snapshot-cleanup.yml) | after Dev snapshot, daily, hand (`dry-run`) | deletes snapshots after 30 days (keeps the newest 5), betas 30 days after their Pro release, and left-over PR preview images |
| [PR preview](.github/workflows/preview.yml), [status](.github/workflows/preview-status.yml), [cleanup](.github/workflows/preview-cleanup.yml) | PR with label `preview`; status from ArgoCD; PR closed/unlabeled | build preview image, link in the PR, clean up ([docs/preview.md](docs/preview.md)) |
| [publish.yml](.github/workflows/publish.yml), [argocd-pr.yml](.github/workflows/argocd-pr.yml) | called only | build/publish image and chart; open ArgoCD PR |

### Configuration
Settings → Secrets and variables → Actions (repository level).

| Name | Kind | Needed for | Value |
|---|---|---|---|
| `ARGOCD_TOKEN` | secret | Dev, Beta, Pro | Fine-grained token, repository access **only** the ArgoCD repo; permissions **Contents** and **Pull requests**: read and write |
| `ARGOCD_REPO` | variable | Dev, Beta, Pro | ArgoCD repo as `owner/name` |
| `ARGOCD_BRANCH` | variable, optional | Dev, Beta, Pro | Branch of the ArgoCD repo. Default: its default branch |
| `ARGOCD_DEV_VERSION_PATH` | variable, optional | Dev, Beta, Pro | [yq](https://mikefarah.gitbook.io/yq) path of the version in the files below. Default: `.spec.source.targetRevision`. Must already exist. |
| `ARGOCD_DEV_FILE` | variable | Dev | File in the ArgoCD repo with the Dev version, e.g. `apps/dev/uniform-administration.yaml` |
| `ARGOCD_BETA_FILE` | variable | Beta | Same for Beta |
| `ARGOCD_PRO_FILE` | variable | Pro | Same for Pro |
| `DEV_AUTO_DEPLOY` | variable | Dev | `true` = deploy Dev automatically; otherwise Dev snapshots are only published |
| `PREVIEW_DOMAIN` | variable, optional | PR previews | Previews run at `pr-<number>.<PREVIEW_DOMAIN>`. Default: `dev.uniformadmin.com`. Must match the ArgoCD ApplicationSet |

Publishing to GHCR needs none of these. One-time settings:
- **Packages:** after the first publish, set `uniform-administration` and `charts/uniform-administration` on GHCR to **public**.
- **Actions → General → Workflow permissions:** enable *Allow GitHub Actions to create and approve pull requests*.
- **Branch protection:** if `develop` or `releases/*` are protected, let `github-actions` push to them (next snapshot version, merge of release branches).
- **Environments** `beta` and `pro` are created by the first run. Add required reviewers there if releases need an approval.
- After the first Pro release: delete the old branch `release`.
- **PR previews:** create the label `preview` (see [docs/preview.md](docs/preview.md)). The environment `preview` is created by the first preview; add no protection rules to it.


## Playwright
To initialize:
- run command `npx playwright install`
- create `staticDataIds.json` in test -> testData and run test `generateTestIdSet` one time
- make sure you have a production build -> run `npm run build`

To run test use command `npx playwright test`

