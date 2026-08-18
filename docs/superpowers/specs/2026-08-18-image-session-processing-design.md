# Image Session Processing Design

## Goal

Turn the image editor into an end-to-end local image-processing workflow: an uploaded image creates a session, a queued operation mutates only that session's current copy, and the frontend refreshes the rendered result when the job completes.

## Scope

- Implement every current `JobType` as a real Sharp operation.
- Treat `jobs.image_session_id` as the only target-image identifier.
- Keep the original upload immutable and replace/update only the session's current copy.
- Add image-session read and current-file endpoints for the frontend.
- Make upload and job validation errors explicit client responses.
- Cover the workflow with storage, job, and HTTP integration tests.

## Data Flow

1. The frontend uploads a multipart image to `POST /images`.
2. The backend validates the upload, stores `original.<ext>` and `current.<ext>` in a UUID directory, extracts metadata with Sharp, and inserts `image_sessions`.
3. The frontend stores the returned image session ID and submits an operation plus `imageSessionId` to `POST /jobs`.
4. The worker claims the job, loads its image session using the foreign key, and calls the matching handler with a typed execution context.
5. The handler reads the session's `current_path`, applies its Sharp operation, writes a temporary output, atomically replaces the current file, then updates the current metadata and increments `revision`.
6. The frontend polls `GET /images/:id`, detects a completed job or revision change, and renders `GET /images/:id/current?revision=<revision>`.

## API Contract

### `POST /images`

Creates a session from one multipart file. It returns `201` with the image-session record and a public `currentImageUrl` generated from the session ID and revision.

Known user errors return `400` for invalid multipart metadata/corrupt image bytes, `413` for an exceeded file limit, and `415` for an unsupported image format or MIME mismatch. Internal filesystem and database failures are logged and return `500` without serializing raw errors.

### `GET /images/:id`

Returns the session metadata, the revisioned current-image URL, and the single queued or processing job when one exists. Missing sessions return `404`.

### `GET /images/:id/current`

Streams the file represented by `current_path` with its stored current MIME type. The filesystem path remains private; clients never receive it.

### `POST /jobs`

Accepts `{ type, imageSessionId, payload }`. Target-image fields are removed from payloads. A missing session returns `404`; a queued or processing job for the same session returns `409`; other invalid job input returns `400`.

## Job Execution

Handlers receive `ImageJobContext<T>`:

```ts
type ImageJobContext<T extends JobType> = {
  imageSession: ImageSession
  payload: JobPayload<T>
  storageRoot: string
}
```

The handler registry supports resize, crop, rotate, convert, compress, blur, sharpen, grayscale, composite, and thumbnail generation. `COMPOSITE_IMAGE` uses `overlayImageSessionId`; it loads that other session's current image as the overlay. All handlers update the target session's current file only.

Each operation writes to a temporary output inside the target session's UUID directory, verifies Sharp metadata, atomically replaces the current file, then persists dimensions, format, MIME type, size, revision, and `updated_at`. If a conversion changes format, the current path is changed to `current.<extension>` after the temporary output is complete.

## Format and Validation Rules

- Supported external formats are JPEG, PNG, WebP, AVIF, TIFF, and GIF.
- Sharp reports AVIF input as `heif`; detect AVIF using its media/compression metadata and preserve the public MIME as `image/avif`.
- Multipart streams are always consumed or destroyed. Truncated uploads are rejected and their session directory is removed.
- Image paths are validated as session-owned relative paths and resolved beneath the configured image storage root.

## Migration Strategy

The existing migration is safe only on an empty `jobs` table. For a populated database, add `image_session_id` as nullable, backfill it only if a valid image-session mapping exists, and only then enforce `NOT NULL` and the foreign key. This project has no reliable historical mapping from the old `payload.imageId` to `image_sessions`, so a populated production database must either provide a one-time mapping or explicitly archive/delete legacy jobs before applying the final constraint.

## Frontend Behavior

The existing AI-generated Chakra UI editor remains the visual shell. Selecting a file uploads it immediately and replaces the local preview with the revisioned backend image. Form fields create the selected operation payload; Queue Job submits it for the active image session. While a job is queued or processing, the interface disables duplicate submissions and displays its status. Polling stops when there is no active job; a revision change reloads the canvas image.

## Testing

- Unit tests cover operation helpers, AVIF detection, metadata updates, and cleanup on failed writes.
- Fastify integration tests cover valid uploads, corrupt/unsupported/truncated files, known error statuses, session reads, current image streaming, missing sessions, and duplicate active jobs.
- Worker tests cover loading the session by `image_session_id`, executing every operation, preserving the original file, and incrementing revision.
- Frontend tests cover upload state, job submission payloads, polling completion, and revisioned image URLs.
