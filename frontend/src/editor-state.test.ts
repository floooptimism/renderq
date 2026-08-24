import assert from "node:assert/strict"
import test from "node:test"

import {
  buildOperationPayload,
  createRequestGenerationGuard,
  currentImageUrl,
  downloadFilename,
  formatByteSavings,
  formatComparisonSummary,
  imageSelectionDisabled,
  isImageFile,
  isActiveJobStatus,
  jobStatusFromSession,
  pollImageSessionUntilIdle,
  previewImageUrl,
  resolveDynamicFieldDefaults,
} from "./editor-state.ts"
import type { ImageSessionResponse } from "./api.ts"

test("builds a revisioned current-image URL", () => {
  assert.equal(
    currentImageUrl({ id: 7, revision: 3 }),
    "/images/7/current?revision=3",
  )
})

test("selects the immutable original or revisioned current URL for comparison", () => {
  const session = {
    originalImageUrl: "/images/7/original",
    currentImageUrl: "/images/7/current?revision=4",
  }

  assert.equal(previewImageUrl(session, "original"), session.originalImageUrl)
  assert.equal(previewImageUrl(session, "current"), session.currentImageUrl)
})

test("coerces numeric fields and omits blank optional values", () => {
  const formData = new FormData()
  formData.set("width", "320")
  formData.set("height", "  ")
  formData.set("fit", "contain")

  assert.deepEqual(
    buildOperationPayload(formData, [
      { name: "width", label: "Width", type: "number" },
      { name: "height", label: "Height", type: "number" },
      { name: "fit", label: "Fit", type: "select" },
    ]),
    { width: 320, fit: "contain" },
  )
})

test("recognizes only queued and processing jobs as active", () => {
  assert.equal(isActiveJobStatus("QUEUED"), true)
  assert.equal(isActiveJobStatus("PROCESSING"), true)
  assert.equal(isActiveJobStatus("COMPLETED"), false)
  assert.equal(isActiveJobStatus("FAILED"), false)
  assert.equal(isActiveJobStatus(null), false)
})

test("reports completion only when the submitted image revision advances", () => {
  assert.equal(jobStatusFromSession(3, {
    id: 7,
    revision: 4,
    currentImageUrl: "/images/7/current?revision=4",
    activeJob: null,
  }), "COMPLETED")
  assert.equal(jobStatusFromSession(3, {
    id: 7,
    revision: 3,
    currentImageUrl: "/images/7/current?revision=3",
    activeJob: null,
  }), "FAILED")
})

test("keeps the backend status while a job is active", () => {
  assert.equal(jobStatusFromSession(3, {
    id: 7,
    revision: 3,
    currentImageUrl: "/images/7/current?revision=3",
    activeJob: { status: "PROCESSING" },
  }), "PROCESSING")
})

test("disables image replacement while uploading or submitting", () => {
  assert.equal(imageSelectionDisabled("uploading", false), true)
  assert.equal(imageSelectionDisabled("ready", true), true)
  assert.equal(imageSelectionDisabled("ready", false), false)
})

test("invalidates an old async continuation when the image changes", async () => {
  const guard = createRequestGenerationGuard()
  const oldSessionGeneration = guard.current()
  const statuses: string[] = []
  const continuation = Promise.resolve().then(() => {
    if (guard.isCurrent(oldSessionGeneration)) statuses.push("QUEUED")
  })

  guard.advance()
  await continuation

  assert.deepEqual(statuses, [])
})

test("polls until the active job finishes and returns the revised session", async () => {
  const sessions = [
    {
      id: 7,
      revision: 0,
      currentImageUrl: "/images/7/current?revision=0",
      activeJob: { id: 11, status: "PROCESSING" as const },
    },
    {
      id: 7,
      revision: 1,
      currentImageUrl: "/images/7/current?revision=1",
      activeJob: null,
    },
  ]
  const updates: number[] = []

  const result = await pollImageSessionUntilIdle({
    id: 7,
    intervalMs: 0,
    readSession: async () => sessions.shift()!,
    onUpdate: (session) => updates.push(session.revision),
  })

  assert.deepEqual(updates, [0, 1])
  assert.equal(result.revision, 1)
  assert.equal(result.activeJob, null)
})

test("does not publish a stale session after polling is cancelled", async () => {
  const controller = new AbortController()
  const updates: number[] = []

  const polling = pollImageSessionUntilIdle({
    id: 7,
    intervalMs: 0,
    signal: controller.signal,
    readSession: async () => {
      controller.abort(new Error("image replaced"))
      return {
        id: 7,
        revision: 1,
        currentImageUrl: "/images/7/current?revision=1",
        activeJob: null,
      }
    },
    onUpdate: (session) => updates.push(session.revision),
  })

  await assert.rejects(polling, /image replaced/)
  assert.deepEqual(updates, [])
})

test("formats byte savings percentage correctly", () => {
  assert.equal(formatByteSavings(1000, 250), "↓ 75% smaller")
  assert.equal(formatByteSavings(1000, 1200), "↑ 20% larger")
  assert.equal(formatByteSavings(1000, 1000), "0% change")
})

test("constructs download filename with revision and format", () => {
  assert.equal(downloadFilename("hero.png", 2, "webp"), "hero-r2.webp")
  assert.equal(
    downloadFilename("photo.sample.jpeg", 0, "png"),
    "photo.sample-r0.png",
  )
})

test("populates dynamic dimension defaults from active session", () => {
  const session: ImageSessionResponse = {
    id: 1,
    original_filename: "test.png",
    original_width: 800,
    original_height: 600,
    original_format: "png",
    original_mime_type: "image/png",
    original_size_bytes: 10000,
    current_width: 640,
    current_height: 480,
    current_format: "png",
    current_mime_type: "image/png",
    current_size_bytes: 8000,
    revision: 1,
    created_at: "2026-08-24T00:00:00Z",
    updated_at: "2026-08-24T00:00:00Z",
    originalImageUrl: "/images/1/original",
    currentImageUrl: "/images/1/current?revision=1",
  }
  const fields = [
    { name: "width", label: "Width", type: "number" as const },
    { name: "height", label: "Height", type: "number" as const },
  ]
  const resolved = resolveDynamicFieldDefaults(fields, session)
  assert.equal(resolved.find((f) => f.name === "width")?.defaultValue, 640)
  assert.equal(resolved.find((f) => f.name === "height")?.defaultValue, 480)
})

test("formats comparison summary text with dimensions and size", () => {
  const summary = formatComparisonSummary({
    origWidth: 1000,
    origHeight: 800,
    origBytes: 500000,
    origFormat: "png",
    currWidth: 500,
    currHeight: 400,
    currBytes: 100000,
    currFormat: "webp",
    revision: 1,
  })
  assert.ok(summary.includes("1000 × 800"))
  assert.ok(summary.includes("500 × 400"))
})

test("checks if a file is an image", () => {
  const file = new File(["test"], "sample.png", { type: "image/png" })
  assert.equal(isImageFile(file), true)
  assert.equal(
    isImageFile(new File(["txt"], "test.txt", { type: "text/plain" })),
    false,
  )
})

