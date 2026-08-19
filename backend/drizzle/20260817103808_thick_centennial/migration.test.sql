\set ON_ERROR_STOP on

-- Run from the repository root against a disposable test database:
--   psql "$TEST_DATABASE_URL" -f backend/drizzle/20260817103808_thick_centennial/migration.test.sql
-- The default legacy case runs the real migration in a child psql process and
-- proves that its preflight is the only action taken. Use `-v test_case=empty`
-- to verify the successful empty-table migration and its schema objects.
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

SELECT format('migration_guard_test_%s', txid_current()) AS test_schema
\gset

CREATE SCHEMA :"test_schema";
SET search_path TO :"test_schema", public;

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

  SELECT count(*) AS legacy_class_count
  FROM pg_class
  WHERE relnamespace = current_schema()::regnamespace
  \gset
  SELECT count(*) AS legacy_constraint_count
  FROM pg_constraint
  WHERE connamespace = current_schema()::regnamespace
  \gset
  SELECT count(*) AS legacy_type_count
  FROM pg_type
  WHERE typnamespace = current_schema()::regnamespace
  \gset
  SELECT count(*) AS legacy_jobs_attribute_count
  FROM pg_attribute
  WHERE attrelid = 'jobs'::regclass
    AND attnum > 0
    AND NOT attisdropped
  \gset

  -- The child session executes the unmodified migration with ON_ERROR_STOP.
  -- Autocommit is deliberate here: DDL incorrectly placed before the guard
  -- would remain visible to the catalog assertions below. The production
  -- Drizzle migrator executes the migration statements in one transaction.
  \setenv MIGRATION_TEST_SCHEMA :test_schema
  \! sh -c 'output=$(psql "$TEST_DATABASE_URL" -X -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -c "SET search_path TO $MIGRATION_TEST_SCHEMA, public" -f backend/drizzle/20260817103808_thick_centennial/migration.sql 2>&1); status=$?; printf "%s\n" "$output"; [ "$status" -eq 3 ] && printf "%s\n" "$output" | grep -Fq "P0001:" && printf "%s\n" "$output" | grep -Fq "Cannot add jobs.image_session_id: legacy jobs have no image-session mapping. Archive/delete them or provide a mapping before migration."'
  \if :SHELL_ERROR
    \echo 'legacy migration must exit 3 with SQLSTATE P0001 and the exact mapping/archive message'
    DROP SCHEMA :"test_schema" CASCADE;
    \quit 1
  \endif

  SELECT (
    to_regclass('image_sessions') IS NULL
    AND NOT EXISTS (
      SELECT 1
      FROM pg_attribute
      WHERE attrelid = 'jobs'::regclass
        AND attname = 'image_session_id'
        AND NOT attisdropped
    )
    AND (
      SELECT count(*)
      FROM pg_class
      WHERE relnamespace = current_schema()::regnamespace
    ) = :'legacy_class_count'::bigint
    AND (
      SELECT count(*)
      FROM pg_constraint
      WHERE connamespace = current_schema()::regnamespace
    ) = :'legacy_constraint_count'::bigint
    AND (
      SELECT count(*)
      FROM pg_type
      WHERE typnamespace = current_schema()::regnamespace
    ) = :'legacy_type_count'::bigint
    AND (
      SELECT count(*)
      FROM pg_attribute
      WHERE attrelid = 'jobs'::regclass
        AND attnum > 0
        AND NOT attisdropped
    ) = :'legacy_jobs_attribute_count'::bigint
  ) AS legacy_schema_unchanged
  \gset
  \if :legacy_schema_unchanged
  \else
    \echo 'legacy migration performed DDL before raising its guard'
    DROP SCHEMA :"test_schema" CASCADE;
    \quit 1
  \endif

  DROP SCHEMA :"test_schema" CASCADE;
\else
  BEGIN;
  \ir migration.sql

  -- A reference index lets the assertion compare the actual predicate and
  -- indexed key vector exactly, without depending on deparser formatting.
  CREATE UNIQUE INDEX expected_jobs_one_active_per_image_idx
  ON jobs (image_session_id)
  WHERE status IN ('QUEUED', 'PROCESSING');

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
      FROM pg_constraint AS constraint_definition
      WHERE constraint_definition.conname = 'jobs_image_session_id_fkey'
        AND constraint_definition.contype = 'f'
        AND constraint_definition.conrelid = 'jobs'::regclass
        AND constraint_definition.confrelid = 'image_sessions'::regclass
        AND constraint_definition.confdeltype = 'c'
        AND constraint_definition.conkey = ARRAY[
          (SELECT attnum FROM pg_attribute WHERE attrelid = 'jobs'::regclass AND attname = 'image_session_id')
        ]::smallint[]
        AND constraint_definition.confkey = ARRAY[
          (SELECT attnum FROM pg_attribute WHERE attrelid = 'image_sessions'::regclass AND attname = 'id')
        ]::smallint[]
    ) THEN
      RAISE EXCEPTION 'jobs.image_session_id must have a cascade foreign key to image_sessions.id';
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM pg_index AS index_definition
      JOIN pg_class AS index_relation ON index_relation.oid = index_definition.indexrelid
      JOIN pg_class AS table_relation ON table_relation.oid = index_definition.indrelid
      WHERE index_relation.relname = 'jobs_image_session_id_idx'
        AND index_relation.relnamespace = table_relation.relnamespace
        AND table_relation.oid = 'jobs'::regclass
        AND NOT index_definition.indisunique
        AND index_definition.indpred IS NULL
        AND index_definition.indexprs IS NULL
        AND index_definition.indnkeyatts = 1
        AND index_definition.indnatts = 1
        AND index_definition.indkey::smallint[] = ARRAY[
          (SELECT attnum FROM pg_attribute WHERE attrelid = 'jobs'::regclass AND attname = 'image_session_id')
        ]::smallint[]
    ) THEN
      RAISE EXCEPTION 'jobs_image_session_id_idx must index only jobs.image_session_id';
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM pg_index AS actual_index
      JOIN pg_class AS actual_relation ON actual_relation.oid = actual_index.indexrelid
      JOIN pg_class AS table_relation ON table_relation.oid = actual_index.indrelid
      JOIN pg_index AS expected_index ON expected_index.indrelid = actual_index.indrelid
      JOIN pg_class AS expected_relation ON expected_relation.oid = expected_index.indexrelid
      WHERE actual_relation.relname = 'jobs_one_active_per_image_idx'
        AND actual_relation.relnamespace = table_relation.relnamespace
        AND expected_relation.relnamespace = table_relation.relnamespace
        AND table_relation.oid = 'jobs'::regclass
        AND actual_index.indisunique
        AND actual_index.indexprs IS NULL
        AND actual_index.indnkeyatts = 1
        AND actual_index.indnatts = 1
        AND actual_index.indkey::smallint[] = expected_index.indkey::smallint[]
        AND actual_index.indpred::text = expected_index.indpred::text
        AND expected_relation.relname = 'expected_jobs_one_active_per_image_idx'
    ) THEN
      RAISE EXCEPTION 'jobs_one_active_per_image_idx must exactly cover jobs.image_session_id for QUEUED and PROCESSING rows';
    END IF;
  END $$;

  ROLLBACK;
  DROP SCHEMA :"test_schema" CASCADE;
\endif
