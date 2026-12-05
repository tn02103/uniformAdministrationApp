# Playbook: Deployment failures

What to do when a workflow or a deployment fails. Normal procedure: [release.md](release.md).

## Golden rules
- **Did the run create a tag?** Check the job summary or `git ls-remote --tags origin`.
  - **No tag:** nothing was published. Fix the cause and start a **new run**.
  - **Tag exists:** open the failed run and use **Re-run failed jobs**. Do not start a new run: a new Beta run would create the next beta, and a new Pro run fails because `vX.Y.Z` exists.
- Never delete or move tags, and never overwrite published versions. The workflows refuse to do either.
- Rollback = deploy an older version via a PR in the ArgoCD repo. Migrations are **not** rolled back, so the older version must work with the newer database schema.

## Release Beta

| Error | Cause | Fix |
|---|---|---|
| `vX.Y.Z is already released` | `package.json` still holds the released version, e.g. because Release Pro could not push the next snapshot version | Set `package.json` and `package-lock.json` to `X.Y.(Z+1)-snapshot` via PR (the only time you edit it by hand), then run again |
| `Only 'patch' releases are allowed on …` | `minor`/`major` on `releases/vX.Y.x` | Release minor/major from `develop` |
| `package.json version … does not belong to releases/vX.Y.x` | The release branch holds another minor's version, e.g. after merging `develop` into it | Undo that merge on the release branch |
| A check (lint, tests, build, E2E) fails | Code | Nothing was tagged. Fix on the branch, start a new run |
| `… already exists on GHCR` | A version exists without a tag; should not happen | Find out where it came from before doing anything. Delete it on GHCR only if it was never deployed |
| Publish or ArgoCD job fails | Registry or configuration error | Fix the cause (see [ArgoCD PR](#argocd-pr)), then **Re-run failed jobs** |

## Release Pro

| Error | Cause | Fix |
|---|---|---|
| `No unreleased beta found on …` | Wrong branch, or every beta on it is released | Run on the branch of the beta, or release a Beta first |
| `vX.Y.Z-beta.N is not on …` / `does not belong to …` | The given beta is from another branch | Run on the beta's branch |
| `Image X.Y.Z-beta.N does not exist on GHCR` | The Beta run failed while publishing | **Re-run failed jobs** of that Beta run, then run Pro again |
| `skopeo: command not found` in Publish | The runner image no longer ships skopeo | Add an install step (`sudo apt-get install -y skopeo`) before *Promote image* in `publish.yml`, then **Re-run failed jobs** |
| Publish, GitHub Release or ArgoCD job fails | Registry, API or configuration error | Fix the cause, then **Re-run failed jobs** |

### Branches job
| Message | Fix |
|---|---|
| `Merge conflict: PR releases/vX.Y.x → develop` | Resolve the conflicts in that PR and merge it. The release itself is done. |
| `Could not push the merge to develop, opening a PR instead` | `develop` is protected or moved during the run. Merge the opened PR. |
| Push of the snapshot version rejected | Branch protection on `develop` / `releases/*`: allow `github-actions` to bypass it. Then set `X.Y.(Z+1)-snapshot` via PR. |
| `releases/vX.Y.x has changes that are not in vX.Y.Z` | The release branch has commits (e.g. a hotfix) that the release from `develop` does not contain. Make sure they are in `develop` (merge the branch), then reset the branch to the tag and set `X.Y.(Z+1)-snapshot` on it by hand. |

## ArgoCD PR
Applies to Dev, Beta and Pro.

| Error | Fix |
|---|---|
| `Missing configuration: …` | Set the listed variable or secret ([Configuration](../../README.md#configuration)), then **Re-run failed jobs** |
| Checkout fails with `401`/`403`/`not found` | `ARGOCD_TOKEN` expired or lacks access. Create a new fine-grained token (ArgoCD repo only; Contents and Pull requests: read and write) and update the secret. |
| `… does not exist in …` / `… not found in …` | `ARGOCD_*_FILE` or `ARGOCD_DEV_VERSION_PATH` is wrong. The version key must already exist in the file. |
| Dev is not updated after a push to `develop` | `DEV_AUTO_DEPLOY` is not `true`; otherwise check the *Deploy to Dev* job |

## In the cluster
| Symptom | Cause | Fix |
|---|---|---|
| Pod stays in `Init` / `Init:CrashLoopBackOff` | The migration initContainer fails: `kubectl logs <pod> -c migrate` | Database unreachable: check `DATABASE_URL` in the Secret. Migration error: fix it with a **new** migration and a new release; never edit an applied migration. The old pod keeps running only with `RollingUpdate`. |
| Pod running but not `Ready` | `/api/health/ready` returns `503`: the database does not answer | Check the database and `DATABASE_URL` |
| `ImagePullBackOff` | Version missing on GHCR, or package not public | Check the version in the ArgoCD repo and the package visibility on GHCR |
| `CreateContainerConfigError` | `existingSecret` missing in the namespace | Create the Secret in the ArgoCD repo |
| Wrong version in `/api/version` | `APP_VERSION` is set to the image tag; an `image.tag` override in the ArgoCD values wins | Remove the override, or set it to the version |
| Dev data gone | Expected: Dev resets and seeds the database on every pod start | — |
