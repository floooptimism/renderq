import { copyFile } from "node:fs/promises"
import { and, eq, inArray, sql } from "drizzle-orm"
import type { MultipartFile } from "@fastify/multipart"

import { db } from "../db/db.js"
import { imageSessionsTable, jobsTable } from "../db/schemas.js"
import type { ImageSession } from "../jobs/types.js"
import { ImageError } from "./errors.js"
import type { CreateImageSessionInput } from "./schemas.js"
import {
  createImageSession as createStoredImageSession,
  defaultStorageRoot,
  getImageFormatDetails,
  resolveImageSessionPath,
} from "./utils.js"

export type JobRow = typeof jobsTable.$inferSelect

export async function createImageSession(
  input: CreateImageSessionInput,
  file: MultipartFile,
  storageRoot = defaultStorageRoot,
): Promise<ImageSession> {
  try {
    return await createStoredImageSession(input, file, storageRoot)
  } catch (error) {
    if (
      error instanceof Error
      && error.message.startsWith("Uploaded content is ")
    ) {
      throw new ImageError(
        "Uploaded file content does not match its MIME type",
        415,
      )
    }

    throw error
  }
}

export function toImageSessionResponse(session: ImageSession) {
  const {
    original_path: _originalPath,
    current_path: _currentPath,
    ...metadata
  } = session

  return {
    ...metadata,
    originalImageUrl: `/images/${session.id}/original`,
    currentImageUrl:
      `/images/${session.id}/current?revision=${session.revision}`,
  }
}

export async function getImageSession(
  id: number,
): Promise<ImageSession | undefined> {
  const [imageSession] = await db
    .select()
    .from(imageSessionsTable)
    .where(eq(imageSessionsTable.id, id))

  return imageSession
}

export async function getActiveImageJob(
  imageSessionId: number,
): Promise<JobRow | undefined> {
  const [job] = await db
    .select()
    .from(jobsTable)
    .where(
      and(
        eq(jobsTable.image_session_id, imageSessionId),
        inArray(jobsTable.status, ["QUEUED", "PROCESSING"]),
      ),
    )

  return job
}

export async function revertImageSession(
  id: number,
  storageRoot = defaultStorageRoot,
): Promise<ImageSession | undefined> {
  const session = await getImageSession(id)
  if (!session) {
    return undefined
  }

  const { extension } = getImageFormatDetails(session.original_format)
  const originalPath = resolveImageSessionPath(session, "original", storageRoot)
  const targetCurrentPath = session.original_path.replace(
    /original\.[^.]+$/,
    `current.${extension}`,
  )
  const destinationPath = resolveImageSessionPath(
    { ...session, current_path: targetCurrentPath },
    "current",
    storageRoot,
  )

  await copyFile(originalPath, destinationPath)

  const [updated] = await db
    .update(imageSessionsTable)
    .set({
      current_path: targetCurrentPath,
      current_width: session.original_width,
      current_height: session.original_height,
      current_format: session.original_format,
      current_mime_type: session.original_mime_type,
      current_size_bytes: session.original_size_bytes,
      revision: session.revision + 1,
      updated_at: sql`now()`,
    })
    .where(eq(imageSessionsTable.id, id))
    .returning()

  return updated
}
