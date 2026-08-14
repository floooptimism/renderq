import { integer, pgTable, pgEnum, json } from "drizzle-orm/pg-core";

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

export const jobsTable = pgTable("jobs", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  max_attempts: integer().notNull(),
  attempted: integer().notNull().default(0),
  type: jobTypeEnum(),
  payload: json()
});
