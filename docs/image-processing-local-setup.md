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
its normal Vite port (usually `5173`). Vite proxies the frontend's same-origin
`/images` and `/jobs` requests to that API, including streamed image responses,
so open the application at the Vite URL (normally `http://localhost:5173`).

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

The frontend calls `/images` and `/jobs` as same-origin paths. During local
development, Vite proxies those paths to the API on port `3000`; the API does
not need CORS enabled for the normal port-5173 browser workflow.

Once both a disposable database and a same-origin browser setup are available,
verify the workflow by uploading a PNG (via file picker or drag-and-drop onto the
canvas), inspecting the session's UUID folder for matching original/current files,
queueing a resize, confirming that the current dimensions and revision change
while the original bytes do not, and checking that the displayed source uses the
revisioned `currentImageUrl`. Submit another job while the first is queued or
processing and confirm the API returns `409 Image session already has an active job`
and the UI displays a processing spinner while preventing duplicate submissions.

Test the **Revert** feature by calling `POST /images/:id/revert` or clicking the
Revert button in the header when `revision > 0`, confirming that the current copy
is restored to the original upload while incrementing the revision. Test direct
file download by clicking the Download button in the header. Test composite overlay
uploads by selecting an overlay image file directly within the Composite adjustment
panel.

