import { open } from "node:fs/promises"
import multipart, { type MultipartFile } from "@fastify/multipart"
import Fastify, {
  type FastifyInstance,
  type FastifyRequest,
} from "fastify"

import { ImageError } from "./images/errors.js"
import { CreateImageSessionSchema } from "./images/schemas.js"
import {
  createImageSession,
  getActiveImageJob,
  getImageSession,
  revertImageSession,
  toImageSessionResponse,
  type JobRow,
} from "./images/service.js"
import {
  defaultStorageRoot,
  resolveImageSessionPath,
} from "./images/utils.js"
import { CreateJobSchema } from "./jobs/schemas.js"
import type { CreateJobInput, ImageSession, JobType } from "./jobs/types.js"
import {
  enqueueJob,
  isActiveImageJobConflict,
  isMissingImageSessionError,
} from "./jobs/utils.js"

const defaultMaxUploadBytes = 10 * 1024 * 1024

type EnqueueJob = (
  input: CreateJobInput<JobType>,
) => Promise<JobRow | undefined>

export type AppDependencies = {
  createImageSession: (
    input: Parameters<typeof createImageSession>[0],
    file: MultipartFile,
    storageRoot?: string,
  ) => Promise<ImageSession>
  enqueueJob: EnqueueJob
  getActiveImageJob: typeof getActiveImageJob
  getImageSession: typeof getImageSession
  revertImageSession: typeof revertImageSession
  maxUploadBytes: number
  storageRoot: string
}

export type BuildAppOptions = Partial<AppDependencies> & {
  logger?: boolean
}

const defaultDependencies: AppDependencies = {
  createImageSession,
  enqueueJob,
  getActiveImageJob,
  getImageSession,
  revertImageSession,
  maxUploadBytes: defaultMaxUploadBytes,
  storageRoot: defaultStorageRoot,
}

function parseImageSessionId(
  request: FastifyRequest<{ Params: { id: string } }>,
): number | undefined {
  const id = Number(request.params.id)
  return Number.isSafeInteger(id) && id > 0 ? id : undefined
}

function discardFile(file: MultipartFile | undefined): void {
  file?.file.resume()
}

function isInvalidJsonBody(error: unknown): boolean {
  return typeof error === "object"
    && error !== null
    && "code" in error
    && error.code === "FST_ERR_CTP_INVALID_JSON_BODY"
}

function hasMultipartBoundary(contentType: string | undefined): boolean {
  if (!contentType?.toLowerCase().startsWith("multipart/form-data")) {
    return true
  }

  return /;\s*boundary=(?:"[^"]+"|[^;\s]+)/i.test(contentType)
}

export function buildApp(options: BuildAppOptions = {}): FastifyInstance {
  const { logger = true, ...overrides } = options
  const deps: AppDependencies = { ...defaultDependencies, ...overrides }
  const app = Fastify({ logger })

  app.register(multipart)

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ImageError) {
      return reply.status(error.statusCode).send({ message: error.message })
    }

    if (error instanceof app.multipartErrors.RequestFileTooLargeError) {
      return reply.status(413).send({
        message: "Uploaded file exceeds the maximum allowed size",
      })
    }

    const isInvalidMultipart = [
      app.multipartErrors.InvalidMultipartContentTypeError,
      app.multipartErrors.FilesLimitError,
      app.multipartErrors.FieldsLimitError,
      app.multipartErrors.PartsLimitError,
      app.multipartErrors.PrematureCloseError,
    ].some((MultipartError) => error instanceof MultipartError)

    if (isInvalidMultipart) {
      return reply.status(400).send({ message: "Image file is required" })
    }

    if (isInvalidJsonBody(error)) {
      return reply.status(400).send({ message: "Invalid JSON body" })
    }

    if (isMissingImageSessionError(error)) {
      return reply.status(404).send({ message: "Image session not found" })
    }

    if (isActiveImageJobConflict(error)) {
      return reply.status(409).send({
        message: "Image session already has an active job",
      })
    }

    request.log.error(error)
    return reply.status(500).send({ message: "Internal server error" })
  })

  app.post("/images", async (request, reply) => {
    if (!hasMultipartBoundary(request.headers["content-type"])) {
      return reply.status(400).send({ message: "Invalid multipart body" })
    }

    const file = await request.file({
      limits: {
        files: 1,
        fileSize: deps.maxUploadBytes,
      },
    })

    if (!file) {
      return reply.status(400).send({ message: "Image file is required" })
    }

    const input = CreateImageSessionSchema.safeParse({
      filename: file.filename,
      contentType: file.mimetype,
    })

    if (!input.success) {
      discardFile(file)
      return reply.status(415).send({
        message: "Unsupported file type. Upload JPEG, PNG, WebP, AVIF, TIFF, or GIF.",
      })
    }

    const session = await deps.createImageSession(
      input.data,
      file,
      deps.storageRoot,
    )

    return reply.status(201).send({
      message: "Image session created successfully",
      data: toImageSessionResponse(session),
    })
  })

  app.get<{ Params: { id: string } }>("/images/:id", async (request, reply) => {
    const id = parseImageSessionId(request)
    if (!id) {
      return reply.status(400).send({ message: "Invalid image session ID" })
    }

    const session = await deps.getImageSession(id)
    if (!session) {
      return reply.status(404).send({ message: "Image session not found" })
    }

    const activeJob = await deps.getActiveImageJob(id)
    return reply.send({
      message: "Image session retrieved successfully",
      data: {
        ...toImageSessionResponse(session),
        activeJob: activeJob ?? null,
      },
    })
  })

  app.get<{ Params: { id: string } }>(
    "/images/:id/original",
    async (request, reply) => {
      const id = parseImageSessionId(request)
      if (!id) {
        return reply.status(400).send({ message: "Invalid image session ID" })
      }

      const session = await deps.getImageSession(id)
      if (!session) {
        return reply.status(404).send({ message: "Image session not found" })
      }

      const originalPath = resolveImageSessionPath(
        session,
        "original",
        deps.storageRoot,
      )
      const originalFile = await open(originalPath, "r")

      return reply
        .type(session.original_mime_type)
        .send(originalFile.createReadStream())
    },
  )

  app.get<{ Params: { id: string } }>(
    "/images/:id/current",
    async (request, reply) => {
      const id = parseImageSessionId(request)
      if (!id) {
        return reply.status(400).send({ message: "Invalid image session ID" })
      }

      const session = await deps.getImageSession(id)
      if (!session) {
        return reply.status(404).send({ message: "Image session not found" })
      }

      const currentPath = resolveImageSessionPath(
        session,
        "current",
        deps.storageRoot,
      )
      const currentFile = await open(currentPath, "r")

      return reply
        .type(session.current_mime_type)
        .send(currentFile.createReadStream())
    },
  )

  app.post<{ Params: { id: string } }>(
    "/images/:id/revert",
    async (request, reply) => {
      const id = parseImageSessionId(request)
      if (!id) {
        return reply.status(400).send({ message: "Invalid image session ID" })
      }

      const session = await deps.getImageSession(id)
      if (!session) {
        return reply.status(404).send({ message: "Image session not found" })
      }

      const activeJob = await deps.getActiveImageJob(id)
      if (activeJob) {
        return reply.status(409).send({
          message: "Image session already has an active job",
        })
      }

      const reverted = await deps.revertImageSession(id, deps.storageRoot)
      if (!reverted) {
        return reply.status(404).send({ message: "Image session not found" })
      }

      return reply.send({
        message: "Image session reverted successfully",
        data: toImageSessionResponse(reverted),
      })
    },
  )

  app.post("/jobs", async (request, reply) => {
    const input = CreateJobSchema.safeParse(request.body)
    if (!input.success) {
      return reply.status(400).send({ message: "Invalid job data" })
    }

    const job = await deps.enqueueJob(input.data)
    if (!job) {
      throw new Error("Job insert returned no row")
    }

    return reply.status(202).send({
      message: "Job created successfully",
      data: { ...input.data, jobId: job.id },
    })
  })

  return app
}
