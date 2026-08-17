import type { JobPayload, JobType } from "../types.js";

export const jobHandlers: Record<JobType, (payload: JobPayload<JobType>) => Promise<void>> = {
  RESIZE_IMAGE: async (payload) => {
    // Implement the logic to resize the image based on the payload
    console.log("Resizing image with payload:", payload);
  },
  CROP_IMAGE: async (payload) => {
    console.log("Cropping image with payload:", payload);
  },
  ROTATE_IMAGE: async (payload) => {
    console.log("Rotating image with payload:", payload);
  },
  CONVERT_IMAGE: async (payload) => {
    console.log("Converting image with payload:", payload);
  },
  COMPRESS_IMAGE: async (payload) => {
    console.log("Compressing image with payload:", payload);
  },
  BLUR_IMAGE: async (payload) => {
    console.log("Creating thumbnail with payload:", payload);
  },
  SHARPEN_IMAGE: async (payload) => {
    console.log("Watermarking image with payload:", payload);
  },
  GRAYSCALE_IMAGE: async (payload) => {
    console.log("Generating preview with payload:", payload);
  },
  COMPOSITE_IMAGE: async (payload) => {
    console.log("Extracting metadata with payload:", payload);
  },
  GENERATE_THUMBNAIL: async (payload) => {
    console.log("Upscaling image with payload:", payload);
  }
};

export function getHandlerForJobType<T extends JobType>(jobType: T): (payload: JobPayload<T>) => Promise<void> {
  const handler = jobHandlers[jobType];
  if (!handler) {
    throw new Error(`No handler found for job type ${jobType}`);
  }
  return handler as (payload: JobPayload<T>) => Promise<void>;
}