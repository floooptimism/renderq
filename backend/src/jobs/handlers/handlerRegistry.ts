import { executeImageOperation } from "../../images/processing.js"
import type {
  ImageJobContext,
  JobPayload,
  JobType,
} from "../types.js"

type ImageJobHandler<T extends JobType> = (
  context: ImageJobContext<T>,
) => Promise<void>

function createHandler<T extends JobType>(type: T): ImageJobHandler<T> {
  return async (context) => {
    await executeImageOperation(type, context)
  }
}

export const jobHandlers = {
  RESIZE_IMAGE: createHandler("RESIZE_IMAGE"),
  CROP_IMAGE: createHandler("CROP_IMAGE"),
  ROTATE_IMAGE: createHandler("ROTATE_IMAGE"),
  CONVERT_IMAGE: createHandler("CONVERT_IMAGE"),
  COMPRESS_IMAGE: createHandler("COMPRESS_IMAGE"),
  BLUR_IMAGE: createHandler("BLUR_IMAGE"),
  SHARPEN_IMAGE: createHandler("SHARPEN_IMAGE"),
  GRAYSCALE_IMAGE: createHandler("GRAYSCALE_IMAGE"),
  COMPOSITE_IMAGE: createHandler("COMPOSITE_IMAGE"),
  GENERATE_THUMBNAIL: createHandler("GENERATE_THUMBNAIL"),
} satisfies { [T in JobType]: ImageJobHandler<T> }

type TransitionalJobHandler<T extends JobType> = ImageJobHandler<T>
  & ((payload: JobPayload<T>) => Promise<void>)

// Task 4 replaces the payload-only worker dispatch with ImageJobContext.
export function getHandlerForJobType<T extends JobType>(
  jobType: T,
): TransitionalJobHandler<T> {
  const handler = jobHandlers[jobType]
  if (!handler) {
    throw new Error(`No handler found for job type ${jobType}`)
  }
  return handler as TransitionalJobHandler<T>
}
