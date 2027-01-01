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
  assert.deepEqual(result.png, render(board, { width: 960 }).png)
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
    png: render(board, { width: 960 }).png,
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
  assert.deepEqual(
    readFileSync(out),
    render(board, { region: [-9, -4, -3, 5], refs: ["D2"], width: 960 }).png,
  )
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
    png: render(board, { width: 960 }).png,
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

test("same ID and center do not establish the orientation of an external GLB", async (t) => {
  const { generatePlacementAssembly, renderPlacementImage3D } =
    await import("./index.js")
  const { NodeIO } = await import("@gltf-transform/core")
  const elements = board.filter(
    (e) =>
      e.type === "pcb_board" ||
      e.source_component_id === "source_component_D1" ||
      e.pcb_component_id === "pcb_component_D1",
  )
  // An asymmetric end bevel makes a half-turn visible without network or vendor assets.
  const obj = [
    "v -1 -0.5 0",
    "v 1 -0.5 0",
    "v 1 0.5 0",
    "v -0.5 0.5 0",
    "v -1 0 0",
    "f 1 2 3",
    "f 1 3 4",
    "f 1 4 5",
  ].join("\n")
  elements.push({
    type: "cad_component",
    cad_component_id: "cad_component_D1",
    source_component_id: "source_component_D1",
    pcb_component_id: "pcb_component_D1",
    position: { x: -6, y: 3, z: 0.8 },
    rotation: { x: 0, y: 0, z: 0 },
    model_obj_url:
      "data:text/plain;base64," + Buffer.from(obj).toString("base64"),
  })
  const pair = await generatePlacementAssembly(elements)
  const io = new NodeIO()
  const doc = await io.readBinary(pair.glb)
  const node = doc
    .getRoot()
    .listNodes()
    .find(
      (n) => n.getExtras().tscircuit?.pcb_component_id === "pcb_component_D1",
    )
  node.setRotation([0, 1, 0, 0])
  const flipped = await io.writeBinary(doc)
  const options = { refs: ["D1"], width: 480 }
  const paired = await renderPlacementImage3D(elements, { ...options, ...pair })
  assert.deepEqual(paired.warnings, [])
  const unbound = await renderPlacementImage3D(elements, {
    ...options,
    glb: flipped,
  })
  assert.match(
    unbound.warnings[0],
    /Unbound external GLB.*orientation unverified/,
  )
  assert.deepEqual(unbound.markers, paired.markers)
  assert.ok(!paired.png.equals(unbound.png))
  await assert.rejects(
    renderPlacementImage3D(elements, { ...pair, glb: flipped }),
    /GLB does not match/,
  )
  const changed = elements.map((e) =>
    e.type === "pcb_component" ? { ...e, rotation: 180 } : e,
  )
  await assert.rejects(
    renderPlacementImage3D(changed, pair),
    /Circuit JSON does not match/,
  )
  const dir = mkdtempSync(join(tmpdir(), "placement-pair-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const input = join(dir, "board.json"),
    glb = join(dir, "board.glb"),
    output = join(dir, "out.png")
  writeFileSync(input, JSON.stringify(elements))
  const run = (...args) =>
    spawnSync(
      process.execPath,
      ["cli.js", input, output, "--refs", "D1", "--width", "480", ...args],
      { encoding: "utf8" },
    )
  const generated = run("--load-models", "--save-glb", glb)
  assert.equal(generated.status, 0, generated.stderr)
  const replay = () => run("--glb", glb, "--manifest", glb + ".json")
  const matched = replay()
  assert.equal(matched.status, 0, matched.stderr)
  assert.deepEqual(readFileSync(output), paired.png)
  writeFileSync(glb, flipped)
  const rejected = replay()
  assert.equal(rejected.status, 1)
  assert.match(rejected.stderr, /GLB does not match/)
  assert.deepEqual(readFileSync(output), paired.png)
  assert.match(run("--glb", glb).stderr, /Unbound external GLB/)
})

test("real-board placement sheets keep flat lead colors and pad markers", async () => {
  const { PNG } = await import("pngjs")
  const colors = new Set([
    0xffffff, 0x0f6709, 0x517f15, 0x141414, 0x252525, 0x4c4c4c, 0xa0a0a0,
    0xbdbdbd, 0xc3c3c3, 0xe7e7e7, 0xff0000,
  ])
  for (const [name, width, height, points] of [
    [
      "AG32-DPCESD",
      900,
      640,
      [
        [401, 321],
        [513, 321],
      ],
    ],
    [
      "AG32-DCAMESD",
      850,
      620,
      [
        [471, 304],
        [582, 304],
      ],
    ],
    [
      "Panel6-D101-D201",
      1800,
      360,
      [
        [164, 169],
        [1561, 169],
      ],
    ],
  ]) {
    const p = PNG.sync.read(readFileSync("snapshots/" + name + ".png"))
    assert.deepEqual([p.width, p.height], [width, height])
    const pixel = (x, y) => p.data.readUIntBE(4 * (y * p.width + x), 3)
    for (let offset = 0; offset < p.data.length; offset += 4) {
      if (
        !colors.has(p.data.readUIntBE(offset, 3)) ||
        p.data[offset + 3] !== 255
      )
        assert.fail(name + " contains blended pixels")
    }
    for (const [x, y] of points) assert.equal(pixel(x, y), 0xff0000)
    if (name.startsWith("AG32")) {
      const plus = name === "AG32-DPCESD" ? 1 : 0
      for (const [i, [x, y]] of points.entries())
        assert.equal(pixel(x, y + 8) === 0xff0000, i === plus)
    }
    if (name === "AG32-DPCESD")
      assert.deepEqual(
        [270, 286, 305, 316, 330].map((y) => pixel(55, y)),
        [0xc3c3c3, 0xe7e7e7, 0xa0a0a0, 0x252525, 0x141414],
      )
  }
})
