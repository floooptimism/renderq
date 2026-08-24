import assert from "node:assert/strict"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test, { type TestContext } from "node:test"

import { db } from "./db/db.js"
import type { ImageSession } from "./jobs/types.js"
import { ImageError } from "./images/errors.js"
import { buildApp, type AppDependencies } from "./app.js"

const onePixelPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
)
const createdAt = new Date("2026-08-18T00:00:00.000Z")

function makeSession(overrides: Partial<ImageSession> = {}): ImageSession {
  return {
    id: 1,
    original_filename: "pixel.png",
    original_path: "session-1/original.png",
    original_width: 1,
    original_height: 1,
    original_format: "png",
    original_mime_type: "image/png",
    original_size_bytes: onePixelPng.length,
    current_path: "session-1/current.png",
    current_width: 1,
    current_height: 1,
    current_format: "png",
    current_mime_type: "image/png",
    current_size_bytes: onePixelPng.length,
    revision: 0,
    created_at: createdAt,
    updated_at: createdAt,
    ...overrides,
  }
}

function multipartFile(
  contents: Buffer,
  mimetype = "image/png",
  filename = "pixel.png",
) {
  const boundary = "job-queue-test-boundary"
  return {
    headers: {
      "content-type": `multipart/form-data; boundary=${boundary}`,
    },
    payload: Buffer.concat([
      Buffer.from(
        `--${boundary}\r\n`
        + `Content-Disposition: form-data; name="file"; filename="${filename}"\r\n`
        + `Content-Type: ${mimetype}\r\n\r\n`,
      ),
      contents,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]),
  }
}

function postgresError(code: string, constraint?: string): Error & {
  code: string
  constraint?: string
} {
  const error = new Error("database details must stay private") as Error & {
    code: string
    constraint?: string
  }
  error.code = code
  if (constraint) error.constraint = constraint
  return error
}

function buildTestApp(overrides: Partial<AppDependencies> = {}) {
  return buildApp({ logger: false, ...overrides })
}

function mockSessionInsert(t: TestContext): void {
  t.mock.method(db, "insert", () => ({
    values: (values: Record<string, unknown>) => ({
      returning: async () => [makeSession(values as Partial<ImageSession>)],
    }),
  }) as never)
}

test("uploads an image and returns a revisioned URL without storage paths", async (t) => {
  const storageRoot = await mkdtemp(join(tmpdir(), "job-queue-api-"))
  const app = buildTestApp({ storageRoot })
  mockSessionInsert(t)
  t.after(async () => {
    await app.close()
    await rm(storageRoot, { recursive: true, force: true })
  })

  const response = await app.inject({
    method: "POST",
    url: "/images",
    ...multipartFile(onePixelPng),
  })

  assert.equal(response.statusCode, 201)
  assert.equal(response.json().data.currentImageUrl, "/images/1/current?revision=0")
  assert.equal(response.json().data.originalImageUrl, "/images/1/original")
  assert.equal("original_path" in response.json().data, false)
  assert.equal("current_path" in response.json().data, false)
})

test("returns 415 with supported formats for an unsupported upload MIME type", async (t) => {
  const app = buildTestApp()
  t.after(() => app.close())

  const response = await app.inject({
    method: "POST",
    url: "/images",
    ...multipartFile(Buffer.from("not an image"), "application/json", "source.json"),
  })

  assert.equal(response.statusCode, 415)
  assert.deepEqual(response.json(), {
    message: "Unsupported file type. Upload JPEG, PNG, WebP, AVIF, TIFF, or GIF.",
  })
})

test("returns 400 for an invalid multipart body", async (t) => {
  const app = buildTestApp()
  t.after(() => app.close())

  const response = await app.inject({
    method: "POST",
    url: "/images",
    payload: { filename: "pixel.png" },
  })

  assert.equal(response.statusCode, 400)
  assert.deepEqual(response.json(), { message: "Image file is required" })
})

test("returns a sanitized 400 for multipart without a boundary", async (t) => {
  const app = buildTestApp()
  t.after(() => app.close())

  const response = await app.inject({
    method: "POST",
    url: "/images",
    headers: { "content-type": "multipart/form-data" },
    payload: "malformed multipart body",
  })

  assert.equal(response.statusCode, 400)
  assert.deepEqual(response.json(), { message: "Invalid multipart body" })
  assert.equal(response.body.includes("Boundary"), false)
})

test("returns 413 when an upload exceeds the file limit", async (t) => {
  const storageRoot = await mkdtemp(join(tmpdir(), "job-queue-api-"))
  const app = buildTestApp({ storageRoot, maxUploadBytes: 32 })
  t.after(async () => {
    await app.close()
    await rm(storageRoot, { recursive: true, force: true })
  })

  const response = await app.inject({
    method: "POST",
    url: "/images",
    ...multipartFile(Buffer.alloc(33)),
  })

  assert.equal(response.statusCode, 413)
  assert.deepEqual(response.json(), {
    message: "Uploaded file exceeds the maximum allowed size",
  })
})

test("returns 415 for corrupt image bytes", async (t) => {
  const storageRoot = await mkdtemp(join(tmpdir(), "job-queue-api-"))
  const app = buildTestApp({ storageRoot })
  t.after(async () => {
    await app.close()
    await rm(storageRoot, { recursive: true, force: true })
  })

  const response = await app.inject({
    method: "POST",
    url: "/images",
    ...multipartFile(Buffer.from("not an image")),
  })

  assert.equal(response.statusCode, 415)
  assert.deepEqual(response.json(), {
    message: "Uploaded file is not a supported image",
  })
})

test("returns 415 when declared and detected image formats do not match", async (t) => {
  const storageRoot = await mkdtemp(join(tmpdir(), "job-queue-api-"))
  const app = buildTestApp({ storageRoot })
  t.after(async () => {
    await app.close()
    await rm(storageRoot, { recursive: true, force: true })
  })

  const response = await app.inject({
    method: "POST",
    url: "/images",
    ...multipartFile(onePixelPng, "image/jpeg"),
  })

  assert.equal(response.statusCode, 415)
  assert.deepEqual(response.json(), {
    message: "Uploaded file content does not match its MIME type",
  })
})

test("returns a session and its active job without storage paths", async (t) => {
  const session = makeSession({ id: 7, revision: 3 })
  const activeJob = {
    id: 11,
    max_attempts: 3,
    attempted: 0,
    type: "RESIZE_IMAGE" as const,
    payload: { width: 320 },
    status: "QUEUED" as const,
    locked_by: null,
    locked_at: null,
    created_at: createdAt,
    completed_at: null,
    image_session_id: session.id,
  }
  const app = buildTestApp({
    getImageSession: async () => session,
    getActiveImageJob: async () => activeJob,
  })
  t.after(() => app.close())

  const response = await app.inject({ method: "GET", url: "/images/7" })

  assert.equal(response.statusCode, 200)
  assert.equal(response.json().data.currentImageUrl, "/images/7/current?revision=3")
  assert.equal(response.json().data.originalImageUrl, "/images/7/original")
  assert.deepEqual(response.json().data.activeJob, {
    ...activeJob,
    created_at: createdAt.toISOString(),
  })
  assert.equal("original_path" in response.json().data, false)
  assert.equal("current_path" in response.json().data, false)
})

test("streams the original image without exposing its path", async (t) => {
  const storageRoot = await mkdtemp(join(tmpdir(), "job-queue-api-"))
  const session = makeSession()
  await mkdir(join(storageRoot, "session-1"))
  await writeFile(join(storageRoot, session.original_path), onePixelPng)
  const app = buildTestApp({
    storageRoot,
    getImageSession: async () => session,
  })
  t.after(async () => {
    await app.close()
    await rm(storageRoot, { recursive: true, force: true })
  })

  const response = await app.inject({
    method: "GET",
    url: "/images/1/original",
  })

  assert.equal(response.statusCode, 200)
  assert.equal(response.headers["content-type"], "image/png")
  assert.deepEqual(response.rawPayload, onePixelPng)
  assert.equal(response.body.includes("original.png"), false)
})

test("returns 404 when an image session is missing", async (t) => {
  const app = buildTestApp({ getImageSession: async () => undefined })
  t.after(() => app.close())

  const response = await app.inject({ method: "GET", url: "/images/404" })

  assert.equal(response.statusCode, 404)
  assert.deepEqual(response.json(), { message: "Image session not found" })
})

test("streams the current image without exposing its path", async (t) => {
  const storageRoot = await mkdtemp(join(tmpdir(), "job-queue-api-"))
  const session = makeSession()
  await mkdir(join(storageRoot, "session-1"))
  await writeFile(join(storageRoot, session.current_path), onePixelPng)
  const app = buildTestApp({
    storageRoot,
    getImageSession: async () => session,
  })
  t.after(async () => {
    await app.close()
    await rm(storageRoot, { recursive: true, force: true })
  })

  const response = await app.inject({
    method: "GET",
    url: "/images/1/current",
  })

  assert.equal(response.statusCode, 200)
  assert.equal(response.headers["content-type"], "image/png")
  assert.deepEqual(response.rawPayload, onePixelPng)
  assert.equal(response.body.includes("current.png"), false)
})

test("does not expose a missing current-file path", async (t) => {
  const storageRoot = await mkdtemp(join(tmpdir(), "job-queue-api-"))
  const session = makeSession()
  const app = buildTestApp({
    storageRoot,
    getImageSession: async () => session,
  })
  t.after(async () => {
    await app.close()
    await rm(storageRoot, { recursive: true, force: true })
  })

  const response = await app.inject({
    method: "GET",
    url: "/images/1/current",
  })

  assert.equal(response.statusCode, 500)
  assert.deepEqual(response.json(), { message: "Internal server error" })
  assert.equal(response.body.includes(session.current_path), false)
  assert.equal(response.body.includes(storageRoot), false)
})

test("creates a valid job with a 202 response", async (t) => {
  const app = buildTestApp({
    enqueueJob: async (input) => ({
      id: 12,
      max_attempts: input.maxAttempts,
      attempted: 0,
      type: input.type,
      payload: input.payload,
      status: "QUEUED",
      locked_by: null,
      locked_at: null,
      created_at: createdAt,
      completed_at: null,
      image_session_id: input.imageSessionId,
    }),
  })
  t.after(() => app.close())

  const response = await app.inject({
    method: "POST",
    url: "/jobs",
    payload: {
      type: "RESIZE_IMAGE",
      imageSessionId: 1,
      payload: { width: 320 },
    },
  })

  assert.equal(response.statusCode, 202)
  assert.equal(response.json().data.jobId, 12)
})

test("returns 400 for an invalid operation payload", async (t) => {
  const app = buildTestApp()
  t.after(() => app.close())

  const response = await app.inject({
    method: "POST",
    url: "/jobs",
    payload: {
      type: "RESIZE_IMAGE",
      imageSessionId: 1,
      payload: {},
    },
  })

  assert.equal(response.statusCode, 400)
  assert.deepEqual(response.json(), { message: "Invalid job data" })
})

test("returns a sanitized 400 for malformed JSON", async (t) => {
  const app = buildTestApp()
  t.after(() => app.close())

  const response = await app.inject({
    method: "POST",
    url: "/jobs",
    headers: { "content-type": "application/json" },
    payload: "{",
  })

  assert.equal(response.statusCode, 400)
  assert.deepEqual(response.json(), { message: "Invalid JSON body" })
  assert.equal(response.body.includes("not valid JSON"), false)
})

test("returns 404 when a job references a missing image session", async (t) => {
  const app = buildTestApp({
    enqueueJob: async () => {
      throw postgresError("23503")
    },
  })
  t.after(() => app.close())

  const response = await app.inject({
    method: "POST",
    url: "/jobs",
    payload: {
      type: "RESIZE_IMAGE",
      imageSessionId: 404,
      payload: { width: 320 },
    },
  })

  assert.equal(response.statusCode, 404)
  assert.deepEqual(response.json(), { message: "Image session not found" })
})

test("returns 409 for a second active job", async (t) => {
  const app = buildTestApp({
    enqueueJob: async () => {
      throw postgresError("23505", "jobs_one_active_per_image_idx")
    },
  })
  t.after(() => app.close())

  const response = await app.inject({
    method: "POST",
    url: "/jobs",
    payload: {
      type: "RESIZE_IMAGE",
      imageSessionId: 1,
      payload: { width: 320 },
    },
  })

  assert.equal(response.statusCode, 409)
  assert.deepEqual(response.json(), {
    message: "Image session already has an active job",
  })
})

test("does not serialize unexpected errors", async (t) => {
  const app = buildTestApp({
    getImageSession: async () => {
      throw new Error("secret filesystem and database details")
    },
  })
  t.after(() => app.close())

  const response = await app.inject({ method: "GET", url: "/images/1" })

  assert.equal(response.statusCode, 500)
  assert.deepEqual(response.json(), { message: "Internal server error" })
  assert.equal(response.body.includes("secret"), false)
})

test("maps ImageError status codes without serializing the error", async (t) => {
  const app = buildTestApp({
    createImageSession: async () => {
      throw new ImageError("Unsupported image", 415)
    },
  })
  t.after(() => app.close())

  const response = await app.inject({
    method: "POST",
    url: "/images",
    ...multipartFile(onePixelPng),
  })

  assert.equal(response.statusCode, 415)
  assert.deepEqual(response.json(), { message: "Unsupported image" })
})

test("reverts an image session back to its original state and increments revision", async (t) => {
  const session = makeSession({
    id: 5,
    revision: 2,
    current_width: 200,
    current_height: 200,
    current_format: "webp",
    current_mime_type: "image/webp",
    current_size_bytes: 500,
  })
  const revertedSession = makeSession({
    id: 5,
    revision: 3,
    current_width: 1,
    current_height: 1,
    current_format: "png",
    current_mime_type: "image/png",
    current_size_bytes: onePixelPng.length,
  })
  const app = buildTestApp({
    getImageSession: async () => session,
    getActiveImageJob: async () => undefined,
    revertImageSession: async () => revertedSession,
  })
  t.after(() => app.close())

  const response = await app.inject({
    method: "POST",
    url: "/images/5/revert",
  })

  assert.equal(response.statusCode, 200)
  assert.equal(response.json().data.revision, 3)
  assert.equal(
    response.json().data.currentImageUrl,
    "/images/5/current?revision=3",
  )
})

test("returns 409 when attempting to revert an image session with an active job", async (t) => {
  const session = makeSession({ id: 5, revision: 2 })
  const activeJob = {
    id: 10,
    max_attempts: 3,
    attempted: 0,
    type: "RESIZE_IMAGE" as const,
    payload: {},
    status: "PROCESSING" as const,
    locked_by: "w1",
    locked_at: createdAt,
    created_at: createdAt,
    completed_at: null,
    image_session_id: 5,
  }
  const app = buildTestApp({
    getImageSession: async () => session,
    getActiveImageJob: async () => activeJob,
  })
  t.after(() => app.close())

  const response = await app.inject({
    method: "POST",
    url: "/images/5/revert",
  })

  assert.equal(response.statusCode, 409)
  assert.deepEqual(response.json(), {
    message: "Image session already has an active job",
  })
})

