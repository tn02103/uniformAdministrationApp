---
applyTo: "src/auth/**, src/dal/auth/**"
---

# Auth — Structure & Rules

Authentication works differently from the rest of the DAL (own data layer, workflows, cookies, rate limits, API routes), so it lives outside `src/dal/`.

## Structure
```
src/auth/
├── data/        # one file per object: every read and write of its table and its cookie
│   └── index.ts #   namespaces: import * as Devices from "./device"; export { Devices, ... }
├── workflows/   # login, refresh, password, mfa, logout, validateSession, ...
├── shared/      # technical tools without auth objects: config, crypto, errors, ironSession, limits, rateLimiter, redis, request, ...
├── client/      # browser side: AuthProvider, refreshTokens, clientConfig
│   └── index.ts #   browser entry point "@/auth/client"
└── index.ts     # server entry point "@/auth" (server-only, not "use server")
src/dal/auth/index.ts   # "use server": the auth server actions the browser calls, re-exported from "@/auth" - nothing else
```

## Prisma
- `src/auth/data/` is the only place in `src/auth/` that imports the Prisma client (`prisma` from `@/lib/db`)
- Workflows open transactions with `Db.transaction(...)` / `Db.serializableTransaction(...)` and pass `tx` down to the data functions
- Type imports from `@/lib/db` (`DbUser`, `DbTransactionClient`, ...) are allowed everywhere in `src/auth/`; write them as `import type`

## Data layer
- Workflows and other server code import the data layer only through its index, as namespaces:
  ```ts
  import { Devices, Sessions, Users } from "../../data";   // inside src/auth
  import { Sessions, AuditLogs } from "@/auth";             // outside src/auth (e.g. src/dal/user), if exported there

  await Devices.updateOnLogin(tx, account, deviceData);
  await Sessions.end(tx, { userId, deviceId }, "NEW_LOGIN");
  ```
- Namespaces are PascalCase plural (`Devices`, `RefreshTokens`); lowercase names are data (`device`, `session`)
- Function names do not repeat the object: `Devices.create`, `RefreshTokens.findByValue`, not `createDevice`. `delete` is a reserved word: use `remove`
- Types are imported by name from the module file: `import type { LoginDevice } from "../../data/device"`
- A new data module gets a line in `data/index.ts` (`import * as X from "./x"` and `X` in the export list)
- Data modules import siblings directly (`import * as RefreshTokens from "./refreshToken"`), never through the index (import cycles)
- `data/` has no `"use server"` and is never re-exported from a `"use server"` file: its functions are internal and have no `__unsecured` prefix. The calling workflow validates the user
- A data function changes its object and returns the result. Emails, rate limits and login errors belong to the workflow; audit entries are written by the workflow with `AuditLogs.logSecurityEntry`
- Data functions do not call each other. Only exception: `Sessions.end` also revokes the refresh tokens, because an ended session must never keep an active one. Always end sessions with it

## Entry points
Code outside `src/auth/` imports only from the entry points (ESLint `no-restricted-imports` in `eslint.config.js`):

| Entry point | For | Content |
|---|---|---|
| `@/auth` (`src/auth/index.ts`) | server code: pages, layouts, API routes, `src/dal/`, `src/actions/` | workflows, `getIronSession`, the data namespaces other server code needs, request helpers, types. Starts with `import "server-only"` |
| `@/auth/client` (`src/auth/client/index.ts`) | browser code | `AuthProvider`, `useAuth`, `refreshTokens` |
| `@/dal/auth` (`src/dal/auth/index.ts`) | client components | the server actions the browser calls. Every export is a public endpoint: add only what a client component really calls |

- Something new needed outside: export it from the matching entry point, never import the module file
- Client components may `import type` from `@/auth` (removed at build time); a runtime import fails the build (`server-only`)
- Code inside `src/auth/` never imports its own entry points (import cycles): it imports the module files directly
- Exceptions: `src/proxy.ts` imports `@/auth/shared/ironSession` directly (runs on every request, must not load the whole module); `tests/` (Playwright runs in plain Node and cannot load the server entry point, e.g. `@/auth/client/clientConfig`)
- Test mocks outside `src/auth/` mock the entry point (`vi.mock("@/auth", ...)`); the vitest setup files mock `@/auth/shared/ironSession`

## Imports and dependencies
- Inside `src/auth/`: `workflows` → `data` → `shared`
- Server code in `src/auth/` never imports from `src/dal/` (types excepted)
- `client/` never imports `data/`, `workflows/` or `shared/` at runtime (types excepted); it calls the public actions from `@/dal/auth`

## Other rules
- A helper that only one workflow needs stays in the file of that workflow, above the exported function
- All rate limits are defined in `shared/limits.ts`, one PascalCase object per limit. Workflows import them as a namespace and call `Limits.<Name>.<function>`:
  ```ts
  import * as Limits from "../../shared/limits";

  if (await Limits.LoginIp.isReached(ipAddress)) { ... }
  await Limits.LoginIp.consume(ipAddress, "failedAttempt", agent);   // IP limits take the reason; the penalty is defined with the limit
  const limit = await Limits.ChallengeCreation.consume(user.id);
  ```
