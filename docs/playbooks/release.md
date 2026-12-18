# Playbook: Release

How to release Beta and Pro. If something fails, see [troubleshooting.md](troubleshooting.md).

Both releases are started by hand: **Actions → Release Beta / Release Pro → Run workflow**, on the branch you release from. If you are unsure, start with **`dry-run`** first: it runs every step but tags, pushes, publishes and opens nothing; the job summary shows what would happen.

## 1. Choose the branch

| Change | Branch | `bump` |
|---|---|---|
| New features (minor) | `develop` | `minor` |
| Breaking changes (major) | `develop` | `major` |
| Patch, `develop` has **no** unreleased features | `develop` | `patch` |
| Patch, `develop` already has unreleased features | `releases/vX.Y.x` of the released version | `patch` (the only option there) |

Dependency and security updates are patches: merge them into the branch first, then release as above.

For a patch on `releases/vX.Y.x`: open the fix as a PR against that branch and merge it. The Pro release later merges the branch into `develop` for you.

## 2. Release Beta
Run **Release Beta** on the branch with `bump`. Version, based on `package.json` (`2.8.2-snapshot` as an example):

| `bump` | Beta |
|---|---|
| `patch` | `2.8.2-beta.N` |
| `minor` | `2.9.0-beta.N` |
| `major` | `3.0.0-beta.N` |

`N` counts up with every Beta of that version, starting at 1.

The workflow runs all PR checks (about as long as a PR run), tags the tested commit `vX.Y.Z-beta.N`, publishes image and chart, and opens a PR in the ArgoCD repo.

**You:** merge the ArgoCD PR → Beta is deployed. Test it. If you need fixes: merge them into the same branch and run Release Beta again (`beta.N+1`, same `bump`).

## 3. Release Pro
Run **Release Pro** on the **same branch**. Leave `beta` empty to promote the newest beta on the branch that has no Pro release yet, or enter one, e.g. `2.9.0-beta.2`.

The workflow:
- tags `vX.Y.Z` on the beta's commit and publishes the **same image** as `X.Y.Z` (no rebuild) plus the chart;
- creates the GitHub Release with generated notes;
- opens a PR in the ArgoCD repo;
- sets the branch to `X.Y.(Z+1)-snapshot`;
- from `releases/vX.Y.x`: merges the branch into `develop` (or opens a PR if that conflicts);
- creates or updates `releases/vX.Y.x`, deletes old release branches (keeps the newest 5 of the newest major and the newest one of each older major), and starts the Dev snapshot if `develop` changed.

**You:**
1. Merge the ArgoCD PR → Pro is deployed.
2. Check the job summary of the **Branches** job. If it lists a merge PR `releases/vX.Y.x → develop`, resolve and merge it.

## Rules
- Never edit the version in `package.json` for a release. It always holds the **next** version as `X.Y.Z-snapshot`; only Release Pro changes it.
- Tags (`vX.Y.Z-beta.N`, `vX.Y.Z`) and published versions are never moved, deleted or overwritten.
- Beta versions disappear from GHCR 30 days after their Pro release; Pro versions stay.
