import assert from "node:assert/strict";
import test from "node:test";

import {
  CompositeImagePayloadSchema,
  CreateJobSchema,
} from "./schemas.js";

test("accepts a resize job without a target image in payload", () => {
  assert.equal(
    CreateJobSchema.safeParse({
      type: "RESIZE_IMAGE",
      imageSessionId: 12,
      payload: { width: 320 },
    }).success,
    true,
  );
});

test("rejects a retired image ID in a job payload", () => {
  assert.equal(
    CreateJobSchema.safeParse({
      type: "RESIZE_IMAGE",
      imageSessionId: 12,
      payload: { width: 320, imageId: "image_legacy" },
    }).success,
    false,
  );
});

test("rejects arbitrary fields in a job payload", () => {
  assert.equal(
    CreateJobSchema.safeParse({
      type: "RESIZE_IMAGE",
      imageSessionId: 12,
      payload: { width: 320, unrecognizedSetting: true },
    }).success,
    false,
  );
});

test("requires an overlay session ID only for a composite job", () => {
  assert.equal(
    CompositeImagePayloadSchema.safeParse({ overlayImageSessionId: 9 }).success,
    true,
  );
});
