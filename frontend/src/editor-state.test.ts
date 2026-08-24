import assert from "node:assert/strict"
import test from "node:test"

import {
  buildOperationPayload,
  createRequestGenerationGuard,
  currentImageUrl,
  imageSelectionDisabled,
  isActiveJobStatus,
  jobStatusFromSession,
  pollImageSessionUntilIdle,
  previewImageUrl,
} from "./editor-state.ts"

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
