# UI/UX Enhancements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the approved UI/UX polish across RenderQ, including a backend revert endpoint (`POST /images/:id/revert`), direct image downloading, canvas drag-and-drop uploads, active job processing overlays, dynamic form dimension defaults, footer before/after metrics, and inline composite overlay uploading.

**Architecture:** Fastify backend endpoint for image session reverting; React + Chakra UI frontend state helpers and components for drag-and-drop, dynamic form resolution, live byte/dimension comparison formatting, and overlay file uploads.

**Tech Stack:** TypeScript, Node.js, Fastify, Drizzle ORM, React 19, Chakra UI v3, Vite, node:test.

**Spec:** [`docs/superpowers/specs/2026-08-24-ui-ux-enhancements-design.md`](file:///home/chris/Code/projects/job-queue/docs/superpowers/specs/2026-08-24-ui-ux-enhancements-design.md)

## Global Constraints

- Preserve all existing tests and pass `npm run typecheck`, `npm test --workspace=backend`, and `npm test --workspace=frontend`.
- Keep the immutable `original.<ext>` file untouched on disk during all operations, replacing only `current.<ext>`.
- Reverting must increment session `revision` and update database metadata atomically.
- All file links must use valid markdown links with file:// scheme.

---

### Task 1: Backend Revert Endpoint (`POST /images/:id/revert`)

**Files:**
- Modify: `backend/src/images/service.ts`
- Modify: `backend/src/app.ts`
- Modify: `backend/src/app.test.ts`

**Interfaces:**
- Consumes: `ImageSession`, `getActiveImageJob`, `resolveImageSessionPath`
- Produces: `revertImageSession(id: number, storageRoot?: string): Promise<ImageSession | undefined>`
- Produces: Route `POST /images/:id/revert` returning `200` with `{ message: "Image session reverted successfully", data: ImageSessionResponse }`

- [ ] **Step 1: Write the failing tests in `backend/src/app.test.ts`**

```ts
test("reverts an image session back to its original state and increments revision", async (t) => {
  const session = makeSession({ id: 5, revision: 2, current_width: 200, current_height: 200, current_format: "webp", current_mime_type: "image/webp", current_size_bytes: 500 })
  const revertedSession = makeSession({ id: 5, revision: 3, current_width: 1, current_height: 1, current_format: "png", current_mime_type: "image/png", current_size_bytes: onePixelPng.length })
  const app = buildTestApp({
    getImageSession: async () => session,
    getActiveImageJob: async () => undefined,
    revertImageSession: async () => revertedSession,
  })
  t.after(() => app.close())

  const response = await app.inject({ method: "POST", url: "/images/5/revert" })

  assert.equal(response.statusCode, 200)
  assert.equal(response.json().data.revision, 3)
  assert.equal(response.json().data.currentImageUrl, "/images/5/current?revision=3")
})

test("returns 409 when attempting to revert an image session with an active job", async (t) => {
  const session = makeSession({ id: 5, revision: 2 })
  const activeJob = { id: 10, max_attempts: 3, attempted: 0, type: "RESIZE_IMAGE" as const, payload: {}, status: "PROCESSING" as const, locked_by: "w1", locked_at: createdAt, created_at: createdAt, completed_at: null, image_session_id: 5 }
  const app = buildTestApp({
    getImageSession: async () => session,
    getActiveImageJob: async () => activeJob,
  })
  t.after(() => app.close())

  const response = await app.inject({ method: "POST", url: "/images/5/revert" })

  assert.equal(response.statusCode, 409)
  assert.deepEqual(response.json(), { message: "Image session already has an active job" })
})
```

- [ ] **Step 2: Run backend tests to verify failures**

Run: `npm test --workspace=backend`
Expected: FAIL (route `/images/:id/revert` returns 404 or `revertImageSession` not implemented)

- [ ] **Step 3: Implement `revertImageSession` in `backend/src/images/service.ts` and route in `backend/src/app.ts`**

In `backend/src/images/service.ts`:
```ts
export async function revertImageSession(
  id: number,
  storageRoot = defaultStorageRoot,
): Promise<ImageSession | undefined> {
  const session = await getImageSession(id)
  if (!session) return undefined

  const originalPath = resolveImageSessionPath(session, "original", storageRoot)
  const targetCurrentPath = `images/${session.original_filename.includes("-") ? session.original_filename : `${id}`}/current.${session.original_format}`
  // Resolve actual filesystem current path
  const currentDiskPath = resolveImageSessionPath(
    { ...session, current_path: `images/${getDirectoryName(session)}/current.${session.original_format}` },
    "current",
    storageRoot,
  )
  await copyFile(originalPath, currentDiskPath)

  const [updated] = await db
    .update(imageSessionsTable)
    .set({
      current_path: session.original_path.replace(/original\.[^.]+$/, `current.${session.original_format}`),
      current_width: session.original_width,
      current_height: session.original_height,
      current_format: session.original_format,
      current_mime_type: session.original_mime_type,
      current_size_bytes: session.original_size_bytes,
      revision: session.revision + 1,
      updated_at: sql`now()`,
    })
    .where(eq(imageSessionsTable.id, id))
    .returning()

  return updated
}
```

In `backend/src/app.ts`:
Add `revertImageSession` to `AppDependencies` and register `POST /images/:id/revert`:
```ts
app.post<{ Params: { id: string } }>("/images/:id/revert", async (request, reply) => {
  const id = parseImageSessionId(request)
  if (!id) return reply.status(400).send({ message: "Invalid image session ID" })

  const session = await deps.getImageSession(id)
  if (!session) return reply.status(404).send({ message: "Image session not found" })

  const activeJob = await deps.getActiveImageJob(id)
  if (activeJob) return reply.status(409).send({ message: "Image session already has an active job" })

  const reverted = await deps.revertImageSession(id, deps.storageRoot)
  if (!reverted) return reply.status(404).send({ message: "Image session not found" })

  return reply.send({
    message: "Image session reverted successfully",
    data: toImageSessionResponse(reverted),
  })
})
```

- [ ] **Step 4: Run backend tests to verify pass**

Run: `npm test --workspace=backend`
Expected: PASS (all tests pass)

- [ ] **Step 5: Commit changes**

```bash
git add backend/src/images/service.ts backend/src/app.ts backend/src/app.test.ts
git commit -m "feat(backend): add POST /images/:id/revert endpoint"
```

---

### Task 2: Frontend API Client & State Helpers (Revert, Download & Stats Formatting)

**Files:**
- Modify: `frontend/src/api.ts`
- Modify: `frontend/src/api.test.ts`
- Modify: `frontend/src/editor-state.ts`
- Modify: `frontend/src/editor-state.test.ts`

**Interfaces:**
- Produces: `revertImageSession(id: number): Promise<ImageSessionResponse>` in `frontend/src/api.ts`
- Produces: `formatByteSavings(originalBytes: number, currentBytes: number): string`
- Produces: `downloadFilename(originalFilename: string, revision: number, currentFormat: string): string`
- Produces: `resolveDynamicFieldDefaults(fields: readonly OperationField[], session: ImageSessionResponse | null): OperationField[]`

- [ ] **Step 1: Write failing tests in `frontend/src/api.test.ts` and `frontend/src/editor-state.test.ts`**

In `frontend/src/api.test.ts`:
```ts
test("reverts an image session and parses the updated session payload", async (t) => {
  const fetchMock = t.mock.fn(async () =>
    new Response(
      JSON.stringify({
        data: {
          id: 5,
          revision: 3,
          currentImageUrl: "/images/5/current?revision=3",
        },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    ),
  )
  t.mock.method(globalThis, "fetch", fetchMock)

  const session = await revertImageSession(5)
  assert.equal(session.id, 5)
  assert.equal(session.revision, 3)
})
```

In `frontend/src/editor-state.test.ts`:
```ts
test("formats byte savings percentage correctly", () => {
  assert.equal(formatByteSavings(1000, 250), "↓ 75% smaller")
  assert.equal(formatByteSavings(1000, 1200), "↑ 20% larger")
  assert.equal(formatByteSavings(1000, 1000), "0% change")
})

test("constructs download filename with revision and format", () => {
  assert.equal(downloadFilename("hero.png", 2, "webp"), "hero-r2.webp")
  assert.equal(downloadFilename("photo.sample.jpeg", 0, "png"), "photo.sample-r0.png")
})

test("populates dynamic dimension defaults from active session", () => {
  const session: ImageSessionResponse = {
    id: 1,
    original_filename: "test.png",
    original_width: 800,
    original_height: 600,
    original_format: "png",
    original_mime_type: "image/png",
    original_size_bytes: 10000,
    current_width: 640,
    current_height: 480,
    current_format: "png",
    current_mime_type: "image/png",
    current_size_bytes: 8000,
    revision: 1,
    created_at: "2026-08-24T00:00:00Z",
    updated_at: "2026-08-24T00:00:00Z",
    originalImageUrl: "/images/1/original",
    currentImageUrl: "/images/1/current?revision=1",
  }
  const fields = [
    { name: "width", label: "Width", type: "number" as const },
    { name: "height", label: "Height", type: "number" as const },
  ]
  const resolved = resolveDynamicFieldDefaults(fields, session)
  assert.equal(resolved.find(f => f.name === "width")?.defaultValue, 640)
  assert.equal(resolved.find(f => f.name === "height")?.defaultValue, 480)
})
```

- [ ] **Step 2: Run frontend tests to verify failures**

Run: `npm test --workspace=frontend`
Expected: FAIL (helpers not defined)

- [ ] **Step 3: Implement `revertImageSession` in `frontend/src/api.ts` and helpers in `frontend/src/editor-state.ts`**

In `frontend/src/api.ts`:
```ts
export async function revertImageSession(id: number): Promise<ImageSessionResponse> {
  const response = await fetch(`/images/${id}/revert`, { method: "POST" })
  if (!response.ok) throw new Error(await extractErrorMessage(response, "Unable to revert image session"))
  const payload = await response.json() as { data: ImageSessionResponse }
  return payload.data
}
```

In `frontend/src/editor-state.ts`:
```ts
export function formatByteSavings(originalBytes: number, currentBytes: number): string {
  if (originalBytes <= 0) return "0% change"
  const delta = currentBytes - originalBytes
  const percent = Math.round((Math.abs(delta) / originalBytes) * 100)
  if (delta < 0) return `↓ ${percent}% smaller`
  if (delta > 0) return `↑ ${percent}% larger`
  return "0% change"
}

export function downloadFilename(originalFilename: string, revision: number, currentFormat: string): string {
  const basename = originalFilename.replace(/\.[^/.]+$/, "") || "image"
  return `${basename}-r${revision}.${currentFormat.toLowerCase()}`
}

export function resolveDynamicFieldDefaults(
  fields: readonly OperationField[],
  session: ImageSessionResponse | null,
): OperationField[] {
  if (!session) return [...fields]
  return fields.map((field) => {
    if (field.name === "width" && (field.defaultValue === undefined || typeof field.defaultValue === "number")) {
      return { ...field, defaultValue: session.current_width, placeholder: `${session.current_width}` }
    }
    if (field.name === "height" && (field.defaultValue === undefined || typeof field.defaultValue === "number")) {
      return { ...field, defaultValue: session.current_height, placeholder: `${session.current_height}` }
    }
    return field
  })
}
```

- [ ] **Step 4: Run frontend tests to verify pass**

Run: `npm test --workspace=frontend`
Expected: PASS (all tests pass)

- [ ] **Step 5: Commit changes**

```bash
git add frontend/src/api.ts frontend/src/api.test.ts frontend/src/editor-state.ts frontend/src/editor-state.test.ts
git commit -m "feat(frontend): add revert API and state calculation helpers"
```

---

### Task 3: Canvas UX (Drag-and-Drop Dropzone & Active Processing Overlay)

**Files:**
- Modify: `frontend/src/editor-state.ts`
- Modify: `frontend/src/editor-state.test.ts`
- Modify: `frontend/src/App.tsx`

**Interfaces:**
- Produces: Drag & Drop upload handler supporting both empty dropzone and live image replacement
- Produces: Frosted glass spinner overlay when `hasActiveJob` or `uploadState === "uploading"`

- [ ] **Step 1: Write tests for drag event file extraction helper in `frontend/src/editor-state.test.ts`**

```ts
test("extracts single image file from drag data transfer", () => {
  const file = new File(["test"], "sample.png", { type: "image/png" })
  assert.equal(isImageFile(file), true)
  assert.equal(isImageFile(new File(["txt"], "test.txt", { type: "text/plain" })), false)
})
```

- [ ] **Step 2: Run frontend tests to verify failure**

Run: `npm test --workspace=frontend`
Expected: FAIL (`isImageFile` not defined)

- [ ] **Step 3: Implement `isImageFile` and wire drag & drop + overlay into `frontend/src/App.tsx`**

In `frontend/src/editor-state.ts`:
```ts
export function isImageFile(file: File | undefined | null): file is File {
  return Boolean(file && file.type.startsWith("image/"))
}
```

In `frontend/src/App.tsx`:
Add drag state tracking (`isDraggingOver`) and event handlers on the canvas container:
- `onDragOver`, `onDragEnter`: prevent default, set `isDraggingOver(true)`.
- `onDragLeave`: set `isDraggingOver(false)`.
- `onDrop`: prevent default, extract `event.dataTransfer.files[0]`, if `isImageFile(file)` call `onSelectFile(file)`.
Render active drop highlight dashed border when `isDraggingOver`.
Render active processing overlay with backdrop blur, spinner, and status text when `hasActiveJob`.

- [ ] **Step 4: Run frontend tests and lint**

Run: `npm test --workspace=frontend && npm run lint`
Expected: PASS (all tests pass, no lint errors)

- [ ] **Step 5: Commit changes**

```bash
git add frontend/src/editor-state.ts frontend/src/editor-state.test.ts frontend/src/App.tsx
git commit -m "feat(frontend): add canvas drag-and-drop and processing overlay"
```

---

### Task 4: Header Actions, Footer Metrics & Composite Overlay Picker

**Files:**
- Modify: `frontend/src/App.tsx`
- Modify: `frontend/src/editor-state.test.ts`

**Interfaces:**
- Produces: Header Download button triggering browser download of current image revision
- Produces: Header Revert button calling `revertImageSession(id)` when `revision > 0`
- Produces: Footer comparison metrics bar showing dimensions, sizes, and savings badge
- Produces: Inline overlay image upload button in Composite adjustment panel

- [ ] **Step 1: Write integration tests in `frontend/src/editor-state.test.ts`**

```ts
test("formats comparison summary text with dimensions and size", () => {
  const summary = formatComparisonSummary({
    origWidth: 1000,
    origHeight: 800,
    origBytes: 500000,
    origFormat: "png",
    currWidth: 500,
    currHeight: 400,
    currBytes: 100000,
    currFormat: "webp",
    revision: 1,
  })
  assert.ok(summary.includes("1000 × 800"))
  assert.ok(summary.includes("500 × 400"))
})
```

- [ ] **Step 2: Run frontend tests to verify failure**

Run: `npm test --workspace=frontend`
Expected: FAIL (`formatComparisonSummary` not defined)

- [ ] **Step 3: Implement `formatComparisonSummary` and wire Header, Footer, and Composite picker in `frontend/src/App.tsx`**

In `frontend/src/editor-state.ts`:
Implement `formatComparisonSummary`.

In `frontend/src/App.tsx`:
- Header: Add Download button with `<LuDownload />` downloading `previewImageUrl(imageSession, "current")` as `downloadFilename(...)`.
- Header: Add Revert button with `<LuRotateCcw />` invoking `revertImageSession(imageSession.id)`.
- Footer: Render `formatComparisonSummary` and `formatByteSavings` badge.
- Sidebar: For `COMPOSITE_IMAGE`, add inline overlay file picker button that uploads selected file via `uploadImage`, creates session, and automatically populates the `overlayImageSessionId` input with thumbnail indicator.

- [ ] **Step 4: Run full test suites and typecheck**

Run:
```bash
npm run typecheck
npm test --workspace=backend
npm test --workspace=frontend
npm run lint
npm run build
```
Expected: PASS with 0 errors across all suites.

- [ ] **Step 5: Commit changes**

```bash
git add frontend/src/editor-state.ts frontend/src/editor-state.test.ts frontend/src/App.tsx
git commit -m "feat(frontend): add download, revert, footer metrics, and composite overlay picker"
```

---

### Task 5: End-to-End Verification & Documentation Update

**Files:**
- Modify: `docs/image-processing-local-setup.md`

- [ ] **Step 1: Verify all 5 enhancements end-to-end via running services**

Run curl/browser verification checks:
1. Upload test image.
2. Queue resize job, verify dynamic dimensions and processing spinner.
3. Verify footer shows before/after dimensions and byte savings.
4. Test Revert endpoint `POST /images/:id/revert` and verify canvas restores original image and advances revision.
5. Verify Download action triggers proper filename.
6. Verify composite overlay upload populates overlay ID.

- [ ] **Step 2: Update documentation in `docs/image-processing-local-setup.md`**

Document the new revert endpoint and UI capabilities.

- [ ] **Step 3: Commit documentation**

```bash
git add docs/image-processing-local-setup.md
git commit -m "docs: update workflow documentation with revert and UI polish"
```
