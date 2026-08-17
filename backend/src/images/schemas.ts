import z from "zod";

export const SupportedImageMimeTypeSchema = z.enum([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/tiff",
  "image/gif",
])

export const CreateImageSessionSchema = z.object({
  filename: z
    .string()
    .trim()
    .min(1, { message: "Filename is required" })
    .max(255, { message: "Filename must be at most 255 characters" })
    .refine((filename) => !filename.includes("/"), {
      message: "Filename must not contain slashes",
    }),
  contentType: SupportedImageMimeTypeSchema,
}).strict();

export type CreateImageSessionInput = z.infer<typeof CreateImageSessionSchema>;
