import assert from "node:assert/strict"
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test, { type TestContext } from "node:test"
import sharp from "sharp"

import { db } from "../db/db.js"
import type { ImageSession } from "../jobs/types.js"
import { executeImageOperation } from "./processing.js"

type Fixture = {
  originalBytes: Buffer
  originalPath: string
  currentPath: string
  session: ImageSession
  storageRoot: string
}

const createdAt = new Date("2026-01-01T00:00:00.000Z")

function sourcePixels(width = 8, height = 6): Buffer {
  const pixels = Buffer.alloc(width * height * 3)

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 3
      const light = x < width / 2 ? 24 : 224
      pixels[offset] = light
      pixels[offset + 1] = (y * 37 + x * 11) % 256
      pixels[offset + 2] = 255 - light
    }
  }

  return pixels
}

async function encodeFixture(
  format: "png" | "jpeg" = "png",
  width = 8,
  height = 6,
): Promise<Buffer> {
  const image = sharp(sourcePixels(width, height), {
    raw: { width, height, channels: 3 },
  })

  return format === "jpeg"
    ? image.jpeg({ quality: 95 }).toBuffer()
    : image.png().toBuffer()
}

async function createFixture(
  id: number,
  format: "png" | "jpeg" = "png",
  width = 8,
  height = 6,
): Promise<Fixture> {
  const storageRoot = await mkdtemp(join(tmpdir(), "job-queue-processing-"))
  const storageKey = `session-${id}`
  const extension = format === "jpeg" ? "jpg" : format
  const directory = join(storageRoot, storageKey)
  const originalPath = join(directory, `original.${extension}`)
  const currentPath = join(directory, `current.${extension}`)
  const originalBytes = await encodeFixture(format, width, height)

  await mkdir(directory)
  await writeFile(originalPath, originalBytes)
  await writeFile(currentPath, originalBytes)

  return {
    originalBytes,
    originalPath,
    currentPath,
    storageRoot,
    session: {
      id,
      original_filename: `fixture.${extension}`,
      original_path: `${storageKey}/original.${extension}`,
      original_width: width,
      original_height: height,
      original_format: format,
      original_mime_type: `image/${format}`,
      original_size_bytes: originalBytes.length,
      current_path: `${storageKey}/current.${extension}`,
      current_width: width,
      current_height: height,
      current_format: format,
      current_mime_type: `image/${format}`,
      current_size_bytes: originalBytes.length,
      revision: 4,
      created_at: createdAt,
      updated_at: createdAt,
    },
  }
}

function mockPersistence(
  t: TestContext,
  target: ImageSession,
  overlay?: ImageSession,
): void {
  t.mock.method(db, "update", () => ({
    set: (values: Record<string, unknown>) => ({
      where: () => ({
        returning: async () => [{
          ...target,
          ...values,
          current_path: values.current_path ?? target.current_path,
          current_width: values.current_width ?? target.current_width,
          current_height: values.current_height ?? target.current_height,
          current_format: values.current_format ?? target.current_format,
          current_mime_type:
            values.current_mime_type ?? target.current_mime_type,
          current_size_bytes:
            values.current_size_bytes ?? target.current_size_bytes,
          revision:
            "revision" in values ? target.revision + 1 : target.revision,
          updated_at:
            "updated_at" in values
              ? new Date("2026-01-02T00:00:00.000Z")
              : target.updated_at,
        }],
      }),
    }),
  }) as never)

  if (overlay) {
    t.mock.method(db, "select", () => ({
      from: () => ({
        where: async () => [overlay],
      }),
    }) as never)
  }
}

function mockPersistenceFailure(
  t: TestContext,
  mode: "throw" | "no-row",
): void {
  t.mock.method(db, "update", () => ({
    set: () => ({
      where: () => ({
        returning: async () => {
          if (mode === "throw") {
            throw new Error("database unavailable")
          }

          return []
        },
      }),
    }),
  }) as never)
}

async function rawPixels(path: string): Promise<Buffer> {
  return sharp(path).removeAlpha().raw().toBuffer()
}

test("resize replaces only the current copy and increments revision", async (t) => {
  const fixture = await createFixture(101)
  mockPersistence(t, fixture.session)

  try {
    const result = await executeImageOperation("RESIZE_IMAGE", {
      imageSession: fixture.session,
      payload: { width: 2, height: 3, fit: "fill" },
      storageRoot: fixture.storageRoot,
    })

    assert.equal(result.current_width, 2)
    assert.equal(result.current_height, 3)
    assert.equal(result.revision, fixture.session.revision + 1)
    assert.ok(result.updated_at > fixture.session.updated_at)
    assert.deepEqual(
      {
        filename: result.original_filename,
        path: result.original_path,
        width: result.original_width,
        height: result.original_height,
        format: result.original_format,
        mimeType: result.original_mime_type,
        sizeBytes: result.original_size_bytes,
      },
      {
        filename: fixture.session.original_filename,
        path: fixture.session.original_path,
        width: fixture.session.original_width,
        height: fixture.session.original_height,
        format: fixture.session.original_format,
        mimeType: fixture.session.original_mime_type,
        sizeBytes: fixture.session.original_size_bytes,
      },
    )
    assert.deepEqual(await readFile(fixture.originalPath), fixture.originalBytes)
    assert.deepEqual((await sharp(fixture.currentPath).metadata()).width, 2)
    await assert.rejects(access(join(fixture.storageRoot, "session-101/output.tmp")))
  } finally {
    await rm(fixture.storageRoot, { recursive: true, force: true })
  }
})

test("crop extracts the requested rectangle", async (t) => {
  const fixture = await createFixture(102)
  mockPersistence(t, fixture.session)

  try {
    const result = await executeImageOperation("CROP_IMAGE", {
      imageSession: fixture.session,
      payload: { left: 2, top: 1, width: 3, height: 4 },
      storageRoot: fixture.storageRoot,
    })

    assert.equal(result.current_width, 3)
    assert.equal(result.current_height, 4)
  } finally {
    await rm(fixture.storageRoot, { recursive: true, force: true })
  }
})

test("rotate turns the current image using the requested angle", async (t) => {
  const fixture = await createFixture(103)
  mockPersistence(t, fixture.session)

  try {
    const result = await executeImageOperation("ROTATE_IMAGE", {
      imageSession: fixture.session,
      payload: { angle: 90, background: "#112233" },
      storageRoot: fixture.storageRoot,
    })

    assert.equal(result.current_width, 6)
    assert.equal(result.current_height, 8)
  } finally {
    await rm(fixture.storageRoot, { recursive: true, force: true })
  }
})

test("convert changes the current path and MIME type for every output encoder", async (t) => {
  const fixtures = await Promise.all(
    [104, 114, 124, 134, 144, 154].map((id) => createFixture(id)),
  )
  const cases = [
    { format: "jpeg", extension: "jpg", mimeType: "image/jpeg" },
    { format: "png", extension: "png", mimeType: "image/png" },
    { format: "webp", extension: "webp", mimeType: "image/webp" },
    { format: "avif", extension: "avif", mimeType: "image/avif" },
    { format: "tiff", extension: "tiff", mimeType: "image/tiff" },
    { format: "gif", extension: "gif", mimeType: "image/gif" },
  ] as const
  const firstFixture = fixtures[0]

  assert.ok(firstFixture)
  mockPersistence(t, firstFixture.session)

  try {
    for (const [index, expected] of cases.entries()) {
      const fixture = fixtures[index]
      assert.ok(fixture)

      const result = await executeImageOperation("CONVERT_IMAGE", {
        imageSession: fixture.session,
        payload: { format: expected.format, quality: 80 },
        storageRoot: fixture.storageRoot,
      })

      assert.match(result.current_path, new RegExp(`current\\.${expected.extension}$`))
      assert.equal(result.current_format, expected.format)
      assert.equal(result.current_mime_type, expected.mimeType)
      assert.deepEqual(
        await readFile(fixture.originalPath),
        fixture.originalBytes,
      )

      if (expected.extension !== "png") {
        await assert.rejects(access(fixture.currentPath))
      }
    }
  } finally {
    await Promise.all(
      fixtures.map(({ storageRoot }) =>
        rm(storageRoot, { recursive: true, force: true }),
      ),
    )
  }
})

test("format-changing conversion restores the prior current file when persistence fails", async (t) => {
  const fixture = await createFixture(204)
  const replacementPath = join(fixture.storageRoot, "session-204/current.webp")
  mockPersistenceFailure(t, "throw")

  try {
    await assert.rejects(
      executeImageOperation("CONVERT_IMAGE", {
        imageSession: fixture.session,
        payload: { format: "webp", quality: 80 },
        storageRoot: fixture.storageRoot,
      }),
      /Image operation failed/,
    )

    assert.deepEqual(await readFile(fixture.currentPath), fixture.originalBytes)
    assert.deepEqual(await readFile(fixture.originalPath), fixture.originalBytes)
    await assert.rejects(access(replacementPath))

    const metadata = await sharp(
      join(fixture.storageRoot, fixture.session.current_path),
    ).metadata()
    assert.equal(metadata.format, fixture.session.current_format)
    assert.equal(metadata.width, fixture.session.current_width)
    assert.equal(metadata.height, fixture.session.current_height)
    assert.equal(
      (await readFile(fixture.currentPath)).length,
      fixture.session.current_size_bytes,
    )
    await assert.rejects(
      access(join(fixture.storageRoot, "session-204/output.tmp")),
    )
  } finally {
    await rm(fixture.storageRoot, { recursive: true, force: true })
  }
})

test("same-path replacement restores prior bytes when persistence returns no row", async (t) => {
  const fixture = await createFixture(205)
  mockPersistenceFailure(t, "no-row")

  try {
    await assert.rejects(
      executeImageOperation("RESIZE_IMAGE", {
        imageSession: fixture.session,
        payload: { width: 2, height: 3, fit: "fill" },
        storageRoot: fixture.storageRoot,
      }),
      /Image operation failed/,
    )

    assert.deepEqual(await readFile(fixture.currentPath), fixture.originalBytes)
    const metadata = await sharp(fixture.currentPath).metadata()
    assert.equal(metadata.format, fixture.session.current_format)
    assert.equal(metadata.width, fixture.session.current_width)
    assert.equal(metadata.height, fixture.session.current_height)
    assert.equal(
      (await readFile(fixture.currentPath)).length,
      fixture.session.current_size_bytes,
    )
    await assert.rejects(
      access(join(fixture.storageRoot, "session-205/output.tmp")),
    )
    await assert.rejects(
      access(join(fixture.storageRoot, "session-205/current.rollback")),
    )
  } finally {
    await rm(fixture.storageRoot, { recursive: true, force: true })
  }
})

test("compress applies quality without changing the current format", async (t) => {
  const fixture = await createFixture(105, "jpeg", 128, 96)
  mockPersistence(t, fixture.session)

  try {
    const lowQuality = await executeImageOperation("COMPRESS_IMAGE", {
      imageSession: fixture.session,
      payload: { quality: 10 },
      storageRoot: fixture.storageRoot,
    })
    const lowQualityBytes = await readFile(fixture.currentPath)

    await writeFile(fixture.currentPath, fixture.originalBytes)
    const highQuality = await executeImageOperation("COMPRESS_IMAGE", {
      imageSession: fixture.session,
      payload: { quality: 90 },
      storageRoot: fixture.storageRoot,
    })
    const highQualityBytes = await readFile(fixture.currentPath)

    assert.equal(lowQuality.current_format, "jpeg")
    assert.equal(highQuality.current_format, "jpeg")
    assert.match(highQuality.current_path, /current\.jpg$/)
    assert.ok(lowQualityBytes.length < highQualityBytes.length)
  } finally {
    await rm(fixture.storageRoot, { recursive: true, force: true })
  }
})

test("blur changes pixels in the current image", async (t) => {
  const fixture = await createFixture(106)
  const before = await rawPixels(fixture.currentPath)
  mockPersistence(t, fixture.session)

  try {
    await executeImageOperation("BLUR_IMAGE", {
      imageSession: fixture.session,
      payload: { sigma: 2 },
      storageRoot: fixture.storageRoot,
    })

    assert.notDeepEqual(await rawPixels(fixture.currentPath), before)
  } finally {
    await rm(fixture.storageRoot, { recursive: true, force: true })
  }
})

test("sharpen changes pixels in the current image", async (t) => {
  const fixture = await createFixture(107)
  const before = await rawPixels(fixture.currentPath)
  mockPersistence(t, fixture.session)

  try {
    await executeImageOperation("SHARPEN_IMAGE", {
      imageSession: fixture.session,
      payload: { sigma: 1.5 },
      storageRoot: fixture.storageRoot,
    })

    assert.notDeepEqual(await rawPixels(fixture.currentPath), before)
  } finally {
    await rm(fixture.storageRoot, { recursive: true, force: true })
  }
})

test("grayscale makes every current-image pixel achromatic", async (t) => {
  const fixture = await createFixture(108)
  mockPersistence(t, fixture.session)

  try {
    const result = await executeImageOperation("GRAYSCALE_IMAGE", {
      imageSession: fixture.session,
      payload: {},
      storageRoot: fixture.storageRoot,
    })
    const pixels = await sharp(join(fixture.storageRoot, result.current_path))
      .raw()
      .toBuffer()

    for (let offset = 0; offset < pixels.length; offset += 3) {
      assert.equal(pixels[offset], pixels[offset + 1])
      assert.equal(pixels[offset + 1], pixels[offset + 2])
    }
  } finally {
    await rm(fixture.storageRoot, { recursive: true, force: true })
  }
})

test("composite resolves an overlay session and leaves the target original unchanged", async (t) => {
  const fixture = await createFixture(109)
  const overlay = await createFixture(209, "png", 2, 2)
  const redOverlay = await sharp({
    create: {
      width: 2,
      height: 2,
      channels: 3,
      background: { r: 255, g: 0, b: 0 },
    },
  }).png().toBuffer()
  const targetOverlayDirectory = join(fixture.storageRoot, "session-209")
  await mkdir(targetOverlayDirectory)
  await writeFile(
    join(targetOverlayDirectory, "original.png"),
    overlay.originalBytes,
  )
  await writeFile(join(targetOverlayDirectory, "current.png"), redOverlay)
  overlay.session.current_size_bytes = redOverlay.length
  mockPersistence(t, fixture.session, overlay.session)

  try {
    const result = await executeImageOperation("COMPOSITE_IMAGE", {
      imageSession: fixture.session,
      payload: {
        overlayImageSessionId: overlay.session.id,
        left: 1,
        top: 1,
        blend: "over",
      },
      storageRoot: fixture.storageRoot,
    })
    const pixel = await sharp(join(fixture.storageRoot, result.current_path))
      .extract({ left: 1, top: 1, width: 1, height: 1 })
      .removeAlpha()
      .raw()
      .toBuffer()

    assert.deepEqual([...pixel], [255, 0, 0])
    assert.deepEqual(await readFile(fixture.originalPath), fixture.originalBytes)
  } finally {
    await rm(fixture.storageRoot, { recursive: true, force: true })
    await rm(overlay.storageRoot, { recursive: true, force: true })
  }
})

test("composite scales an oversized overlay to fit the current target image", async (t) => {
  const fixture = await createFixture(119, "png", 3, 2)
  const overlay = await createFixture(219, "png", 6, 4)
  const redOverlay = await sharp({
    create: {
      width: 6,
      height: 4,
      channels: 3,
      background: { r: 255, g: 0, b: 0 },
    },
  }).png().toBuffer()
  const overlayDirectory = join(fixture.storageRoot, "session-219")
  await mkdir(overlayDirectory)
  await writeFile(join(overlayDirectory, "original.png"), overlay.originalBytes)
  await writeFile(join(overlayDirectory, "current.png"), redOverlay)
  overlay.session.current_size_bytes = redOverlay.length
  mockPersistence(t, fixture.session, overlay.session)

  try {
    const result = await executeImageOperation("COMPOSITE_IMAGE", {
      imageSession: fixture.session,
      payload: { overlayImageSessionId: overlay.session.id },
      storageRoot: fixture.storageRoot,
    })

    assert.equal(result.current_width, 3)
    assert.equal(result.current_height, 2)
    assert.deepEqual(
      [...await sharp(join(fixture.storageRoot, result.current_path))
        .extract({ left: 0, top: 0, width: 1, height: 1 })
        .removeAlpha()
        .raw()
        .toBuffer()],
      [255, 0, 0],
    )
  } finally {
    await rm(fixture.storageRoot, { recursive: true, force: true })
    await rm(overlay.storageRoot, { recursive: true, force: true })
  }
})

test("thumbnail resizes and encodes the requested output format", async (t) => {
  const fixture = await createFixture(110)
  mockPersistence(t, fixture.session)

  try {
    const result = await executeImageOperation("GENERATE_THUMBNAIL", {
      imageSession: fixture.session,
      payload: {
        width: 3,
        height: 2,
        fit: "cover",
        format: "webp",
        quality: 70,
      },
      storageRoot: fixture.storageRoot,
    })

    assert.equal(result.current_width, 3)
    assert.equal(result.current_height, 2)
    assert.equal(result.current_format, "webp")
    assert.equal(result.current_mime_type, "image/webp")
  } finally {
    await rm(fixture.storageRoot, { recursive: true, force: true })
  }
})
