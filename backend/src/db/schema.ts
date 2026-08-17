import { sql } from "drizzle-orm";
import { integer, pgTable, pgEnum, json, text, timestamp, index } from "drizzle-orm/pg-core";

export const jobTypeEnum = pgEnum("job_type", [
  "RESIZE_IMAGE",
  "CROP_IMAGE",
  "ROTATE_IMAGE",
  "CONVERT_IMAGE",
  "COMPRESS_IMAGE",
  "BLUR_IMAGE",
  "SHARPEN_IMAGE",
  "GRAYSCALE_IMAGE",
  "COMPOSITE_IMAGE",
  "GENERATE_THUMBNAIL",
]);

export const jobStatusEnum = pgEnum("job_status", [
  "QUEUED",
  "PROCESSING",
  "COMPLETED",
  "FAILED",
]);

export const jobsTable = pgTable("jobs", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  max_attempts: integer().notNull(),
  attempted: integer().notNull().default(0),
  type: jobTypeEnum().notNull(),
  payload: json().notNull(),
  status: jobStatusEnum().notNull().default("QUEUED"),
  locked_by: text(),
  locked_at: timestamp({withTimezone: true}),
  created_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
  completed_at: timestamp({ withTimezone: true }),
}, (table) => [
  index("jobs_queued_idx").on(table.id).where(sql`${table.status} = 'QUEUED'`)
]);
