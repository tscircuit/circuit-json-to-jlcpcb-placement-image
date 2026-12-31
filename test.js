import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { execFileSync, spawnSync } from "node:child_process"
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
    "--diagram",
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

test("tiny crop keeps D1 selected and reports both off-image markers via API and CLI", (t) => {
  const region = [-6.2, 2.8, -5.8, 3.2]
  const options = { refs: ["D1"], region, padding: 0, width: 960 }
  const { refs, markers, warnings, png } = render(board, options)
  assert.deepEqual(refs, ["D1"])
  assert.deepEqual(markers, [])
  for (const sign of ["+", "−"]) {
    assert.ok(
      warnings.some((w) =>
        w.includes("D1: " + sign + " marker omitted (center off-image)"),
      ),
    )
  }
  const dir = mkdtempSync(join(tmpdir(), "placement-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const out = join(dir, "tiny.png")
  const { status, stderr } = spawnSync(
    process.execPath,
    [
      "cli.js",
      "--diagram",
      "examples/board.json",
      out,
      "--refs",
      "D1",
      "--region=" + region.join(","),
      "--padding",
      "0",
      "--width",
      "960",
    ],
    { encoding: "utf8" },
  )
  assert.equal(status, 0)
  assert.deepEqual(stderr.trim().split("\n"), warnings)
  assert.deepEqual(readFileSync(out), png)
  assert.equal(render(board, { ...options, padding: 3 }).markers.length, 2)
})

test("a clipped stroke suppresses only the affected badge in both PNG and metadata", () => {
  // 100 px/mm places + at x=23. Its 22px radius fits but its 3px stroke crosses the edge.
  const options = {
    refs: ["D1"],
    region: [-8.23, 1, 1.37, 5],
    padding: 0,
    width: 960,
  }
  const { markers, warnings } = render(board, options)
  assert.deepEqual(
    markers.map((m) => m.symbol),
    ["−"],
  )
  assert.ok(
    warnings.some((w) => w.includes("D1: + marker omitted (clipped by crop)")),
  )
  // With the same footprint and crop, move the + pad further out in a flat background.
  const background = {
    png: readFileSync("examples/top.png"),
    side: "top",
    bounds: [-15, -10, 15, 10],
  }
  const shifted = board.map((e) =>
    e.pcb_smtpad_id === "pcb_smtpad_D11" ? { ...e, x: -10 } : e,
  )
  assert.deepEqual(
    render(board, { ...options, background }).png,
    render(shifted, { ...options, background }).png,
  )
})

test("bottom pin 1 on the top crop edge is omitted", () => {
  const { markers, warnings } = render(board, {
    side: "bottom",
    refs: ["U2"],
    region: [-8, -3, 0, 1.5],
    padding: 0,
    width: 960,
  })
  assert.deepEqual(markers, [])
  assert.ok(
    warnings.some((w) => w.includes("U2: 1 marker omitted (clipped by crop)")),
  )
})

// Reuse the six-pad synthetic footprint as a D-prefixed protection array.
const protectionBoard = board.map((e) =>
  e.type === "source_component" && e.name === "U1" ? { ...e, name: "D3" } : e,
)

test("multi-pad D chip selects pin 1 and displays its factory label", (t) => {
  const aliases = { D3: "D31" }
  const options = { aliases, refs: ["D31"], width: 960 }
  const result = render(protectionBoard, options)
  assert.deepEqual(result.refs, ["D31"])
  assert.deepEqual(result.warnings, [])
  assert.deepEqual(
    result.markers.map((m) => [m.ref, m.symbol, m.pin, m.x, m.y]),
    [["D31", "1", 1, 2.5, -0.5]],
  )
  const original = render(protectionBoard, { refs: ["D3"], width: 960 })
  assert.equal(original.markers[0].symbol, "1")
  assert.ok(!result.png.equals(original.png))
  const dir = mkdtempSync(join(tmpdir(), "placement-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const input = join(dir, "array.json"),
    map = join(dir, "aliases.json"),
    out = join(dir, "array.png")
  writeFileSync(input, JSON.stringify(protectionBoard))
  writeFileSync(map, JSON.stringify(aliases))
  execFileSync(process.execPath, [
    "cli.js",
    "--diagram",
    input,
    out,
    "--aliases",
    map,
    "--refs",
    "D31",
    "--width",
    "960",
  ])
  assert.deepEqual(readFileSync(out), result.png)
})

test("missing or duplicated pin 1 on a D chip yields no badge", () => {
  const first = protectionBoard.find(
    (e) => e.type === "pcb_smtpad" && e.pcb_component_id === "pcb_component_U1",
  )
  assert.ok(first)
  for (const data of [
    protectionBoard.filter((e) => e !== first),
    [
      ...protectionBoard,
      { ...first, pcb_smtpad_id: "pcb_smtpad_duplicate", x: 3 },
    ],
  ]) {
    const result = render(data, { aliases: { D3: "D31" }, refs: ["D31"] })
    assert.deepEqual(result.warnings, ["D31: unresolved pin 1"])
    assert.deepEqual(result.markers, [])
  }
})

test("alias validation runs before selection and rejects unknown or conflicting names", () => {
  for (const [aliases, error] of [
    [{ X9: "D31" }, /Unknown design/],
    [{ D1: "D31", D2: "D31" }, /collision/],
    [{ D1: "D2" }, /collision/],
    [{ D1: "" }, /Invalid factory/],
  ]) {
    assert.throws(() => render(board, { aliases, refs: ["C1"] }), error)
  }
  const duplicate = board.map((e) =>
    e.name === "D2" ? { ...e, name: "D1" } : e,
  )
  assert.throws(
    () => render(duplicate, { aliases: { D1: "D31" } }),
    /Ambiguous design/,
  )
  assert.throws(
    () => render(board, { aliases: { D1: "D31" }, refs: ["D1"] }),
    /No matching/,
  )
})

test("factory aliases do not change design-side polarity overrides", () => {
  const { markers } = render(board, {
    aliases: { D1: "U99" },
    refs: ["U99"],
    polarity: { D1: { plus: 1, minus: 2 } },
  })
  assert.deepEqual(
    markers.map((m) => [m.ref, m.symbol, m.pin]),
    [
      ["U99", "+", 1],
      ["U99", "−", 2],
    ],
  )
})
