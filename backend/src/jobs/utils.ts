import { and, eq, sql } from "drizzle-orm";
import { db } from "../db/db.js";
import { jobsTable } from "../db/schemas.js";
import { getImageSession } from "../images/service.js";
import { defaultStorageRoot } from "../images/utils.js";
import type { CreateJobInput, JobPayload, JobStatus, JobType } from "./types.js";
import {
  getHandlerForJobType,
} from "./handlers/handlerRegistry.js";
import { JobPayloadSchemaMap } from "./schemas.js";

type JobRow = typeof jobsTable.$inferSelect;

const activeImageJobConstraint = "jobs_one_active_per_image_idx";

type PostgreSqlError = {
  code?: unknown;
  constraint?: unknown;
};

function getPostgreSqlError(error: unknown): PostgreSqlError | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  if ("cause" in error && typeof error.cause === "object" && error.cause !== null) {
    return error.cause as PostgreSqlError;
  }
  return error as PostgreSqlError;
}

export function isMissingImageSessionError(error: unknown): boolean {
  const pgError = getPostgreSqlError(error);
  return pgError?.code === "23503";
}

export function isActiveImageJobConflict(error: unknown): boolean {
  const pgError = getPostgreSqlError(error);
  return pgError?.code === "23505"
    && pgError.constraint === activeImageJobConstraint;
}

export async function enqueueJob<T extends JobType>(input: CreateJobInput<T>) {
  const [job] = await db
    .insert(jobsTable)
    .values({
      type: input.type,
      max_attempts: input.maxAttempts,
      payload: input.payload,
      image_session_id: input.imageSessionId,
    })
    .returning();

  return job;
}

export async function claimNextJob(
  workerId: string,
): Promise<JobRow | undefined> {
  const result = await db.execute<JobRow>(sql`
    WITH next_job AS (
      SELECT id
      FROM jobs
      WHERE status = 'QUEUED'
        AND attempted < max_attempts
      ORDER BY id
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    )
    UPDATE jobs AS job
    SET
      status = 'PROCESSING',
      attempted = job.attempted + 1,
      locked_by = ${workerId},
      locked_at = now()
    FROM next_job
    WHERE job.id = next_job.id
    RETURNING job.*
  `);

  return result.rows[0];
}

export async function completeJob(
  jobId: number,
  workerId: string,
): Promise<JobRow | undefined> {
  const [job] = await db
    .update(jobsTable)
    .set({
      status: "COMPLETED",
      completed_at: sql`now()`,
      locked_at: null,
      locked_by: null,
    })
    .where(
      and(
        eq(jobsTable.id, jobId),
        eq(jobsTable.status, "PROCESSING"),
        eq(jobsTable.locked_by, workerId),
      ),
    )
    .returning();

  return job;
}

export async function failJob(
  jobId: number,
  workerId: string,
): Promise<JobRow | undefined> {
  const [job] = await db
    .update(jobsTable)
    .set({
      status: sql`
        CASE
          WHEN ${jobsTable.attempted} >= ${jobsTable.max_attempts}
            THEN 'FAILED'::job_status
          ELSE 'QUEUED'::job_status
        END
      `,
      locked_at: null,
      locked_by: null,
    })
    .where(
      and(
        eq(jobsTable.id, jobId),
        eq(jobsTable.status, "PROCESSING"),
        eq(jobsTable.locked_by, workerId),
      ),
    )
    .returning();

  return job;
}

export async function dispatchJob<T extends JobType>(
  type: T,
  rawPayload: unknown,
  imageSessionId: number,
): Promise<void> {
  const payload = JobPayloadSchemaMap[type].parse(rawPayload) as JobPayload<T>;
  const imageSession = await getImageSession(imageSessionId);
  if (!imageSession) {
    throw new Error("Image session does not exist");
  }

  const handler = getHandlerForJobType(type);
  await handler({
    imageSession,
    payload,
    storageRoot: defaultStorageRoot,
  });
}

export async function processJob(
  jobId: number,
  workerId: string,
): Promise<JobStatus> {
  const [job] = await db
    .select()
    .from(jobsTable)
    .where(
      and(
        eq(jobsTable.id, jobId),
        eq(jobsTable.status, "PROCESSING"),
        eq(jobsTable.locked_by, workerId),
      ),
    );

  if (!job) {
    throw new Error(
      `Job ${jobId} is missing, not processing, or not owned by ${workerId}`,
    );
  }

  try {
    await dispatchJob(job.type, job.payload, job.image_session_id);
  } catch (error) {
    console.error(`Handler failed for job ${jobId}:`, error);
    const failedJob = await failJob(jobId, workerId);
    if (!failedJob) {
      throw new Error(`Could not mark job ${jobId} as failed`);
    }

    return failedJob.status;
  }

  const completedJob = await completeJob(jobId, workerId);
  if (!completedJob) {
    throw new Error(`Could not mark job ${jobId} as completed`);
  }

  return completedJob.status;
}
