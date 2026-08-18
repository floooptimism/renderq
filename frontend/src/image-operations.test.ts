import assert from "node:assert/strict"
import test from "node:test"

import { imageOperations } from "./image-operations.ts"

test("exposes every backend image operation", () => {
  assert.deepEqual(
    imageOperations.map(({ type }) => type),
    [
      "RESIZE_IMAGE",
      "CROP_IMAGE",
      "ROTATE_IMAGE",
      "CONVERT_IMAGE",
      "COMPRESS_IMAGE",
      "BLUR_IMAGE",
      "SHARPEN_IMAGE",
      "GRAYSCALE_IMAGE",
      "COMPOSITE_IMAGE",
      "GENERATE_THUMBNAIL",
    ],
  )
})

test("uses only payload fields accepted by each backend schema", () => {
  assert.deepEqual(
    Object.fromEntries(
      imageOperations.map(({ type, fields }) => [
        type,
        fields.map(({ name }) => name),
      ]),
    ),
    {
      RESIZE_IMAGE: ["width", "height", "fit"],
      CROP_IMAGE: ["left", "top", "width", "height"],
      ROTATE_IMAGE: ["angle", "background"],
      CONVERT_IMAGE: ["format", "quality"],
      COMPRESS_IMAGE: ["quality"],
      BLUR_IMAGE: ["sigma"],
      SHARPEN_IMAGE: ["sigma"],
      GRAYSCALE_IMAGE: [],
      COMPOSITE_IMAGE: ["overlayImageSessionId", "top", "left", "gravity", "blend"],
      GENERATE_THUMBNAIL: ["width", "height", "fit", "format", "quality"],
    },
  )
})
