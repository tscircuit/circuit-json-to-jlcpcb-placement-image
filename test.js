import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { execFileSync } from "node:child_process"
import { renderPlacementImage as render } from "./index.js"
const board = JSON.parse(readFileSync("examples/board.json"))
test("numbered source ports resolve both diode directions, capacitor and pin 1", () => {
  const result = render(board, { width: 960 })
  assert.deepEqual(result.warnings, [])
  assert.deepEqual(
    result.markers.map((m) => [m.ref, m.symbol, m.pin, m.x]),
    [
      ["D1", "+", 2, -8],
      ["D1", "−", 1, -4],
      ["D2", "+", 2, -4],
      ["D2", "−", 1, -8],
      ["C1", "+", 1, 3],
      ["C1", "−", 2, 7],
      ["U1", "1", 1, 2.5],
    ],
  )
  assert.deepEqual(result.png, readFileSync("examples/top.png"))
})
test("bottom pin 1 mirrors exactly once", () => {
  const { markers, refs } = render(board, { width: 960, side: "bottom" })
  assert.deepEqual(refs, ["U2"])
  assert.equal(markers[0].x, -6.5)
  assert.equal(markers[0].cx, 688)
  assert.equal(markers[0].cy, 272)
})
test("region selects centers, reference filter narrows the annotation", () => {
  const region = [-9, -4, -3, 5]
  assert.deepEqual(render(board, { region }).refs, ["D1", "D2"])
  assert.deepEqual(render(board, { region, refs: ["D2"] }).refs, ["D2"])
  assert.throws(() => render(board, { region, refs: ["C1"] }), /No matching/)
  assert.throws(() => render(board, { region: [5, 0, 2, 3] }), /xmin/)
})
test("numeric-only diode cannot silently acquire polarity", () => {
  const data = board.map((p) =>
    p.type === "source_port" ? { ...p, name: "P" + p.pin_number } : p,
  )
  const refs = ["D1"]
  const result = render(data, { refs })
  assert.deepEqual(result.markers, [])
  assert.match(result.warnings[0], /unresolved/)
  assert.deepEqual(
    render(data, { refs, polarity: { D1: { plus: 2, minus: 1 } } }).markers.map(
      (m) => m.x,
    ),
    [-8, -4],
  )
  assert.deepEqual(
    render(data, { refs, polarity: { D1: { plus: 2 } } }).markers,
    [],
  )
})
test("ambiguous duplicate pad suppresses both signs", () => {
  const pad = board.find((p) => p.type === "pcb_smtpad")
  assert.deepEqual(
    render([...board, { ...pad, x: 3 }], { refs: ["D1"] }).markers,
    [],
  )
})
test("aligned PNG background preserves placement coordinates", () => {
  const options = { width: 960, refs: ["D1"] }
  const background = {
    side: "top",
    bounds: [-15, -10, 15, 10],
    png: readFileSync("examples/top.png"),
  }
  const over = render(board, { ...options, background })
  assert.deepEqual(over.markers, render(board, options).markers)
  assert.throws(() => render(board, { background, side: "bottom" }), /side/)
})
test("CLI crop is byte-identical to the API example", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "placement-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const out = join(dir, "out.png")
  execFileSync(process.execPath, [
    "cli.js",
    "examples/board.json",
    out,
    "--region=-9,-4,-3,5",
    "--refs",
    "D2",
    "--width",
    "960",
  ])
  assert.deepEqual(readFileSync(out), readFileSync("examples/region.png"))
})
