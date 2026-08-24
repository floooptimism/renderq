import type { ImageSessionResponse, JobStatus } from "./api"
import type { OperationField } from "./image-operations"

export type UploadState = "idle" | "uploading" | "ready" | "error"
export type PreviewMode = "original" | "current"

type RevisionedImageSession = {
  id: number
  revision: number
}

export type PollableImageSession = RevisionedImageSession & {
  currentImageUrl: string
  activeJob?: { status: JobStatus } | null
}

export function currentImageUrl(session: RevisionedImageSession): string {
  return `/images/${session.id}/current?revision=${session.revision}`
}

export function previewImageUrl(
  session: Pick<PollableImageSession, "currentImageUrl"> & { originalImageUrl: string },
  mode: PreviewMode,
): string {
  return mode === "original" ? session.originalImageUrl : session.currentImageUrl
}

export function buildOperationPayload(
  formData: FormData,
  fields: readonly OperationField[],
): Record<string, unknown> {
  const payload: Record<string, unknown> = {}

  for (const field of fields) {
    const value = formData.get(field.name)
    if (typeof value !== "string" || value.trim() === "") continue

    payload[field.name] = field.type === "number" || field.type === "range"
      ? Number(value)
      : value.trim()
  }

  return payload
}

export function isActiveJobStatus(
  status: JobStatus | null | undefined,
): status is "QUEUED" | "PROCESSING" {
  return status === "QUEUED" || status === "PROCESSING"
}

export function jobStatusFromSession(
  submittedRevision: number,
  session: PollableImageSession,
): JobStatus {
  if (session.activeJob) return session.activeJob.status
  return session.revision > submittedRevision ? "COMPLETED" : "FAILED"
}

export function imageSelectionDisabled(
  uploadState: UploadState,
  isSubmitting: boolean,
): boolean {
  return uploadState === "uploading" || isSubmitting
}

export function createRequestGenerationGuard() {
  let generation = 0

  return {
    current: () => generation,
    advance: () => {
      generation += 1
      return generation
    },
    isCurrent: (candidate: number) => candidate === generation,
  }
}

function waitForPoll(intervalMs: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason)
      return
    }

    const onAbort = () => {
      globalThis.clearTimeout(timeoutId)
      reject(signal?.reason)
    }
    const timeoutId = globalThis.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort)
      resolve()
    }, intervalMs)
    signal?.addEventListener("abort", onAbort, { once: true })
  })
}

export async function pollImageSessionUntilIdle<T extends PollableImageSession>({
  id,
  readSession,
  onUpdate,
  intervalMs = 1_000,
  signal,
}: {
  id: number
  readSession: (id: number, signal?: AbortSignal) => Promise<T>
  onUpdate: (session: T) => void
  intervalMs?: number
  signal?: AbortSignal
}): Promise<T> {
  while (true) {
    await waitForPoll(intervalMs, signal)
    const session = await readSession(id, signal)
    signal?.throwIfAborted()
    onUpdate(session)

    if (!isActiveJobStatus(session.activeJob?.status)) return session
  }
}

export function formatByteSavings(
  originalBytes: number,
  currentBytes: number,
): string {
  if (originalBytes <= 0) return "0% change"
  const delta = currentBytes - originalBytes
  const percent = Math.round((Math.abs(delta) / originalBytes) * 100)
  if (delta < 0) return `↓ ${percent}% smaller`
  if (delta > 0) return `↑ ${percent}% larger`
  return "0% change"
}

export function downloadFilename(
  originalFilename: string,
  revision: number,
  currentFormat: string,
): string {
  const basename = originalFilename.replace(/\.[^/.]+$/, "") || "image"
  return `${basename}-r${revision}.${currentFormat.toLowerCase()}`
}

export function resolveDynamicFieldDefaults(
  fields: readonly OperationField[],
  session: ImageSessionResponse | null,
): OperationField[] {
  if (!session) return [...fields]
  return fields.map((field) => {
    if (
      field.name === "width"
      && (field.defaultValue === undefined || typeof field.defaultValue === "number")
    ) {
      return {
        ...field,
        defaultValue: session.current_width,
        placeholder: `${session.current_width}`,
      }
    }
    if (
      field.name === "height"
      && (field.defaultValue === undefined || typeof field.defaultValue === "number")
    ) {
      return {
        ...field,
        defaultValue: session.current_height,
        placeholder: `${session.current_height}`,
      }
    }
    return field
  })
}

export function formatComparisonSummary({
  origWidth,
  origHeight,
  origBytes,
  origFormat,
  currWidth,
  currHeight,
  currBytes,
  currFormat,
  revision,
}: {
  origWidth: number
  origHeight: number
  origBytes: number
  origFormat: string
  currWidth: number
  currHeight: number
  currBytes: number
  currFormat: string
  revision: number
}): string {
  const origMB = (origBytes / 1024 / 1024).toFixed(2)
  const currMB = (currBytes / 1024 / 1024).toFixed(2)
  if (revision === 0) {
    return `${origWidth} × ${origHeight} px · ${origMB} MB ${origFormat.toUpperCase()}`
  }
  return `Original: ${origWidth} × ${origHeight} (${origMB} MB ${origFormat.toUpperCase()}) ➔ Current: ${currWidth} × ${currHeight} (${currMB} MB ${currFormat.toUpperCase()})`
}

export function isImageFile(file: File | undefined | null): file is File {
  return Boolean(file && file.type.startsWith("image/"))
}

