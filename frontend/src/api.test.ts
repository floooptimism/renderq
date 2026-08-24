import assert from "node:assert/strict"
import test from "node:test"

import { createJob, getImageSession, revertImageSession, uploadImage } from "./api.ts"

const sessionResponse = {
  id: 7,
  original_filename: "source.png",
  original_width: 640,
  original_height: 480,
  original_format: "png",
  original_mime_type: "image/png",
  original_size_bytes: 1024,
  current_width: 640,
  current_height: 480,
  current_format: "png",
  current_mime_type: "image/png",
  current_size_bytes: 1024,
  revision: 0,
  created_at: "2026-08-19T00:00:00.000Z",
  updated_at: "2026-08-19T00:00:00.000Z",
  originalImageUrl: "/images/7/original",
  currentImageUrl: "/images/7/current?revision=0",
  activeJob: null,
}

test("uploads the selected file as multipart image data", async (t) => {
  let request: { input?: string | URL | Request; init?: RequestInit } = {}
  t.mock.method(globalThis, "fetch", async (input, init) => {
    request = { input, init }
    return Response.json({ data: sessionResponse }, { status: 201 })
  })
  const file = new File(["image bytes"], "source.png", { type: "image/png" })

  const result = await uploadImage(file)

  assert.equal(request.input, "/images")
  assert.equal(request.init?.method, "POST")
  assert.ok(request.init?.body instanceof FormData)
  assert.equal(request.init.body.get("file"), file)
  assert.equal(result.id, 7)
  assert.equal(result.originalImageUrl, "/images/7/original")
})

test("submits operation settings with imageSessionId", async (t) => {
  let request: { input?: string | URL | Request; init?: RequestInit } = {}
  t.mock.method(globalThis, "fetch", async (input, init) => {
    request = { input, init }
    return Response.json({
      data: {
        type: "RESIZE_IMAGE",
        imageSessionId: 7,
        payload: { width: 320 },
        maxAttempts: 3,
        jobId: 11,
      },
    }, { status: 202 })
  })

  await createJob({
    type: "RESIZE_IMAGE",
    imageSessionId: 7,
    payload: { width: 320 },
  })

  assert.equal(request.input, "/jobs")
  assert.equal(request.init?.method, "POST")
  assert.equal(new Headers(request.init?.headers).get("content-type"), "application/json")
  assert.deepEqual(JSON.parse(String(request.init?.body)), {
    type: "RESIZE_IMAGE",
    imageSessionId: 7,
    payload: { width: 320 },
  })
})

test("gets an image session and exposes backend error messages", async (t) => {
  let call = 0
  let requestInit: RequestInit | undefined
  t.mock.method(globalThis, "fetch", async (_input, init) => {
    call += 1
    requestInit = init
    if (call === 1) return Response.json({ data: sessionResponse })
    return Response.json({ message: "Image session not found" }, { status: 404 })
  })
  const controller = new AbortController()

  assert.deepEqual(await getImageSession(7, controller.signal), sessionResponse)
  assert.equal(requestInit?.signal, controller.signal)
  await assert.rejects(() => getImageSession(404), /Image session not found/)
})

test("reverts an image session and parses the updated session payload", async (t) => {
  let request: { input?: string | URL | Request; init?: RequestInit } = {}
  t.mock.method(globalThis, "fetch", async (input, init) => {
    request = { input, init }
    return Response.json({
      data: {
        ...sessionResponse,
        id: 7,
        revision: 2,
        currentImageUrl: "/images/7/current?revision=2",
      },
    })
  })

  const result = await revertImageSession(7)
  assert.equal(request.input, "/images/7/revert")
  assert.equal(request.init?.method, "POST")
  assert.equal(result.id, 7)
  assert.equal(result.revision, 2)
})

