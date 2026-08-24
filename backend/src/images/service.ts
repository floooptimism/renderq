import { and, eq, inArray } from "drizzle-orm"
import type { MultipartFile } from "@fastify/multipart"

import { db } from "../db/db.js"
import { imageSessionsTable, jobsTable } from "../db/schemas.js"
import type { ImageSession } from "../jobs/types.js"
import { ImageError } from "./errors.js"
import type { CreateImageSessionInput } from "./schemas.js"
import {
  createImageSession as createStoredImageSession,
  defaultStorageRoot,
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
