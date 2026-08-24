import type { ImageOperationType } from "./image-operations"

export type JobStatus = "QUEUED" | "PROCESSING" | "COMPLETED" | "FAILED"

export type ActiveJobResponse = {
  id: number
  status: JobStatus
  type: ImageOperationType
  payload: Record<string, unknown>
  image_session_id: number
  [key: string]: unknown
}

export type ImageSessionResponse = {
  id: number
  original_filename: string
  original_width: number
  original_height: number
  original_format: string
  original_mime_type: string
  original_size_bytes: number
  current_width: number
  current_height: number
  current_format: string
  current_mime_type: string
  current_size_bytes: number
  revision: number
  created_at: string
  updated_at: string
  originalImageUrl: string
  currentImageUrl: string
  activeJob?: ActiveJobResponse | null
}

export type CreateJobRequest = {
  type: ImageOperationType
  imageSessionId: number
  payload: Record<string, unknown>
}

export type JobResponse = CreateJobRequest & {
  jobId: number
  maxAttempts: number
}

type ApiEnvelope<T> = {
  data: T
  message?: string
}

async function readResponse<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null) as
    | ApiEnvelope<T>
    | { message?: string }
    | null

  if (!response.ok) {
    const message = body && "message" in body
      ? body.message
      : undefined
    throw new Error(message || `Request failed with status ${response.status}`)
  }

  if (!body || !("data" in body)) {
    throw new Error("API response did not include data")
  }

  return body.data
}

export async function uploadImage(file: File): Promise<ImageSessionResponse> {
  const formData = new FormData()
  formData.append("file", file)

  const response = await fetch("/images", {
    method: "POST",
    body: formData,
  })

  return readResponse<ImageSessionResponse>(response)
}

export async function createJob(
  request: CreateJobRequest,
): Promise<JobResponse> {
  const response = await fetch("/jobs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(request),
  })

  return readResponse<JobResponse>(response)
}

export async function getImageSession(
  id: number,
  signal?: AbortSignal,
): Promise<ImageSessionResponse> {
  const response = await fetch(`/images/${id}`, { signal })
  return readResponse<ImageSessionResponse>(response)
}

export async function revertImageSession(
  id: number,
): Promise<ImageSessionResponse> {
  const response = await fetch(`/images/${id}/revert`, {
    method: "POST",
  })
  return readResponse<ImageSessionResponse>(response)
}

