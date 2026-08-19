# Local image-processing workflow

This project runs a Fastify API, a separate job worker, and a Vite frontend.
Use a disposable PostgreSQL database while developing: the image-session
migration intentionally refuses to run if the existing `jobs` table contains
rows.

## Prerequisites and environment

Install the workspace dependencies from the repository root:

```bash
npm install
```

Set `DATABASE_URL` for the backend. The checked-in `backend/.env.example`
leaves it blank; a local Postgres instance using the supplied compose defaults
would use:

```dotenv
DATABASE_URL=postgres://jobqueue:jobqueue@localhost:5432/jobqueue
```

`PORT` defaults to `3000` when it is not set. Optionally set
`IMAGE_STORAGE_DIR` to an absolute or repository-relative directory. If it is
omitted, both the API and worker resolve it to `storage/images` from the
process working directory; with the workspace commands below that is
`backend/storage/images`. The directory holds one UUID-named folder per
uploaded image, containing `original.<ext>` and `current.<ext>`.

The backend compose file can provide a local Postgres instance:

```bash
docker compose -f backend/docker-compose.yml up -d postgres
```

## Migrate and run

From the repository root, apply migrations only after checking that the target
database is disposable or has no legacy job rows:

```bash
npm run drizzle:migrate --workspace=backend
```

Then start these commands in separate terminals:

```bash
npm run dev:api --workspace=backend
npm run dev:worker --workspace=backend
npm run dev:frontend --workspace=frontend
```

The API listens on port `3000` by default and the Vite development server uses
its normal Vite port (usually `5173`).

## Legacy-job migration guard

The image-session migration takes an `ACCESS EXCLUSIVE` lock on `jobs` and
then aborts before schema changes when any legacy row exists. Its error tells
you to archive/delete those jobs or supply a one-time image-session mapping.
It never invents a mapping or deletes jobs automatically. Do not point this
migration at a populated database until that decision has been made and backed
up.

The guard's SQL checks can be exercised only with a disposable database and
`psql` installed:

```bash
export TEST_DATABASE_URL="$DATABASE_URL"

psql "$TEST_DATABASE_URL" \
  -f backend/drizzle/20260817103808_thick_centennial/migration.test.sql

psql "$TEST_DATABASE_URL" \
  -v test_case=empty \
  -f backend/drizzle/20260817103808_thick_centennial/migration.test.sql
```

## Browser verification note

The frontend calls `/images` and `/jobs` as same-origin paths, while the
current Vite configuration does not define a development proxy and the API
does not enable CORS. Therefore, running `dev:api` on port 3000 and
`dev:frontend` on port 5173 alone does not provide a browser end-to-end path.
For manual browser testing, first supply a same-origin development proxy or
serve the frontend through the API; otherwise upload and queue calls made by
the Vite page will target the Vite server rather than the API.

Once both a disposable database and a same-origin browser setup are available,
verify the workflow by uploading a PNG, inspecting the session's UUID folder
for matching original/current files, queueing a resize, confirming that the
current dimensions and revision change while the original bytes do not, and
checking that the displayed source uses the revisioned `currentImageUrl`.
Submit another job while the first is queued or processing and confirm the API
returns `409 Image session already has an active job` and the UI prevents the
duplicate submission.
