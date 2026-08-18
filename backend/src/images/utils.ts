import { randomUUID } from "node:crypto"
import {
  constants,
  copyFile,
  createWriteStream,
  mkdir,
  rename,
  rm,
  stat,
} from "node:fs"
import { promisify } from "node:util"
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path"
import { pipeline } from "node:stream/promises"
import type { MultipartFile } from "@fastify/multipart"
import sharp, { type Metadata } from "sharp"

import { db } from "../db/db.js"
import { imageSessionsTable } from "../db/schemas.js"
import { ImageError } from "./errors.js"
import type { CreateImageSessionInput } from "./schemas.js"

const mkdirAsync = promisify(mkdir)
const renameAsync = promisify(rename)
const copyFileAsync = promisify(copyFile)
const rmAsync = promisify(rm)
const statAsync = promisify(stat)

export const defaultStorageRoot = resolve(
  process.env.IMAGE_STORAGE_DIR ?? "storage/images",
)

const mimeTypeByFormat: Record<string, string> = {
  gif: "image/gif",
  jpeg: "image/jpeg",
  png: "image/png",
  tiff: "image/tiff",
  webp: "image/webp",
  avif: "image/avif",
}

export function getImageFormatDetails(format: string): {
  extension: string
  mimeType: string
} {
  const mimeType = mimeTypeByFormat[format]

  if (!mimeType) {
    throw new Error("Image format is not supported")
  }

  return {
    extension: format === "jpeg" ? "jpg" : format,
    mimeType,
  }
}

type SessionStoragePaths = {
  original_path: string
  current_path: string
}

export function resolveImageSessionPath(
  session: SessionStoragePaths,
  copy: "original" | "current",
  storageRoot = defaultStorageRoot,
): string {
  const originalDirectory = dirname(session.original_path)
  const currentDirectory = dirname(session.current_path)
  const relativePath = copy === "original"
    ? session.original_path
    : session.current_path
  const expectedPrefix = copy === "original" ? "original." : "current."
  const root = resolve(storageRoot)
  const resolvedPath = resolve(root, relativePath)
  const pathFromRoot = relative(root, resolvedPath)

  if (
    isAbsolute(relativePath)
    || originalDirectory === "."
    || originalDirectory !== currentDirectory
    || !basename(relativePath).startsWith(expectedPrefix)
    || pathFromRoot === ".."
    || pathFromRoot.startsWith(`..${sep}`)
    || isAbsolute(pathFromRoot)
  ) {
    throw new Error("Image session contains an invalid storage path")
  }

  return resolvedPath
}

export function getDetectedImageType(
  metadata: Pick<Metadata, "format" | "compression">,
) {
  if (metadata.format === "heif" && metadata.compression === "av1") {
    return { format: "avif", mimeType: "image/avif" } as const
  }

  const format = metadata.format
  const mimeType = format ? mimeTypeByFormat[format] : undefined

  if (!mimeType) {
    throw new ImageError("Uploaded file is not a supported image", 415)
  }

  return { format, mimeType }
}

export type StoredImageFile = {
  storageKey: string
  originalPath: string
  currentPath: string
  width: number
  height: number
  format: string
  mimeType: string
  sizeBytes: number
}

export function generateUniqueId(): string {
  return randomUUID()
}

export async function removeStoredImage(
  storageKey: string,
  storageRoot = defaultStorageRoot,
): Promise<void> {
  await rmAsync(resolve(storageRoot, storageKey), {
    recursive: true,
    force: true,
  })
}

export async function storeImageFile(
  file: MultipartFile,
  storageRoot = defaultStorageRoot,
): Promise<StoredImageFile> {
  const storageKey = generateUniqueId()
  const imageDirectory = resolve(storageRoot, storageKey)
  const temporaryPath = resolve(imageDirectory, "upload.tmp")

  await mkdirAsync(imageDirectory, { recursive: true })

  try {
    await pipeline(
      file.file,
      createWriteStream(temporaryPath, { flags: "wx" }),
    )

    if (file.file.truncated) {
      throw new ImageError(
        "Uploaded file exceeds the maximum allowed size",
        413,
      )
    }

    let metadata: Metadata
    try {
      metadata = await sharp(temporaryPath, { animated: true }).metadata()
    } catch {
      throw new ImageError("Uploaded file is not a supported image", 415)
    }

    const { format, mimeType } = getDetectedImageType(metadata)
    const { height, width } = metadata

    if (!format || !mimeType || !width || !height) {
      throw new ImageError("Uploaded file is not a supported image", 415)
    }

    const { extension } = getImageFormatDetails(format)
    const originalFilename = `original.${extension}`
    const currentFilename = `current.${extension}`
    const originalFilePath = resolve(imageDirectory, originalFilename)
    const currentFilePath = resolve(imageDirectory, currentFilename)

    await renameAsync(temporaryPath, originalFilePath)
    await copyFileAsync(originalFilePath, currentFilePath, constants.COPYFILE_EXCL)

    const fileStats = await statAsync(originalFilePath)

    return {
      storageKey,
      originalPath: `${storageKey}/${originalFilename}`,
      currentPath: `${storageKey}/${currentFilename}`,
      width,
      height,
      format,
      mimeType,
      sizeBytes: fileStats.size,
    }
  } catch (error) {
    await removeStoredImage(storageKey, storageRoot)
    throw error
  }
}

export async function createImageSession(
  input: CreateImageSessionInput,
  file: MultipartFile,
  storageRoot = defaultStorageRoot,
) {
  const stored = await storeImageFile(file, storageRoot)

  try {
    if (stored.mimeType !== input.contentType) {
      throw new Error(
        `Uploaded content is ${stored.mimeType}, not ${input.contentType}`,
      )
    }

    const [imageSession] = await db
      .insert(imageSessionsTable)
      .values({
        original_filename: input.filename,
        original_path: stored.originalPath,
        original_width: stored.width,
        original_height: stored.height,
        original_format: stored.format,
        original_mime_type: stored.mimeType,
        original_size_bytes: stored.sizeBytes,
        current_path: stored.currentPath,
        current_width: stored.width,
        current_height: stored.height,
        current_format: stored.format,
        current_mime_type: stored.mimeType,
        current_size_bytes: stored.sizeBytes,
      })
      .returning()

    if (!imageSession) {
      throw new Error("Image session insert returned no row")
    }

    return imageSession
  } catch (error) {
    await removeStoredImage(stored.storageKey, storageRoot)
    throw error
  }
}
