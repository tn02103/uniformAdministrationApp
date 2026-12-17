# PR previews

A PR with the label **`preview`** gets its own instance of the app on the cluster at
`https://pr-<number>.dev.uniformadmin.com`. It follows every new commit of the PR and is removed when the PR is
closed or the label is removed. Ticket: #732.

- **Start:** add the label `preview` to the PR. The first instance is reachable after about 10 minutes.
- **Stop:** remove the label. Closing the PR removes the instance as well.
- **Where is the link?** In the PR's preview comment, in the commit status `preview` ("Details") and, once the
  instance runs, as **View deployment** button.

Only PRs from this repo get a preview, never PRs from forks. The instances are reachable on the tailnet only. Each one
has its own throwaway database with seed data, which is reset on every new commit and every pod restart. Log in with
the seeded users and the `USER_PASSWORD` of the preview secret.

## How it works

```
label `preview` / new commit
  │
  ├─ preview.yml (this repo)        builds image pr-<number>-<sha8> from the PR's head commit
  │                                 commit status `preview` = pending, PR comment "building" → "rolling out"
  │
  ├─ ArgoCD ApplicationSet          finds the PR itself (Pull Request generator, polls GitHub)
  │   (ArgoCD repo)                 Application uniformadmin-pr-<number>: chart from the PR's head commit,
  │                                 image pr-<number>-<head_short_sha>, own throwaway Postgres
  │
  ├─ ArgoCD Notifications           commit status `preview` = success / failure on the head commit
  │
  └─ preview-status.yml (this repo) GitHub Deployment (environment `preview`) → "View deployment",
                                    PR comment "live" / "failed"

label removed / PR closed
  ├─ ArgoCD                         deletes the Application with all its resources, including the database
  └─ preview-cleanup.yml            deployments → inactive, PR comment "stopped" / "removed",
                                    on close: deletes the PR's images from GHCR
```

ArgoCD may notice a new commit before its image exists. The previous pod keeps running until the new image is
pulled and the new pod is ready (`strategy: RollingUpdate`), so the preview stays reachable in the meantime.

| Workflow | Trigger | Does |
|---|---|---|
| [preview.yml](../.github/workflows/preview.yml) | PR `labeled`, `synchronize`, `reopened` (label `preview`, not from a fork) | build and publish the image (`publish.yml` with `image-only`), status `pending`, comment |
| [preview-status.yml](../.github/workflows/preview-status.yml) | `status` with context `preview` (from ArgoCD) | Deployment, comment "live" / "failed" |
| [preview-cleanup.yml](../.github/workflows/preview-cleanup.yml) | PR `closed`, `unlabeled` | deactivate deployments, comment, delete images on close |
| [snapshot-cleanup.yml](../.github/workflows/snapshot-cleanup.yml) | daily, after Dev snapshots | fallback: deletes preview images of PRs that are no longer open with the label, and images of older commits after one day |

All of them use only `GITHUB_TOKEN`. No PR run has access to `ARGOCD_TOKEN`.

## Interface to the ArgoCD repo

The ArgoCD side must match these values exactly; this repo relies on them.

| What | Value |
|---|---|
| PR filter | label `preview` |
| Image | `ghcr.io/tn02103/uniform-administration:pr-{{.number}}-{{.head_short_sha}}` (8-character sha) |
| Chart | this repo, `path: charts/uniform-administration`, `targetRevision: {{.head_sha}}` |
| Host | `pr-{{.number}}.dev.uniformadmin.com` (repo variable `PREVIEW_DOMAIN` if it changes) |
| Commit status | on `{{.head_sha}}`, `context: preview`, `state: success` when the Application is synced to that commit and Healthy, `state: failure` when the sync fails or the app is Degraded; once per head commit; `target_url` = the instance |
| Token for the status | a fine-grained PAT, **not** `GITHUB_TOKEN`; otherwise GitHub does not start `preview-status.yml` |

Chart values the previews need (besides the ones in the table): `migration.mode: reset`, `strategy: RollingUpdate`
with `rollingUpdate: { maxSurge: 1, maxUnavailable: 0 }`, `cronJobs.anonymization.enabled: false`,
`existingSecret` (without `DATABASE_URL`), and per PR `env.SITE_URL`, `env.IRON_SESSION_COOKIE_NAME` and
`env.DATABASE_URL` of the preview's own database.

## Setup in this repo (once)

- Create the label: `gh label create preview --description "Deploy a preview instance of this PR" --color 1D76DB`.
- Optional repo variable `PREVIEW_DOMAIN` (default `dev.uniformadmin.com`).
- The environment `preview` is created by the first deployment. Do **not** add protection rules or required
  reviewers to it.
- `preview-status.yml` runs only from the default branch (`develop`), so the deployment and the "live" comment work
  only once it is merged there.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| No preview run after adding the label | PR from a fork, or the workflow is not on the PR's base yet | Forks get no previews. Otherwise push a commit or remove and add the label |
| Comment stays at "rolling out" | ArgoCD has not found the PR yet (polls every few minutes), or it cannot report back | Check the Application `uniformadmin-pr-<number>` in ArgoCD. If it is Healthy, check the notifications and the PAT (expired?) |
| Status `preview` is `failure` | Sync failed or the pod does not start (e.g. migration, seed) | ArgoCD: look at the Application and the pod logs (`migrate` init container) |
| Status `preview` is `error` "The image could not be built" | Docker build failed | Open the run linked in the comment, fix the PR, push |
| Status is `success`, but no "View deployment" button | `preview-status.yml` is not on `develop` yet, or it failed | Actions → *PR preview status* |
