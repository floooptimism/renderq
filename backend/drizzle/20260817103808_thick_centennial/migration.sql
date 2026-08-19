-- Drizzle applies the migration statements in one transaction. Take the
-- strongest lock required by the following ALTER TABLE up front, so queued
-- job writers cannot create a lock-upgrade deadlock after the guard.
LOCK TABLE "jobs" IN ACCESS EXCLUSIVE MODE;
--> statement-breakpoint
DO $$
BEGIN
	IF EXISTS (SELECT 1 FROM "jobs") THEN
		RAISE EXCEPTION
			'Cannot add jobs.image_session_id: legacy jobs have no image-session mapping. Archive/delete them or provide a mapping before migration.';
	END IF;
END $$;
--> statement-breakpoint
CREATE TABLE "image_sessions" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "image_sessions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"original_filename" text NOT NULL,
	"original_path" text NOT NULL,
	"original_width" integer NOT NULL,
	"original_height" integer NOT NULL,
	"original_format" text NOT NULL,
	"original_mime_type" text NOT NULL,
	"original_size_bytes" bigint NOT NULL,
	"current_path" text NOT NULL,
	"current_width" integer NOT NULL,
	"current_height" integer NOT NULL,
	"current_format" text NOT NULL,
	"current_mime_type" text NOT NULL,
	"current_size_bytes" bigint NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "image_sessions_original_width_positive" CHECK ("original_width" > 0),
	CONSTRAINT "image_sessions_original_height_positive" CHECK ("original_height" > 0),
	CONSTRAINT "image_sessions_current_width_positive" CHECK ("current_width" > 0),
	CONSTRAINT "image_sessions_current_height_positive" CHECK ("current_height" > 0),
	CONSTRAINT "image_sessions_original_size_positive" CHECK ("original_size_bytes" > 0),
	CONSTRAINT "image_sessions_current_size_positive" CHECK ("current_size_bytes" > 0),
	CONSTRAINT "image_sessions_revision_nonnegative" CHECK ("revision" >= 0)
);
--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "image_session_id" bigint NOT NULL;--> statement-breakpoint
CREATE INDEX "jobs_image_session_id_idx" ON "jobs" ("image_session_id");--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_one_active_per_image_idx" ON "jobs" ("image_session_id") WHERE "status" IN ('QUEUED', 'PROCESSING');--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_image_session_id_fkey" FOREIGN KEY ("image_session_id") REFERENCES "image_sessions"("id") ON DELETE CASCADE;
