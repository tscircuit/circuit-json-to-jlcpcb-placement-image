// Run against a real local board and its matching GLB. Keep design files outside the repo.
import { renderPlacementImage3D } from "./index.js"
import { PNG } from "pngjs"
import { readFileSync, mkdtempSync, rmSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { join } from "node:path"
import { tmpdir } from "node:os"
import assert from "node:assert/strict"
const [board, glb, ref, symbol, x, y, pins] = process.argv.slice(2)
if (!y)
  throw Error(
    "Usage: node verify-cad.js board.json board.glb REF SYMBOL X_MM Y_MM [pins.json]",
  )
const read = (path) => JSON.parse(readFileSync(path, "utf8"))
const result = await renderPlacementImage3D(read(board), {
  glb: readFileSync(glb),
  refs: [ref],
  polarity: pins ? read(pins) : {},
})
const marker = result.markers.find((m) => m.symbol === symbol)
assert.ok(marker, result.warnings.join(", ") || "Missing marker")
assert.ok(
  Math.abs(marker.x - Number(x)) < 1e-5 &&
    Math.abs(marker.y - Number(y)) < 1e-5,
  "Pad coordinates differ",
)
const image = PNG.sync.read(result.png)
const offset = 4 * (Math.floor(marker.cy) * image.width + Math.floor(marker.cx))
assert.deepEqual([...image.data.subarray(offset, offset + 4)], [255, 0, 0, 255])
const dir = mkdtempSync(join(tmpdir(), "verify-placement-"))
try {
  const output = join(dir, "placement.png")
  execFileSync(process.execPath, [
    "cli.js",
    board,
    output,
    "--glb",
    glb,
    "--refs",
    ref,
    ...(pins ? ["--polarity", pins] : []),
  ])
  assert.deepEqual(readFileSync(output), result.png)
  console.log("CLI and API match, red marker verified", marker)
} finally {
  rmSync(dir, { recursive: true, force: true })
}
