import type { JobStatus } from "./api"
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
