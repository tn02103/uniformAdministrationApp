# Image and Helm chart

One image and one chart serve every stage (Dev, Beta, Pro). Neither contains secrets or stage configuration: everything comes from runtime env vars (see [.env](../README.md#env)). The cluster nodes are amd64.

| Artifact | Location |
|---|---|
| Image | `ghcr.io/tn02103/uniform-administration:<version>` ([Dockerfile](../Dockerfile)) |
| Chart | `oci://ghcr.io/tn02103/charts/uniform-administration`, version `<version>` ([charts/uniform-administration](../charts/uniform-administration)) |

## Image
| Path | Content |
|---|---|
| `/app` | Next.js standalone server, default command, port `3000`, runs as user `node`, logs to stdout/stderr only |
| `/app/migrate` | Prisma CLI, `schema.prisma`, migrations, seed bundled into `prisma/seed.mjs`. Run migration commands here. |

The version shown by `/api/version`:
1. env var `APP_VERSION` at runtime: the chart sets it to the image tag, so a promoted Pro image shows `2.9.0`, not `2.9.0-beta.2`;
2. otherwise the version baked in at build time (`--build-arg APP_VERSION`, set by CI);
3. otherwise `package.json`.

```
# build
docker build --platform linux/amd64 -t uniform-administration .

# run the app (/api/version needs no database and no auth)
docker run -p 3000:3000 -e DATABASE_URL -e SITE_URL -e IRON_SESSION_COOKIE_NAME -e IRON_SESSION_KEY -e REFRESH_TOKEN_KEY uniform-administration

# apply migrations (Beta, Pro)
docker run --rm -w /app/migrate -e DATABASE_URL uniform-administration prisma migrate deploy

# reset and seed the database (Dev only: deletes all data)
docker run --rm -w /app/migrate -e DATABASE_URL -e USER_PASSWORD uniform-administration sh -c "prisma migrate reset --force && prisma db seed"
```

## Chart
Deployment, Service, Ingress (Traefik), ConfigMap and optionally Redis. **No database and no Secrets.** All values: [values.yaml](../charts/uniform-administration/values.yaml).

| Topic | Behaviour |
|---|---|
| Secrets | From an existing Secret, `existingSecret` (`DATABASE_URL`, session keys, `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY`, …). Maintained in the ArgoCD repo. |
| Other env vars | `env` (`STAGE`, `SITE_URL`, …), rendered into the ConfigMap |
| Migrations | initContainer with the same image. `migration.mode: deploy` (Beta, Pro) runs `prisma migrate deploy`; `reset` (Dev) resets and seeds on **every pod start** and needs `replicaCount: 1`. If it fails, the app does not start. |
| Probes | Liveness `/api/version` (no database, so a database outage never restarts the pod). Readiness `/api/health/ready`: `503` while the database does not answer within 2 s, and the pod gets no traffic. |
| Updates | `strategy: Recreate` (default). `RollingUpdate` needs no other change, but migrations must then be compatible with the version still running. `revisionHistoryLimit` (default `3`) sets how many old ReplicaSets are kept. |
| Version | `version` / `appVersion` in `Chart.yaml` are placeholders; CI sets both to the published version. The image tag defaults to `appVersion`, so one value in ArgoCD sets both. |
| Redis | `redis.enabled: true` deploys one Redis pod (official `redis` image, no persistence, `maxMemory` with eviction of expiring keys) with a Service and a NetworkPolicy that only admits the app pods, and sets `REDIS_ENABLED`/`REDIS_HOST`/`REDIS_PORT` on the app. It holds the rate limit counters and the refresh idempotency cache, so limits are shared by all app pods and survive app restarts: enable it with `replicaCount` > 1. `redis.auth.enabled` reads the password from key `REDIS_PASSWORD` of `existingSecret`. If Redis is down, the app falls back to per-pod memory and returns to Redis on its own. External Redis: leave `redis.enabled` off and set the `REDIS_*` env vars. |

Check the chart locally:
```
helm lint charts/uniform-administration -f charts/uniform-administration/ci/dev-values.yaml
helm lint charts/uniform-administration -f charts/uniform-administration/ci/pro-values.yaml
helm template pro charts/uniform-administration -f charts/uniform-administration/ci/pro-values.yaml
```
