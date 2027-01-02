---
name: local-env
description: "Prepare this folder for work: install dependencies, generate the Prisma client, compare the database with the migrations, optionally reset and seed it. Use after switching branches or when types, packages or tables are missing."
---

# Local environment

```bash
bash .github/skills/local-env/scripts/setup.sh             # safe, keeps all data
bash .github/skills/local-env/scripts/setup.sh --reset-db  # deletes all local data, migrates and seeds
```

- Not needed for every ticket: only if the lockfile, the schema or the migrations differ from the last branch.
- `--reset-db` only after the user agreed in this conversation. Another folder may use the same database.
- If Prisma itself refuses the reset, show its message to the user. Do not bypass it.
