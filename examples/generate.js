// Regenerate the real-board snapshots from public design data, never from screenshots.
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { PNG } from "pngjs"
import { renderPlacementImage3D } from "../index.js"

const release = "b6cdb792-c560-4894-9990-0937d7b55722"
const files = "https://api.tscircuit.com/package_files/"
const panel =
  "https://raw.githubusercontent.com/tscircuit/basic-usbc-devices/169c1ef5076e1d2269220dd1ad1a80ce487ad36f/output/panel6.circuit.json"
const local = process.env.PLACEMENT_INPUTS
const write = process.argv.includes("--update")

async function input(name, url, hash) {
  let bytes
  if (local) bytes = readFileSync(join(local, name))
  else {
    const response = await fetch(url)
    if (!response.ok)
      throw Error(name + " download failed with " + response.status)
    bytes =
      name === "ag.json"
        ? Buffer.from((await response.json()).package_file.content_text)
        : Buffer.from(await response.arrayBuffer())
  }
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    hash,
    name + " differs from the pinned release",
  )
  return bytes
}

async function snapshot(name, board, options) {
  const { png, warnings } = await renderPlacementImage3D(board, options)
  for (const warning of warnings) console.warn(warning)
  const path = new URL("../snapshots/" + name + ".png", import.meta.url)
  if (write) writeFileSync(path, png)
  else {
    const expected = PNG.sync.read(readFileSync(path)),
      actual = PNG.sync.read(png)
    assert.equal(actual.width, expected.width)
    assert.equal(actual.height, expected.height)
    assert.ok(actual.data.equals(expected.data), name + " pixels changed")
  }
  console.log(name, write ? "updated" : "matched")
}

const board = JSON.parse(
  await input(
    "ag.json",
    files +
      "get?package_release_id=" +
      release +
      "&file_path=dist%2Findex%2Fcircuit.json",
    "b5549467c30d3ee0ed64658826ee4c75cd7bcf54de1ed64f3ce25b04891b2aad",
  ),
)
const glb = await input(
  "ag.glb",
  files +
    "download?package_release_id=" +
    release +
    "&file_path=dist%2Findex%2F3d.glb",
  "9a64751d5381c76ca1c95029347953cef1c44c3767061b9f59d26af3a1f4b35a",
)
const polarity = Object.fromEntries(
  ["DPCESD", "DCAMESD", "DZM2", "DZL2", "DZH2", "DZM3", "DZH3", "DZL3"].map(
    (ref) => [ref, { plus: 2, minus: 1 }],
  ),
)
await snapshot("AG32-DPCESD", board, {
  glb,
  polarity,
  region: [-43.861, -16.649, -17.312, 2.23],
  padding: 0,
  width: 900,
})
await snapshot("AG32-DCAMESD", board, {
  glb,
  polarity,
  region: [-6.399, -15.306, 18.67, 2.977],
  padding: 0,
  width: 850,
})

const circuit = JSON.parse(
  await input(
    "panel6.json",
    panel,
    "ffa925b88ac4dd08fac56ed3673018d12783f6d40426d87750d90b8b00366463",
  ),
)
const models = local
  ? {
      glb: readFileSync(join(local, "panel6.glb")),
      manifest: JSON.parse(readFileSync(join(local, "panel6.glb.json"))),
    }
  : { loadModels: true }
await snapshot("Panel6-D101-D201", circuit, {
  ...models,
  aliases: { D1_A: "D101", D1_B: "D201" },
  refs: ["D101", "D201"],
  region: [-16, 15, 32, 23],
  padding: 1,
  width: 1800,
})
