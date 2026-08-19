import assert from "node:assert/strict"
import test, { type TestContext } from "node:test"
import type { SQL } from "drizzle-orm"
import { PgDialect } from "drizzle-orm/pg-core"

import { db } from "../db/db.js"
import { imageSessionsTable, jobsTable } from "../db/schemas.js"
import { defaultStorageRoot } from "../images/utils.js"
import type { ImageJobContext, ImageSession } from "./types.js"
import { jobHandlers } from "./handlers/handlerRegistry.js"
import { processJob } from "./utils.js"

type JobRow = typeof jobsTable.$inferSelect

const createdAt = new Date("2026-08-18T00:00:00.000Z")
const dialect = new PgDialect()

function makeImageSession(id: number): ImageSession {
  return {
    id,
    original_filename: "source.png",
    original_path: `session-${id}/original.png`,
    original_width: 640,
    original_height: 480,
    original_format: "png",
    original_mime_type: "image/png",
    original_size_bytes: 4096,
    current_path: `session-${id}/current.png`,
    current_width: 640,
    current_height: 480,
    current_format: "png",
    current_mime_type: "image/png",
    current_size_bytes: 4096,
    revision: 0,
    created_at: createdAt,
    updated_at: createdAt,
  }
}

function makeJob(imageSessionId: number): JobRow {
  return {
    id: 17,
    max_attempts: 1,
    attempted: 1,
    type: "RESIZE_IMAGE",
    payload: { width: 200 },
    status: "PROCESSING",
    locked_by: "worker-4",
    locked_at: createdAt,
    created_at: createdAt,
    completed_at: null,
    image_session_id: imageSessionId,
  }
}

function mockWorkerPersistence(
  t: TestContext,
  job: JobRow,
  imageSession?: ImageSession,
): void {
  t.mock.method(db, "select", () => ({
    from: (table: unknown) => ({
      where: async (condition: SQL) => {
        if (table === jobsTable) return [job]
        if (table === imageSessionsTable && imageSession) {
          const query = dialect.sqlToQuery(condition)
          const queriesExpectedSession =
            query.sql.includes('"image_sessions"."id"')
            && query.params.includes(job.image_session_id)

          return queriesExpectedSession ? [imageSession] : []
        }
        return []
      },
    }),
  }) as never)

  t.mock.method(db, "update", () => ({
    set: (values: { status?: unknown }) => ({
      where: () => ({
        returning: async () => [{
          ...job,
          status: values.status === "COMPLETED"
            ? "COMPLETED"
            : job.attempted >= job.max_attempts ? "FAILED" : "QUEUED",
        }],
      }),
    }),
  }) as never)
}

test("dispatches using the job foreign-key image session", async (t) => {
  const imageSession = makeImageSession(42)
  const job = makeJob(imageSession.id)
  let executedContext: unknown

  mockWorkerPersistence(t, job, imageSession)
  t.mock.method(
    jobHandlers,
    "RESIZE_IMAGE",
    async (context: ImageJobContext<"RESIZE_IMAGE">) => {
      executedContext = context
    },
  )

  assert.equal(await processJob(job.id, "worker-4"), "COMPLETED")

  const context = executedContext as ImageJobContext<"RESIZE_IMAGE">
  assert.equal(context.imageSession.id, job.image_session_id)
  assert.deepEqual(context.payload, { width: 200 })
  assert.equal(context.storageRoot, defaultStorageRoot)
})

test("marks a job failed when its image session no longer exists", async (t) => {
  const job = makeJob(404)

  mockWorkerPersistence(t, job)
  t.mock.method(jobHandlers, "RESIZE_IMAGE", async () => {})
  t.mock.method(console, "error", () => {})

  assert.equal(await processJob(job.id, "worker-4"), "FAILED")
})

test("re-queues a job with attempts remaining when its session is missing", async (t) => {
  const job = { ...makeJob(404), max_attempts: 3 }

  mockWorkerPersistence(t, job)
  t.mock.method(jobHandlers, "RESIZE_IMAGE", async () => {})
  t.mock.method(console, "error", () => {})

  assert.equal(await processJob(job.id, "worker-4"), "QUEUED")
})
