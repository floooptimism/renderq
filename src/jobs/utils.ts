import { JobType, type CreateJobInput, type JobPayload } from "./types.js";

function createJob<T extends JobType>(
  type: T,
  payload: JobPayload<T>,
): CreateJobInput<T> {
  return { type, maxAttempts: 3, payload };
}

export const createResizeImageJob = (
  payload: JobPayload<typeof JobType.RESIZE_IMAGE>,
) => createJob(JobType.RESIZE_IMAGE, payload);

export const createCropImageJob = (
  payload: JobPayload<typeof JobType.CROP_IMAGE>,
) => createJob(JobType.CROP_IMAGE, payload);

export const createRotateImageJob = (
  payload: JobPayload<typeof JobType.ROTATE_IMAGE>,
) => createJob(JobType.ROTATE_IMAGE, payload);

export const createConvertImageJob = (
  payload: JobPayload<typeof JobType.CONVERT_IMAGE>,
) => createJob(JobType.CONVERT_IMAGE, payload);

export const createCompressImageJob = (
  payload: JobPayload<typeof JobType.COMPRESS_IMAGE>,
) => createJob(JobType.COMPRESS_IMAGE, payload);

export const createBlurImageJob = (
  payload: JobPayload<typeof JobType.BLUR_IMAGE>,
) => createJob(JobType.BLUR_IMAGE, payload);

export const createSharpenImageJob = (
  payload: JobPayload<typeof JobType.SHARPEN_IMAGE>,
) => createJob(JobType.SHARPEN_IMAGE, payload);

export const createGrayscaleImageJob = (
  payload: JobPayload<typeof JobType.GRAYSCALE_IMAGE>,
) => createJob(JobType.GRAYSCALE_IMAGE, payload);

export const createCompositeImageJob = (
  payload: JobPayload<typeof JobType.COMPOSITE_IMAGE>,
) => createJob(JobType.COMPOSITE_IMAGE, payload);

export const createGenerateThumbnailJob = (
  payload: JobPayload<typeof JobType.GENERATE_THUMBNAIL>,
) => createJob(JobType.GENERATE_THUMBNAIL, payload);
