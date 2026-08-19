import type { JobStatus } from "./api"
import type { OperationField } from "./image-operations"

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
  readSession: (id: number) => Promise<T>
  onUpdate: (session: T) => void
  intervalMs?: number
  signal?: AbortSignal
}): Promise<T> {
  while (true) {
    await waitForPoll(intervalMs, signal)
    const session = await readSession(id)
    signal?.throwIfAborted()
    onUpdate(session)

    if (!isActiveJobStatus(session.activeJob?.status)) return session
  }
}
