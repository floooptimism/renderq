import { z } from "zod";
import type { JobPayloadSchemaMap } from "./schemas.js";

export type JobStatus = "queued" | "processing" | "completed" | "failed";

export const JobType = {
  GENERATE_CSV: "GENERATE_CSV",
  FETCH_URL: "FETCH_URL",
  PROCESS_IMAGE: "PROCESS_IMAGE",
} as const;

export type JobType = (typeof JobType)[keyof typeof JobType];


export type JobPayloadMap = {
  [T in JobType]: z.infer<(typeof JobPayloadSchemaMap)[T]>;
};

export type JobPayload<T extends JobType> = JobPayloadMap[T];


export type CreateJobInput<T extends JobType> = {
  type: T;
  maxAttempts: number;
  payload: JobPayloadMap[T];
};
