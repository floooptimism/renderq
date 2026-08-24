import { copyFile, rename, rm, stat } from "node:fs/promises"
import { dirname, posix, resolve } from "node:path"
import { eq, sql } from "drizzle-orm"
import sharp, { type OverlayOptions, type Sharp } from "sharp"

import { db } from "../db/db.js"
import { imageSessionsTable } from "../db/schemas.js"
import type {
  ImageJobContext,
  ImageSession,
  JobPayload,
  JobType,
} from "../jobs/types.js"
import {
  getDetectedImageType,
  getImageFormatDetails,
  resolveImageSessionPath,
} from "./utils.js"

type OutputFormat = JobPayload<"CONVERT_IMAGE">["format"]

function paletteColours(quality: number): number {
  return Math.max(2, Math.round(2 + (quality / 100) * 254))
}

function encode(
  image: Sharp,
  format: OutputFormat,
  quality?: number,
): Sharp {
  switch (format) {
    case "jpeg":
      return image.jpeg(quality === undefined ? {} : { quality })
    case "png":
      return image.png(
        quality === undefined ? {} : { quality, palette: true },
      )
    case "webp":
      return image.webp(quality === undefined ? {} : { quality })
    case "avif":
      return image.avif(quality === undefined ? {} : { quality })
    case "tiff":
      return image.tiff(
        quality === undefined ? {} : { quality, compression: "jpeg" },
      )
    case "gif":
      return image.gif(
        quality === undefined ? {} : { colours: paletteColours(quality) },
      )
  }
}

function resizeOptions(
  payload: JobPayload<"RESIZE_IMAGE">,
): Parameters<Sharp["resize"]>[0] {
  return {
    ...(payload.width === undefined ? {} : { width: payload.width }),
    ...(payload.height === undefined ? {} : { height: payload.height }),
    ...(payload.fit === undefined ? {} : { fit: payload.fit }),
  }
}

async function getOverlaySession(id: number): Promise<ImageSession> {
  const [overlay] = await db
    .select()
    .from(imageSessionsTable)
    .where(eq(imageSessionsTable.id, id))

  if (!overlay) {
    throw new Error("Overlay image session does not exist")
  }

  return overlay
}

async function removeBestEffort(path: string): Promise<void> {
  try {
    await rm(path, { force: true })
  } catch {
    // A committed replacement remains authoritative even if stale cleanup fails.
  }
}

export async function replaceCurrentImage(
  session: ImageSession,
  pipeline: Sharp,
  storageRoot: string,
): Promise<ImageSession> {
  const previousCurrentPath = resolveImageSessionPath(
    session,
    "current",
    storageRoot,
  )
  resolveImageSessionPath(session, "original", storageRoot)

  const imageDirectory = dirname(previousCurrentPath)
  const temporaryPath = resolve(imageDirectory, "output.tmp")
  const rollbackPath = resolve(imageDirectory, "current.rollback")
  let replacementPath: string | undefined
  let replacementInstalled = false
  let rollbackCreated = false
  let persistenceSucceeded = false

  await rm(temporaryPath, { force: true })

  try {
    await pipeline.toFile(temporaryPath)
    const metadata = await sharp(temporaryPath, { animated: true }).metadata()
    const { format, mimeType } = getDetectedImageType(metadata)
    const { extension } = getImageFormatDetails(format)
    const width = metadata.width
    const height = metadata.height

    if (!width || !height) {
      throw new Error("Processed image metadata is incomplete")
    }

    const currentPath = posix.join(
      posix.dirname(session.current_path),
      `current.${extension}`,
    )
    replacementPath = resolveImageSessionPath(
      { ...session, current_path: currentPath },
      "current",
      storageRoot,
    )
    const outputStats = await stat(temporaryPath)
    const replacesSamePath = replacementPath === previousCurrentPath

    if (replacesSamePath) {
      await copyFile(previousCurrentPath, rollbackPath)
      rollbackCreated = true
    }

    await rename(temporaryPath, replacementPath)
    replacementInstalled = true

    const [updatedSession] = await db
      .update(imageSessionsTable)
      .set({
        current_path: currentPath,
        current_width: width,
        current_height: height,
        current_format: format,
        current_mime_type: mimeType,
        current_size_bytes: outputStats.size,
        revision: sql`${imageSessionsTable.revision} + 1`,
        updated_at: sql`now()`,
      })
      .where(eq(imageSessionsTable.id, session.id))
      .returning()

    if (!updatedSession) {
      throw new Error("Image session update returned no row")
    }

    persistenceSucceeded = true

    if (replacesSamePath) {
      await removeBestEffort(rollbackPath)
      rollbackCreated = false
    } else {
      await removeBestEffort(previousCurrentPath)
    }

    return updatedSession
  } catch {
    if (!persistenceSucceeded) {
      try {
        if (
          replacementInstalled
          && replacementPath === previousCurrentPath
          && rollbackCreated
        ) {
          await rename(rollbackPath, previousCurrentPath)
          rollbackCreated = false
        } else if (
          replacementInstalled
          && replacementPath !== undefined
          && replacementPath !== previousCurrentPath
        ) {
          await rm(replacementPath, { force: true })
        } else if (rollbackCreated) {
          await rm(rollbackPath, { force: true })
          rollbackCreated = false
        }
      } catch {
        // Preserve a rollback copy if automatic restoration itself fails.
      }
    }

    throw new Error("Image operation failed")
  } finally {
    await removeBestEffort(temporaryPath)

    if (persistenceSucceeded && rollbackCreated) {
      await removeBestEffort(rollbackPath)
    }
  }
}

export async function executeImageOperation<T extends JobType>(
  type: T,
  context: ImageJobContext<T>,
): Promise<ImageSession> {
  const { imageSession, storageRoot } = context
  const currentPath = resolveImageSessionPath(
    imageSession,
    "current",
    storageRoot,
  )
  let pipeline = sharp(currentPath, { animated: true })

  switch (type) {
    case "RESIZE_IMAGE": {
      const payload = context.payload as JobPayload<"RESIZE_IMAGE">
      pipeline = pipeline.resize(resizeOptions(payload))
      break
    }
    case "CROP_IMAGE": {
      const payload = context.payload as JobPayload<"CROP_IMAGE">
      pipeline = pipeline.extract(payload)
      break
    }
    case "ROTATE_IMAGE": {
      const payload = context.payload as JobPayload<"ROTATE_IMAGE">
      pipeline = payload.background === undefined
        ? pipeline.rotate(payload.angle)
        : pipeline.rotate(payload.angle, { background: payload.background })
      break
    }
    case "CONVERT_IMAGE": {
      const payload = context.payload as JobPayload<"CONVERT_IMAGE">
      pipeline = encode(pipeline, payload.format, payload.quality)
      break
    }
    case "COMPRESS_IMAGE": {
      const payload = context.payload as JobPayload<"COMPRESS_IMAGE">
      pipeline = encode(
        pipeline,
        imageSession.current_format as OutputFormat,
        payload.quality,
      )
      break
    }
    case "BLUR_IMAGE": {
      const payload = context.payload as JobPayload<"BLUR_IMAGE">
      pipeline = payload.sigma === undefined
        ? pipeline.blur()
        : pipeline.blur(payload.sigma)
      break
    }
    case "SHARPEN_IMAGE": {
      const payload = context.payload as JobPayload<"SHARPEN_IMAGE">
      pipeline = payload.sigma === undefined
        ? pipeline.sharpen()
        : pipeline.sharpen({ sigma: payload.sigma })
      break
    }
    case "GRAYSCALE_IMAGE":
      pipeline = pipeline.grayscale()
      break
    case "COMPOSITE_IMAGE": {
      const payload = context.payload as JobPayload<"COMPOSITE_IMAGE">
      const overlay = await getOverlaySession(payload.overlayImageSessionId)
      const overlayPath = resolveImageSessionPath(
        overlay,
        "current",
        storageRoot,
      )
      const overlayInput = overlay.current_width > imageSession.current_width
        || overlay.current_height > imageSession.current_height
        ? await sharp(overlayPath)
          .resize({
            width: imageSession.current_width,
            height: imageSession.current_height,
            fit: "inside",
            withoutEnlargement: true,
          })
          .toBuffer()
        : overlayPath
      const composite: OverlayOptions = {
        input: overlayInput,
        ...(payload.top === undefined ? {} : { top: payload.top }),
        ...(payload.left === undefined ? {} : { left: payload.left }),
        ...(payload.gravity === undefined ? {} : { gravity: payload.gravity }),
        ...(payload.blend === undefined ? {} : { blend: payload.blend }),
      }
      pipeline = pipeline.composite([composite])
      break
    }
    case "GENERATE_THUMBNAIL": {
      const payload = context.payload as JobPayload<"GENERATE_THUMBNAIL">
      pipeline = pipeline.resize({
        width: payload.width,
        height: payload.height,
        ...(payload.fit === undefined ? {} : { fit: payload.fit }),
      })
      pipeline = encode(
        pipeline,
        payload.format ?? imageSession.current_format as OutputFormat,
        payload.quality,
      )
      break
    }
  }

  return replaceCurrentImage(imageSession, pipeline, storageRoot)
}
