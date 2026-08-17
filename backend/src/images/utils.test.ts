import assert from "node:assert/strict"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Readable } from "node:stream"
import test from "node:test"
import type { MultipartFile } from "@fastify/multipart"

import { storeImageFile } from "./utils.js"

const onePixelPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
)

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
