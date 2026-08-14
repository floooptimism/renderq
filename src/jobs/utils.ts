import { db } from "../db/db.js";
import { jobsTable } from "../db/schema.js";
import type { CreateJobInput, JobType } from "./types.js";

export async function enqueueJob<T extends JobType>(input: CreateJobInput<T>) {
  const [job] = await db
    .insert(jobsTable)
    .values({
      type: input.type,
      max_attempts: input.maxAttempts,
      payload: input.payload,
    })
    .returning();

  return job;
}