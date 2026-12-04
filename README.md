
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
- run `npx prisma migrate reset` to reset the database. Runs the seed scritp after migrations.


## Playwright
To initialize:
- run command `npx playwright install`
- create `staticDataIds.json` in test -> testData and run test `generateTestIdSet` one time
- make sure you have a production build -> run `npm run build`

To run test use command `npx playwright test`

