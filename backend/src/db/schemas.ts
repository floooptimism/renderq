import { sql } from "drizzle-orm";
import {
  integer,
  pgTable,
  pgEnum,
  json,
  text,
  timestamp,
  index,
  bigint,
  check,
  foreignKey,
  uniqueIndex,
} from "drizzle-orm/pg-core";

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

export const imageSessionsTable = pgTable(
  "image_sessions",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    original_filename: text().notNull(),
    original_path: text().notNull(),
    original_width: integer().notNull(),
    original_height: integer().notNull(),
    original_format: text().notNull(),
    original_mime_type: text().notNull(),
    original_size_bytes: bigint({ mode: "number" }).notNull(),
    current_path: text().notNull(),
    current_width: integer().notNull(),
    current_height: integer().notNull(),
    current_format: text().notNull(),
    current_mime_type: text().notNull(),
    current_size_bytes: bigint({ mode: "number" }).notNull(),
    revision: integer().notNull().default(0),
    created_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      "image_sessions_original_width_positive",
      sql`${table.original_width} > 0`,
    ),
    check(
      "image_sessions_original_height_positive",
      sql`${table.original_height} > 0`,
    ),
    check(
      "image_sessions_current_width_positive",
      sql`${table.current_width} > 0`,
    ),
    check(
      "image_sessions_current_height_positive",
      sql`${table.current_height} > 0`,
    ),
    check(
      "image_sessions_original_size_positive",
      sql`${table.original_size_bytes} > 0`,
    ),
    check(
      "image_sessions_current_size_positive",
      sql`${table.current_size_bytes} > 0`,
    ),
    check("image_sessions_revision_nonnegative", sql`${table.revision} >= 0`),
  ],
);

export const jobsTable = pgTable(
  "jobs",
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    max_attempts: integer().notNull(),
    attempted: integer().notNull().default(0),
    type: jobTypeEnum().notNull(),
    payload: json().notNull(),
    status: jobStatusEnum().notNull().default("QUEUED"),
    locked_by: text(),
    locked_at: timestamp({ withTimezone: true }),
    created_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
    completed_at: timestamp({ withTimezone: true }),
    image_session_id: bigint({ mode: "number" }).notNull(),
  },
  (table) => [
    index("jobs_queued_idx")
      .on(table.id)
      .where(sql`${table.status} = 'QUEUED'`),
    index("jobs_image_session_id_idx").on(table.image_session_id),
    uniqueIndex("jobs_one_active_per_image_idx")
      .on(table.image_session_id)
      .where(sql`${table.status} IN ('QUEUED', 'PROCESSING')`),
    foreignKey({
      columns: [table.image_session_id],
      foreignColumns: [imageSessionsTable.id],
      name: "jobs_image_session_id_fkey",
    }).onDelete("cascade"),
  ],
);
