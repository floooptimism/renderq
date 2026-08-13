import { JobType } from "./types.js";
import { z } from "zod";

export const FetchUrlPayloadSchema = z.object({
  url: z.url({ protocol: /^https$/ }),
});

export const GenerateCsvPayloadSchema = z.object({
  data: z.string(),
  filename: z.string(),
});

export const ProcessImagePayloadSchema = z.object({
  imageId: z.string(),
  processingType: z.enum(["RESIZE", "COMPRESS"]),
});

export const JobPayloadSchemaMap = {
  [JobType.FETCH_URL]: FetchUrlPayloadSchema,
  [JobType.GENERATE_CSV]: GenerateCsvPayloadSchema,
  [JobType.PROCESS_IMAGE]: ProcessImagePayloadSchema,
};

export const CreateJobSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal(JobType.FETCH_URL),
    maxAttempts: z.number().int().positive().default(3),
    payload: FetchUrlPayloadSchema,
  }),

  z.object({
    type: z.literal(JobType.GENERATE_CSV),
    maxAttempts: z.number().int().positive().default(3),
    payload: GenerateCsvPayloadSchema,
  }),

  z.object({
    type: z.literal(JobType.PROCESS_IMAGE),
    maxAttempts: z.number().int().positive().default(3),
    payload: ProcessImagePayloadSchema,
  }),
]);