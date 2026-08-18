import assert from "node:assert/strict"
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Readable } from "node:stream"
import test from "node:test"
import type { MultipartFile } from "@fastify/multipart"

import { ImageError } from "./errors.js"
import { getDetectedImageType, storeImageFile } from "./utils.js"

const onePixelPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
)
const unsupportedSvg = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"></svg>',
)

function makeMultipartFile(
  contents: Buffer,
  options: { truncated?: boolean } = {},
): MultipartFile {
  const file = Readable.from([contents]) as MultipartFile["file"]
  Object.defineProperty(file, "truncated", {
    value: options.truncated ?? false,
    writable: true,
  })
  return {
    type: "file",
    fieldname: "file",
    filename: "pixel.png",
    encoding: "7bit",
    mimetype: "image/png",
    fields: {},
    file,
  } as MultipartFile
}

test("stores validated original and current image copies with metadata", async () => {
  const storageRoot = await mkdtemp(join(tmpdir(), "job-queue-image-"))
  const upload = {
    type: "file",
    fieldname: "file",
    filename: "pixel.png",
    encoding: "7bit",
    mimetype: "image/png",
    fields: {},
    file: Readable.from([onePixelPng]),
  } as MultipartFile

  try {
    const stored = await storeImageFile(upload, storageRoot)

    assert.equal(stored.width, 1)
    assert.equal(stored.height, 1)
    assert.equal(stored.format, "png")
    assert.equal(stored.mimeType, "image/png")
    assert.equal(stored.sizeBytes, onePixelPng.length)
    assert.deepEqual(
      await readFile(join(storageRoot, stored.originalPath)),
      onePixelPng,
    )
    assert.deepEqual(
      await readFile(join(storageRoot, stored.currentPath)),
      onePixelPng,
    )
  } finally {
    await rm(storageRoot, { recursive: true, force: true })
  }
})

test("classifies Sharp HEIF/AV1 metadata as AVIF", () => {
  assert.deepEqual(
    getDetectedImageType({ format: "heif", compression: "av1" }),
    { format: "avif", mimeType: "image/avif" },
  )
})

test("removes a truncated upload and reports a 413 error", async () => {
  const storageRoot = await mkdtemp(join(tmpdir(), "job-queue-image-"))
  const upload = makeMultipartFile(onePixelPng, { truncated: true })

  try {
    await assert.rejects(
      storeImageFile(upload, storageRoot),
      (error: unknown) =>
        error instanceof ImageError && error.statusCode === 413,
    )
    assert.deepEqual(await readdir(storageRoot), [])
  } finally {
    await rm(storageRoot, { recursive: true, force: true })
  }
})

test("removes a corrupt upload and reports a 415 error", async () => {
  const storageRoot = await mkdtemp(join(tmpdir(), "job-queue-image-"))
  const upload = makeMultipartFile(Buffer.from("not an image"))

  try {
    await assert.rejects(
      storeImageFile(upload, storageRoot),
      (error: unknown) =>
        error instanceof ImageError && error.statusCode === 415,
    )
    assert.deepEqual(await readdir(storageRoot), [])
  } finally {
    await rm(storageRoot, { recursive: true, force: true })
  }
})

test("removes a valid but unsupported upload and reports a 415 error", async () => {
  const storageRoot = await mkdtemp(join(tmpdir(), "job-queue-image-"))
  const upload = makeMultipartFile(unsupportedSvg)

  try {
    await assert.rejects(
      storeImageFile(upload, storageRoot),
      (error: unknown) =>
        error instanceof ImageError && error.statusCode === 415,
    )
    assert.deepEqual(await readdir(storageRoot), [])
  } finally {
    await rm(storageRoot, { recursive: true, force: true })
  }
})
