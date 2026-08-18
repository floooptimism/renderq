# Image Session Processing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Deliver a local image-processing workflow: upload an image session, queue any supported Sharp operation, mutate only its current copy, and refresh the Chakra UI from a revisioned backend URL.

**Architecture:** The session is the sole target-image record. A worker resolves jobs.image_session_id, passes a typed session context to Sharp handlers, and persists current-file metadata plus a monotonically increasing revision. A Fastify app factory exposes upload, session-detail, current-file, and job routes; the frontend stores a session ID and polls it while a job is active.

**Tech Stack:** TypeScript, Fastify 5, @fastify/multipart, Drizzle/PostgreSQL, Sharp, React 19, Vite, Chakra UI 3, Node test runner.

**Spec:** docs/superpowers/specs/2026-08-18-image-session-processing-design.md

## Global Constraints

- Preserve original_* fields and the original file after session creation.
- Use jobs.image_session_id as the only target-image identifier; no payload.imageId.
- Write image outputs to a temporary file before replacing a session's current file.
- Never send filesystem paths or raw Error objects to API clients.
- Keep the existing, uncommitted backend/src/images/utils.ts edit unless a task explicitly replaces that behavior.
- Do not apply a destructive migration or delete legacy job rows automatically.
- Use tests first for every behavior change, and run the focused test red before implementation.

---

### Task 1: Establish image errors and format detection

**Files:**
- Create: backend/src/images/errors.ts
- Modify: backend/src/images/utils.ts
- Modify: backend/src/images/utils.test.ts

**Interfaces:**
- Produces ImageError with statusCode: 400 | 413 | 415.
- Produces getDetectedImageType(metadata), returning a supported output format and MIME type.

- [ ] **Step 1: Write failing tests for AVIF and truncated input**

~~~ts
test("classifies Sharp HEIF/AV1 metadata as AVIF", () => {
  assert.deepEqual(
    getDetectedImageType({ format: "heif", compression: "av1" }),
    { format: "avif", mimeType: "image/avif" },
  )
})

test("removes a truncated upload and reports a 413 error", async () => {
  const upload = makeMultipartFile(onePixelPng, { truncated: true })
  await assert.rejects(
    storeImageFile(upload, storageRoot),
    (error: unknown) => error instanceof ImageError && error.statusCode === 413,
  )
  assert.deepEqual(await readdir(storageRoot), [])
})
~~~

- [ ] **Step 2: Run test to verify it fails**

Run: npm test --workspace=backend -- src/images/utils.test.ts

Expected: FAIL because getDetectedImageType and ImageError do not exist.

- [ ] **Step 3: Implement minimal detection and errors**

~~~ts
export class ImageError extends Error {
  constructor(message: string, readonly statusCode: 400 | 413 | 415) {
    super(message)
  }
}

export function getDetectedImageType(metadata: sharp.Metadata) {
  if (metadata.format === "heif" && metadata.compression === "av1") {
    return { format: "avif", mimeType: "image/avif" } as const
  }
  // Map jpeg/png/webp/tiff/gif, otherwise throw ImageError with 415.
}
~~~

Reject file.file.truncated with ImageError(..., 413), retain cleanup, and reject corrupt/unsupported files with 415.

- [ ] **Step 4: Re-run focused test**

Run: npm test --workspace=backend -- src/images/utils.test.ts

Expected: PASS.

- [ ] **Step 5: Commit**

~~~bash
git add backend/src/images/errors.ts backend/src/images/utils.ts backend/src/images/utils.test.ts
git commit -m "fix(images): validate upload formats and limits"
~~~

### Task 2: Make job payloads operation-only and type the execution context

**Files:**
- Modify: backend/src/jobs/schemas.ts
- Modify: backend/src/jobs/types.ts
- Create: backend/src/jobs/schemas.test.ts
- Modify: frontend/src/image-operations.ts
- Modify: frontend/src/image-operations.test.ts

**Interfaces:**
- JobPayload<T> contains only operation settings.
- Composite payload uses overlayImageSessionId: number.
- ImageJobContext<T> contains imageSession, payload, and storageRoot.

- [ ] **Step 1: Write failing payload-contract tests**

~~~ts
test("accepts a resize job without a target image in payload", () => {
  assert.equal(
    CreateJobSchema.safeParse({
      type: "RESIZE_IMAGE",
      imageSessionId: 12,
      payload: { width: 320 },
    }).success,
    true,
  )
})

test("requires an overlay session ID only for a composite job", () => {
  assert.equal(
    CompositeImagePayloadSchema.safeParse({ overlayImageSessionId: 9 }).success,
    true,
  )
})
~~~

- [ ] **Step 2: Run test to verify it fails**

Run: npm test --workspace=backend -- src/jobs/schemas.test.ts

Expected: FAIL because imageId is still required and overlayImageSessionId is unknown.

- [ ] **Step 3: Implement schema and shared-type changes**

~~~ts
const ImagePayloadSchema = z.object({})

export const CompositeImagePayloadSchema = ImagePayloadSchema.extend({
  overlayImageSessionId: z.number().int().positive(),
  top: z.number().int().nonnegative().optional(),
  left: z.number().int().nonnegative().optional(),
  gravity: z.string().min(1).optional(),
  blend: BlendSchema.optional(),
})

export type ImageJobContext<T extends JobType> = {
  imageSession: ImageSession
  payload: JobPayload<T>
  storageRoot: string
}
~~~

Change the frontend composite field to overlayImageSessionId and update its existing operation-contract test.

- [ ] **Step 4: Re-run payload tests**

Run: npm test --workspace=backend -- src/jobs/schemas.test.ts && npm test --workspace=frontend -- src/image-operations.test.ts

Expected: PASS.

- [ ] **Step 5: Commit**

~~~bash
git add backend/src/jobs/schemas.ts backend/src/jobs/types.ts backend/src/jobs/schemas.test.ts frontend/src/image-operations.ts frontend/src/image-operations.test.ts
git commit -m "refactor(jobs): use image sessions as operation targets"
~~~

### Task 3: Implement all Sharp operations with atomic current-file updates

**Files:**
- Create: backend/src/images/processing.ts
- Create: backend/src/images/processing.test.ts
- Modify: backend/src/images/utils.ts
- Modify: backend/src/jobs/handlers/handlerRegistry.ts

**Interfaces:**
- executeImageOperation<T>(type: T, context: ImageJobContext<T>): Promise<ImageSession>.
- replaceCurrentImage(session, pipeline, storageRoot): Promise<ImageSession>.

- [ ] **Step 1: Write failing tests using real fixture images**

~~~ts
test("resize updates only the current copy and increments revision", async () => {
  const result = await executeImageOperation("RESIZE_IMAGE", {
    imageSession: fixtureSession,
    payload: { width: 2, height: 3, fit: "fill" },
    storageRoot,
  })
  assert.equal(result.current_width, 2)
  assert.equal(result.current_height, 3)
  assert.equal(result.revision, fixtureSession.revision + 1)
  assert.deepEqual(await readFile(originalPath), originalBytes)
})

test("convert changes current path and MIME type", async () => {
  const result = await executeImageOperation("CONVERT_IMAGE", {
    imageSession: fixtureSession,
    payload: { format: "webp", quality: 80 },
    storageRoot,
  })
  assert.match(result.current_path, /current\.webp$/)
  assert.equal(result.current_mime_type, "image/webp")
})
~~~

Add one focused test for crop, rotate, compress, blur, sharpen, grayscale, composite, and thumbnail. Composite creates a separate overlay session and asserts the target original is unchanged.

- [ ] **Step 2: Run test to verify it fails**

Run: npm test --workspace=backend -- src/images/processing.test.ts

Expected: FAIL because the executor does not exist.

- [ ] **Step 3: Implement real operation pipelines**

~~~ts
const operations = {
  RESIZE_IMAGE: (image, payload) => image.resize(payload),
  CROP_IMAGE: (image, payload) => image.extract(payload),
  ROTATE_IMAGE: (image, payload) => image.rotate(payload.angle, { background: payload.background }),
  BLUR_IMAGE: (image, payload) => image.blur(payload.sigma),
  SHARPEN_IMAGE: (image, payload) => image.sharpen({ sigma: payload.sigma }),
  GRAYSCALE_IMAGE: (image) => image.grayscale(),
}
~~~

Implement CONVERT_IMAGE and thumbnail with format-specific Sharp encoders for jpeg/png/webp/avif/tiff/gif. Compress keeps the current format and applies its compatible quality encoder. Composite resolves overlayImageSessionId and uses the overlay session current resolved file in image.composite.

Write output.tmp in the target session directory, inspect metadata after toFile, rename to current.<extension>, remove an obsolete previous current extension, then update current_*, revision with a database increment, and updated_at with now(). Change the handler registry from logging to invoking the executor.

- [ ] **Step 4: Re-run processing tests**

Run: npm test --workspace=backend -- src/images/processing.test.ts src/images/utils.test.ts

Expected: PASS.

- [ ] **Step 5: Commit**

~~~bash
git add backend/src/images/processing.ts backend/src/images/processing.test.ts backend/src/images/utils.ts backend/src/jobs/handlers/handlerRegistry.ts
git commit -m "feat(images): execute queued Sharp operations"
~~~

### Task 4: Resolve sessions in workers and expose session services

**Files:**
- Create: backend/src/images/service.ts
- Create: backend/src/images/service.test.ts
- Modify: backend/src/jobs/utils.ts
- Modify: backend/src/jobs/handlers/handlerRegistry.ts

**Interfaces:**
- getImageSession(id): Promise<ImageSession | undefined>.
- getActiveImageJob(imageSessionId): Promise<JobRow | undefined>.
- dispatchJob(type, rawPayload, imageSessionId): Promise<void>.

- [ ] **Step 1: Write failing worker tests**

~~~ts
test("dispatches using the job foreign-key image session", async () => {
  await processJob(job.id, workerId)
  assert.equal(executedContext.imageSession.id, job.image_session_id)
  assert.deepEqual(executedContext.payload, { width: 200 })
})

test("marks a job failed when its image session no longer exists", async () => {
  assert.equal(await processJob(jobWithoutSession.id, workerId), "FAILED")
})
~~~

- [ ] **Step 2: Run test to verify it fails**

Run: npm test --workspace=backend -- src/jobs/utils.test.ts

Expected: FAIL because dispatch receives only a payload.

- [ ] **Step 3: Implement session resolution and context dispatch**

~~~ts
export async function dispatchJob(type, rawPayload, imageSessionId) {
  const payload = JobPayloadSchemaMap[type].parse(rawPayload)
  const imageSession = await getImageSession(imageSessionId)
  if (!imageSession) throw new Error("Image session does not exist")
  await getHandlerForJobType(type)({ imageSession, payload, storageRoot })
}
~~~

Make processJob call dispatchJob(job.type, job.payload, job.image_session_id). Retain current retry/fail ownership logic.

- [ ] **Step 4: Re-run worker and service tests**

Run: npm test --workspace=backend -- src/jobs/utils.test.ts src/images/service.test.ts

Expected: PASS.

- [ ] **Step 5: Commit**

~~~bash
git add backend/src/images/service.ts backend/src/images/service.test.ts backend/src/jobs/utils.ts backend/src/jobs/utils.test.ts backend/src/jobs/handlers/handlerRegistry.ts
git commit -m "feat(worker): execute jobs against image sessions"
~~~

### Task 5: Build a testable Fastify API and map client errors

**Files:**
- Create: backend/src/app.ts
- Create: backend/src/app.test.ts
- Modify: backend/src/index.ts
- Modify: backend/src/images/service.ts
- Modify: backend/src/jobs/utils.ts

**Interfaces:**
- buildApp(options?): FastifyInstance.
- toImageSessionResponse(session): session metadata plus currentImageUrl.

- [ ] **Step 1: Write failing Fastify injection tests**

~~~ts
test("uploads an image and returns a revisioned URL", async () => {
  const response = await app.inject({ method: "POST", url: "/images", payload: multipartPng })
  assert.equal(response.statusCode, 201)
  assert.equal(response.json().data.currentImageUrl, "/images/1/current?revision=0")
})

test("returns 409 for a second active job", async () => {
  const response = await app.inject({ method: "POST", url: "/jobs", payload: activeJobRequest })
  assert.equal(response.statusCode, 409)
})

test("streams current image without exposing a path", async () => {
  const response = await app.inject({ method: "GET", url: "/images/1/current" })
  assert.equal(response.statusCode, 200)
  assert.equal(response.headers["content-type"], "image/png")
})
~~~

Also test 400 invalid multipart body, 413 oversized upload, 415 corrupt/mismatched format, 404 missing session, and 400 invalid operation payload.

- [ ] **Step 2: Run test to verify it fails**

Run: npm test --workspace=backend -- src/app.test.ts

Expected: FAIL because buildApp and the GET routes do not exist.

- [ ] **Step 3: Extract routes and error mapping**

~~~ts
export function buildApp(deps = defaultDependencies) {
  const app = Fastify({ logger: true })
  app.register(multipart)
  app.post("/images", uploadImageRoute(deps))
  app.get("/images/:id", getImageSessionRoute(deps))
  app.get("/images/:id/current", getCurrentImageRoute(deps))
  app.post("/jobs", createJobRoute(deps))
  return app
}
~~~

Inject storage/database services so tests use temporary directories. Map ImageError.statusCode; map multipart RequestFileTooLargeError to 413; PostgreSQL 23503 to 404; active-job index 23505 to 409. Log unexpected errors and return only { message: "Internal server error" }. Make index.ts call buildApp().listen(...). Return 201 from upload and 202 from jobs.

- [ ] **Step 4: Re-run API tests**

Run: npm test --workspace=backend -- src/app.test.ts

Expected: PASS.

- [ ] **Step 5: Commit**

~~~bash
git add backend/src/app.ts backend/src/app.test.ts backend/src/index.ts backend/src/images/service.ts backend/src/jobs/utils.ts
git commit -m "feat(api): expose image sessions and job status"
~~~

### Task 6: Guard the migration against legacy jobs

**Files:**
- Modify: backend/drizzle/20260817103808_thick_centennial/migration.sql
- Create: backend/drizzle/20260817103808_thick_centennial/migration.test.sql

**Interfaces:**
- Empty jobs table migrates to required image_session_id, FK, and indexes.
- A populated legacy table aborts before any schema change with an explicit mapping/archival message.

- [ ] **Step 1: Write the migration preflight test script**

~~~sql
INSERT INTO jobs (max_attempts, type, payload)
VALUES (3, 'RESIZE_IMAGE', '{"width": 1}');

-- Run the migration and expect SQLSTATE P0001 mentioning image_session_id.
-- In an empty schema, execute the migration and query pg_constraint/pg_indexes
-- to assert the foreign key and partial unique index exist.
~~~

- [ ] **Step 2: Run script and verify the existing migration fails unclearly**

Run: psql "$TEST_DATABASE_URL" -f backend/drizzle/20260817103808_thick_centennial/migration.test.sql

Expected: FAIL because the existing migration uses ADD COLUMN ... NOT NULL directly.

- [ ] **Step 3: Add non-destructive preflight SQL**

~~~sql
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "jobs") THEN
    RAISE EXCEPTION
      'Cannot add jobs.image_session_id: legacy jobs have no image-session mapping. Archive/delete them or provide a mapping before migration.';
  END IF;
END $$;

ALTER TABLE "jobs" ADD COLUMN "image_session_id" bigint NOT NULL;
~~~

Keep table creation, index, partial unique index, and cascade FK. Do not invent a default image session or delete rows.

- [ ] **Step 4: Re-run migration tests**

Run: psql "$TEST_DATABASE_URL" -f backend/drizzle/20260817103808_thick_centennial/migration.test.sql

Expected: guarded failure for legacy jobs and successful empty-table migration.

- [ ] **Step 5: Commit**

~~~bash
git add backend/drizzle/20260817103808_thick_centennial/migration.sql backend/drizzle/20260817103808_thick_centennial/migration.test.sql
git commit -m "fix(db): guard image session migration on legacy jobs"
~~~

### Task 7: Connect the Chakra editor to image and job APIs

**Files:**
- Create: frontend/src/api.ts
- Create: frontend/src/api.test.ts
- Modify: frontend/src/App.tsx
- Create: frontend/src/editor-state.ts
- Create: frontend/src/editor-state.test.ts

**Interfaces:**
- uploadImage(file): Promise<ImageSessionResponse>.
- createJob(request): Promise<JobResponse>.
- getImageSession(id): Promise<ImageSessionResponse>.
- currentImageUrl(session): string.

- [ ] **Step 1: Write failing API/client state tests**

~~~ts
test("builds a revisioned current-image URL", () => {
  assert.equal(currentImageUrl({ id: 7, revision: 3 }), "/images/7/current?revision=3")
})

test("submits operation settings with imageSessionId", async () => {
  await submitJob({ type: "RESIZE_IMAGE", imageSessionId: 7, payload: { width: 320 } })
  assert.deepEqual(lastRequest.body, {
    type: "RESIZE_IMAGE",
    imageSessionId: 7,
    payload: { width: 320 },
  })
})
~~~

- [ ] **Step 2: Run tests and verify they fail**

Run: npm test --workspace=frontend -- src/api.test.ts src/editor-state.test.ts

Expected: FAIL because API functions and revision URL helper do not exist.

- [ ] **Step 3: Implement the client and wire App state**

~~~ts
const [imageSession, setImageSession] = useState(null)
const [jobStatus, setJobStatus] = useState(null)

async function onSelectFile(selected: File) {
  setUploadState("uploading")
  const session = await uploadImage(selected)
  setImageSession(session)
  setUploadState("ready")
}
~~~

Build payload from FormData, coercing numeric fields and omitting blank optional values. Upload on selection, render session.currentImageUrl, disable Queue Job while uploading or an active job exists, submit POST /jobs, and poll GET /images/:id every second only while a job is queued/processing. Stop polling without an active job; use revision changes to reload the canvas. Keep the existing responsive Chakra UI shell and provide accessible status/error text through Field.Root and Text.

- [ ] **Step 4: Re-run frontend tests and build**

Run: npm test --workspace=frontend && npm run build --workspace=frontend

Expected: PASS.

- [ ] **Step 5: Commit**

~~~bash
git add frontend/src/api.ts frontend/src/api.test.ts frontend/src/editor-state.ts frontend/src/editor-state.test.ts frontend/src/App.tsx
git commit -m "feat(frontend): connect image editor to processing API"
~~~

### Task 8: Verify the full workflow and document local execution

**Files:**
- Create: docs/image-processing-local-setup.md

- [ ] **Step 1: Document local setup**

Document DATABASE_URL, optional IMAGE_STORAGE_DIR, drizzle:migrate, dev:api, dev:worker, dev:frontend, and the legacy-job migration guard.

- [ ] **Step 2: Run full verification**

~~~bash
npm run typecheck
npm test --workspace=backend
npm test --workspace=frontend
npm run lint
npm run build
npm exec --workspace=backend -- drizzle-kit check
git diff --check
~~~

Expected: every command exits 0; only any pre-existing Fast Refresh warnings may remain as lint warnings.

- [ ] **Step 3: Manually verify against a disposable database**

1. Upload a PNG through the frontend and confirm the original/current UUID files exist.
2. Queue resize and confirm dimensions and revision change while original bytes remain unchanged.
3. Confirm the canvas reloads using the revisioned backend URL.
4. Attempt a second active job and confirm the API/UI reports a conflict.

- [ ] **Step 4: Commit documentation**

~~~bash
git add docs/image-processing-local-setup.md
git commit -m "docs: describe local image processing workflow"
~~~
