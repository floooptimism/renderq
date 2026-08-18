import type { z } from "zod";
import type { imageSessionsTable } from "../db/schemas.js";
import type { JobPayloadSchemaMap } from "./schemas.js";

export type JobStatus = "QUEUED" | "PROCESSING" | "COMPLETED" | "FAILED";

export const JobType = {
  RESIZE_IMAGE: "RESIZE_IMAGE",
  CROP_IMAGE: "CROP_IMAGE",
  ROTATE_IMAGE: "ROTATE_IMAGE",
  CONVERT_IMAGE: "CONVERT_IMAGE",
  COMPRESS_IMAGE: "COMPRESS_IMAGE",
  BLUR_IMAGE: "BLUR_IMAGE",
  SHARPEN_IMAGE: "SHARPEN_IMAGE",
  GRAYSCALE_IMAGE: "GRAYSCALE_IMAGE",
  COMPOSITE_IMAGE: "COMPOSITE_IMAGE",
  GENERATE_THUMBNAIL: "GENERATE_THUMBNAIL",
} as const;

export type JobType = (typeof JobType)[keyof typeof JobType];

export type JobPayloadMap = {
  [T in JobType]: z.infer<(typeof JobPayloadSchemaMap)[T]>;
};

export type JobPayload<T extends JobType> = JobPayloadMap[T];

export type ImageSession = typeof imageSessionsTable.$inferSelect;

export type ImageJobContext<T extends JobType> = {
  imageSession: ImageSession;
  payload: JobPayload<T>;
  storageRoot: string;
};

export type CreateJobInput<T extends JobType> = {
  type: T;
  maxAttempts: number;
  payload: JobPayload<T>;
  imageSessionId: number;
};
