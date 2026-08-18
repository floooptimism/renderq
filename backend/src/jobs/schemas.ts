import { z } from "zod";
import { JobType } from "./types.js";

const ImagePayloadSchema = z.object({}).strict();
const ResizeFitSchema = z.enum(["cover", "contain", "fill", "inside", "outside"]);
const OutputFormatSchema = z.enum(["jpeg", "png", "webp", "avif", "tiff", "gif"]);
const QualitySchema = z.number().int().min(1).max(100);
const BlendSchema = z.enum([
  "clear", "source", "over", "in", "out", "atop", "dest", "dest-over",
  "dest-in", "dest-out", "dest-atop", "xor", "add", "saturate",
  "multiply", "screen", "overlay", "darken", "lighten", "colour-dodge",
  "color-dodge", "colour-burn", "color-burn", "hard-light", "soft-light",
  "difference", "exclusion",
]);

export const ResizeImagePayloadSchema = ImagePayloadSchema.extend({
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  fit: ResizeFitSchema.optional(),
}).refine(({ width, height }) => width !== undefined || height !== undefined, {
  message: "At least one of width or height is required",
});

export const CropImagePayloadSchema = ImagePayloadSchema.extend({
  left: z.number().int().nonnegative(),
  top: z.number().int().nonnegative(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});

export const RotateImagePayloadSchema = ImagePayloadSchema.extend({
  angle: z.number(),
  background: z.string().min(1).optional(),
});

export const ConvertImagePayloadSchema = ImagePayloadSchema.extend({
  format: OutputFormatSchema,
  quality: QualitySchema.optional(),
});

export const CompressImagePayloadSchema = ImagePayloadSchema.extend({
  quality: QualitySchema,
});

export const BlurImagePayloadSchema = ImagePayloadSchema.extend({
  sigma: z.number().min(0.3).max(1000).optional(),
});

export const SharpenImagePayloadSchema = ImagePayloadSchema.extend({
  sigma: z.number().min(0.000001).max(10).optional(),
});

export const GrayscaleImagePayloadSchema = ImagePayloadSchema;

export const CompositeImagePayloadSchema = ImagePayloadSchema.extend({
  overlayImageSessionId: z.number().int().positive(),
  top: z.number().int().nonnegative().optional(),
  left: z.number().int().nonnegative().optional(),
  gravity: z.string().min(1).optional(),
  blend: BlendSchema.optional(),
});

export const GenerateThumbnailPayloadSchema = ImagePayloadSchema.extend({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  fit: z.enum(["cover", "contain", "inside"]).optional(),
  format: z.enum(["jpeg", "png", "webp", "avif"]).optional(),
  quality: QualitySchema.optional(),
});

export const JobPayloadSchemaMap = {
  [JobType.RESIZE_IMAGE]: ResizeImagePayloadSchema,
  [JobType.CROP_IMAGE]: CropImagePayloadSchema,
  [JobType.ROTATE_IMAGE]: RotateImagePayloadSchema,
  [JobType.CONVERT_IMAGE]: ConvertImagePayloadSchema,
  [JobType.COMPRESS_IMAGE]: CompressImagePayloadSchema,
  [JobType.BLUR_IMAGE]: BlurImagePayloadSchema,
  [JobType.SHARPEN_IMAGE]: SharpenImagePayloadSchema,
  [JobType.GRAYSCALE_IMAGE]: GrayscaleImagePayloadSchema,
  [JobType.COMPOSITE_IMAGE]: CompositeImagePayloadSchema,
  [JobType.GENERATE_THUMBNAIL]: GenerateThumbnailPayloadSchema,
};

const createJobVariant = <T extends JobType>(
  type: T,
  payload: (typeof JobPayloadSchemaMap)[T],
) => z.object({
  type: z.literal(type),
  maxAttempts: z.number().int().positive().default(3),
  payload,
  imageSessionId: z.number().int().positive(),
});

export const CreateJobSchema = z.discriminatedUnion("type", [
  createJobVariant(JobType.RESIZE_IMAGE, ResizeImagePayloadSchema),
  createJobVariant(JobType.CROP_IMAGE, CropImagePayloadSchema),
  createJobVariant(JobType.ROTATE_IMAGE, RotateImagePayloadSchema),
  createJobVariant(JobType.CONVERT_IMAGE, ConvertImagePayloadSchema),
  createJobVariant(JobType.COMPRESS_IMAGE, CompressImagePayloadSchema),
  createJobVariant(JobType.BLUR_IMAGE, BlurImagePayloadSchema),
  createJobVariant(JobType.SHARPEN_IMAGE, SharpenImagePayloadSchema),
  createJobVariant(JobType.GRAYSCALE_IMAGE, GrayscaleImagePayloadSchema),
  createJobVariant(JobType.COMPOSITE_IMAGE, CompositeImagePayloadSchema),
  createJobVariant(JobType.GENERATE_THUMBNAIL, GenerateThumbnailPayloadSchema),
]);
