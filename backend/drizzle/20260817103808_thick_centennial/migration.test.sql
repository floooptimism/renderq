\set ON_ERROR_STOP on

-- Run with `-v test_case=legacy` (the default) to verify that a legacy job
-- stops the migration. That run is expected to exit non-zero with SQLSTATE
-- P0001 and a message mentioning image_session_id.
-- Run with `-v test_case=empty` to verify the empty-table migration.
\if :{?test_case}
\else
  \set test_case legacy
\endif

SELECT CASE
  WHEN :'test_case' IN ('legacy', 'empty') THEN 'true'
  ELSE 'false'
END AS valid_test_case \gset
\if :valid_test_case
\else
  \echo 'test_case must be legacy or empty'
  \quit 2
\endif

BEGIN;

-- Keep every fixture and migration effect isolated and roll it back at the
-- end (or when the expected legacy-migration error stops psql).
CREATE SCHEMA migration_guard_test;
SET LOCAL search_path TO migration_guard_test, public;

CREATE TYPE job_type AS ENUM ('RESIZE_IMAGE');
CREATE TYPE job_status AS ENUM ('QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED');

CREATE TABLE jobs (
  id integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  max_attempts integer NOT NULL,
  attempted integer DEFAULT 0 NOT NULL,
  type job_type NOT NULL,
  payload json NOT NULL,
  status job_status DEFAULT 'QUEUED'::job_status NOT NULL,
  locked_by text,
  locked_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  completed_at timestamp with time zone
);

SELECT CASE
  WHEN :'test_case' = 'legacy' THEN 'true'
  ELSE 'false'
END AS legacy_test_case \gset
\if :legacy_test_case
  INSERT INTO jobs (max_attempts, type, payload)
  VALUES (3, 'RESIZE_IMAGE', '{"width": 1}');
\endif

\ir migration.sql

-- Only the empty-table case reaches these assertions. The legacy case must
-- stop at the migration preflight before any schema-changing statement.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_attribute
    WHERE attrelid = 'jobs'::regclass
      AND attname = 'image_session_id'
      AND attnotnull
      AND NOT attisdropped
  ) THEN
    RAISE EXCEPTION 'jobs.image_session_id must be required after migration';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'jobs_image_session_id_fkey'
      AND contype = 'f'
      AND conrelid = 'jobs'::regclass
      AND confrelid = 'image_sessions'::regclass
      AND confdeltype = 'c'
  ) THEN
    RAISE EXCEPTION 'jobs.image_session_id must have a cascade foreign key';
  END IF;

  IF to_regclass('jobs_image_session_id_idx') IS NULL THEN
    RAISE EXCEPTION 'jobs_image_session_id_idx must exist';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_index AS index_definition
    JOIN pg_class AS index_relation ON index_relation.oid = index_definition.indexrelid
    WHERE index_relation.relname = 'jobs_one_active_per_image_idx'
      AND index_definition.indisunique
      AND index_definition.indpred IS NOT NULL
      AND pg_get_expr(index_definition.indpred, index_definition.indrelid) LIKE '%QUEUED%'
      AND pg_get_expr(index_definition.indpred, index_definition.indrelid) LIKE '%PROCESSING%'
  ) THEN
    RAISE EXCEPTION 'jobs_one_active_per_image_idx must be a partial unique active-job index';
  END IF;
END $$;

ROLLBACK;
