export type ImageOperationType =
  | "RESIZE_IMAGE"
  | "CROP_IMAGE"
  | "ROTATE_IMAGE"
  | "CONVERT_IMAGE"
  | "COMPRESS_IMAGE"
  | "BLUR_IMAGE"
  | "SHARPEN_IMAGE"
  | "GRAYSCALE_IMAGE"
  | "COMPOSITE_IMAGE"
  | "GENERATE_THUMBNAIL"

export type OperationField = {
  name: string
  label: string
  type: "number" | "range" | "select" | "text"
  defaultValue?: string | number
  min?: number
  max?: number
  step?: number
  options?: readonly string[]
  placeholder?: string
  help?: string
}

export type ImageOperation = {
  type: ImageOperationType
  label: string
  shortLabel: string
  description: string
  fields: readonly OperationField[]
}

const qualityField: OperationField = {
  name: "quality",
  label: "Quality",
  type: "range",
  min: 1,
  max: 100,
  defaultValue: 82,
}

export const imageOperations: readonly ImageOperation[] = [
  {
    type: "RESIZE_IMAGE",
    label: "Resize image",
    shortLabel: "Resize",
    description: "Change dimensions while controlling how the image fits.",
    fields: [
      { name: "width", label: "Width", type: "number", min: 1, placeholder: "1920" },
      { name: "height", label: "Height", type: "number", min: 1, placeholder: "1080" },
      { name: "fit", label: "Fit", type: "select", defaultValue: "cover", options: ["cover", "contain", "fill", "inside", "outside"] },
    ],
  },
  {
    type: "CROP_IMAGE",
    label: "Crop image",
    shortLabel: "Crop",
    description: "Extract a rectangle using exact pixel coordinates.",
    fields: [
      { name: "left", label: "Left", type: "number", min: 0, defaultValue: 0 },
      { name: "top", label: "Top", type: "number", min: 0, defaultValue: 0 },
      { name: "width", label: "Width", type: "number", min: 1, placeholder: "1200" },
      { name: "height", label: "Height", type: "number", min: 1, placeholder: "800" },
    ],
  },
  {
    type: "ROTATE_IMAGE",
    label: "Rotate image",
    shortLabel: "Rotate",
    description: "Rotate by any angle and optionally fill exposed edges.",
    fields: [
      { name: "angle", label: "Angle", type: "number", defaultValue: 90, step: 1 },
      { name: "background", label: "Background", type: "text", placeholder: "#ffffff", help: "Optional CSS color value" },
    ],
  },
  {
    type: "CONVERT_IMAGE",
    label: "Convert image",
    shortLabel: "Convert",
    description: "Create a copy in another supported image format.",
    fields: [
      { name: "format", label: "Output format", type: "select", defaultValue: "webp", options: ["jpeg", "png", "webp", "avif", "tiff", "gif"] },
      qualityField,
    ],
  },
  {
    type: "COMPRESS_IMAGE",
    label: "Compress image",
    shortLabel: "Compress",
    description: "Reduce output size using a target quality level.",
    fields: [qualityField],
  },
  {
    type: "BLUR_IMAGE",
    label: "Blur image",
    shortLabel: "Blur",
    description: "Apply a Gaussian blur with an optional sigma value.",
    fields: [{ name: "sigma", label: "Sigma", type: "range", min: 0.3, max: 1000, step: 0.1, defaultValue: 1 }],
  },
  {
    type: "SHARPEN_IMAGE",
    label: "Sharpen image",
    shortLabel: "Sharpen",
    description: "Increase edge definition using an optional sigma value.",
    fields: [{ name: "sigma", label: "Sigma", type: "range", min: 0.000001, max: 10, step: 0.1, defaultValue: 1 }],
  },
  {
    type: "GRAYSCALE_IMAGE",
    label: "Grayscale image",
    shortLabel: "Grayscale",
    description: "Remove color information from the image.",
    fields: [],
  },
  {
    type: "COMPOSITE_IMAGE",
    label: "Composite image",
    shortLabel: "Composite",
    description: "Blend another stored image over the current image.",
    fields: [
      { name: "overlayImageSessionId", label: "Overlay image session ID", type: "number", min: 1, placeholder: "9" },
      { name: "top", label: "Top", type: "number", min: 0, placeholder: "0" },
      { name: "left", label: "Left", type: "number", min: 0, placeholder: "0" },
      { name: "gravity", label: "Gravity", type: "text", placeholder: "center" },
      { name: "blend", label: "Blend mode", type: "select", defaultValue: "over", options: ["clear", "source", "over", "in", "out", "atop", "dest", "dest-over", "dest-in", "dest-out", "dest-atop", "xor", "add", "saturate", "multiply", "screen", "overlay", "darken", "lighten", "colour-dodge", "color-dodge", "colour-burn", "color-burn", "hard-light", "soft-light", "difference", "exclusion"] },
    ],
  },
  {
    type: "GENERATE_THUMBNAIL",
    label: "Generate thumbnail",
    shortLabel: "Thumbnail",
    description: "Create a small derivative with fixed dimensions.",
    fields: [
      { name: "width", label: "Width", type: "number", min: 1, defaultValue: 320 },
      { name: "height", label: "Height", type: "number", min: 1, defaultValue: 320 },
      { name: "fit", label: "Fit", type: "select", defaultValue: "cover", options: ["cover", "contain", "inside"] },
      { name: "format", label: "Output format", type: "select", defaultValue: "webp", options: ["jpeg", "png", "webp", "avif"] },
      qualityField,
    ],
  },
]
