import { and, eq, inArray } from "drizzle-orm"

import { db } from "../db/db.js"
import { imageSessionsTable, jobsTable } from "../db/schemas.js"
import type { ImageSession } from "../jobs/types.js"

export type JobRow = typeof jobsTable.$inferSelect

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
