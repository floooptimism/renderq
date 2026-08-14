CREATE TYPE "job_status" AS ENUM('QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED');--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "status" "job_status" DEFAULT 'QUEUED'::"job_status" NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "locked_by" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "locked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "completed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "jobs" ALTER COLUMN "type" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ALTER COLUMN "payload" SET NOT NULL;--> statement-breakpoint
CREATE INDEX "jobs_queued_idx" ON "jobs" ("id") WHERE "status" = 'QUEUED';