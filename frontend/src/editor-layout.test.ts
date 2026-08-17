import assert from "node:assert/strict"
import test from "node:test"

import { desktopToolRailWidth } from "./editor-layout.ts"

test("desktop tool rail leaves room for its longest label", () => {
  assert.ok(Number.parseInt(desktopToolRailWidth, 10) >= 144)
})
