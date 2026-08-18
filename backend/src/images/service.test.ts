import assert from "node:assert/strict"
import test, { type TestContext } from "node:test"
import type { SQL } from "drizzle-orm"
import { PgDialect } from "drizzle-orm/pg-core"

import { db } from "../db/db.js"
import { imageSessionsTable, jobsTable } from "../db/schemas.js"
import type { ImageSession } from "../jobs/types.js"
import { getActiveImageJob, getImageSession } from "./service.js"

type JobRow = typeof jobsTable.$inferSelect

const createdAt = new Date("2026-08-18T00:00:00.000Z")
const dialect = new PgDialect()

const imageSession: ImageSession = {
  id: 42,
  original_filename: "source.png",
  original_path: "session-42/original.png",
  original_width: 640,
  original_height: 480,
  original_format: "png",
  original_mime_type: "image/png",
  original_size_bytes: 4096,
  current_path: "session-42/current.png",
  current_width: 640,
  current_height: 480,
  current_format: "png",
  current_mime_type: "image/png",
  current_size_bytes: 4096,
  revision: 0,
  created_at: createdAt,
  updated_at: createdAt,
}

const activeJob: JobRow = {
  id: 17,
  max_attempts: 3,
  attempted: 1,
  type: "RESIZE_IMAGE",
  payload: { width: 200 },
  status: "PROCESSING",
  locked_by: "worker-4",
  locked_at: createdAt,
  created_at: createdAt,
  completed_at: null,
  image_session_id: imageSession.id,
}

function mockSessionLookup(t: TestContext): void {
  t.mock.method(db, "select", () => ({
    from: (table: unknown) => ({
      where: async (condition: SQL) => {
        const query = dialect.sqlToQuery(condition)
        return table === imageSessionsTable && query.params[0] === imageSession.id
          ? [imageSession]
          : []
      },
    }),
  }) as never)
}

function mockActiveJobLookup(t: TestContext): void {
  t.mock.method(db, "select", () => ({
    from: (table: unknown) => ({
      where: async (condition: SQL) => {
        const query = dialect.sqlToQuery(condition)
        const isActiveLookup =
          query.sql.includes('"jobs"."image_session_id"')
          && query.sql.includes('"jobs"."status"')
          && query.params[0] === imageSession.id
          && query.params.includes("QUEUED")
          && query.params.includes("PROCESSING")

        return table === jobsTable && isActiveLookup ? [activeJob] : []
      },
    }),
  }) as never)
}

test("gets an image session by its database ID", async (t) => {
  mockSessionLookup(t)

  assert.deepEqual(await getImageSession(imageSession.id), imageSession)
})

test("returns undefined when an image session does not exist", async (t) => {
  mockSessionLookup(t)

  assert.equal(await getImageSession(404), undefined)
})

test("gets the queued or processing job for an image session", async (t) => {
  mockActiveJobLookup(t)

  assert.deepEqual(await getActiveImageJob(imageSession.id), activeJob)
})

test("returns undefined when an image session has no active job", async (t) => {
  mockActiveJobLookup(t)

  assert.equal(await getActiveImageJob(404), undefined)
})
