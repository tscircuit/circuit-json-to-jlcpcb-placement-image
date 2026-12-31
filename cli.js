#!/usr/bin/env node
import { resolve } from "node:path"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { parseArgs } from "node:util"
import {
  generatePlacementAssembly,
  renderPlacementImage,
  renderPlacementImage3D,
} from "./index.js"
const usage =
  "placement-image board.json out.png (--glb board.glb [--manifest board.glb.json] | --load-models [--save-glb board.glb] | --background render.png --bounds=xmin,ymin,xmax,ymax | --diagram) [--refs D1,U1] [--side top|bottom] [--region=xmin,ymin,xmax,ymax] [--padding mm] [--width pixels] [--aliases aliases.json] [--polarity pins.json]"
const json = (path) => JSON.parse(readFileSync(path, "utf8"))
try {
  const string = { type: "string" }
  const { values: v, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      diagram: { type: "boolean" },
      glb: string,
      manifest: string,
      "save-glb": string,
      "load-models": { type: "boolean" },
      refs: string,
      region: string,
      padding: string,
      width: string,
      side: string,
      aliases: string,
      polarity: string,
      background: string,
      bounds: string,
      help: { type: "boolean" },
    },
  })
  if (v.help) {
    console.log(usage)
    process.exit(0)
  }
  if (
    [v.diagram, v.glb, v["load-models"], v.background].filter(Boolean)
      .length !== 1 ||
    positionals.length !== 2 ||
    (v.manifest !== undefined && !v.glb) ||
    (v["save-glb"] !== undefined && !v["load-models"]) ||
    !!v.background !== !!v.bounds
  )
    throw Error(usage)
  const [input, out] = positionals
  const elements = json(input)
  const save = v["save-glb"]
  if (
    save !== undefined &&
    (!save ||
      existsSync(save) ||
      existsSync(save + ".json") ||
      [save, save + ".json"].some((path) => resolve(path) === resolve(out)))
  )
    throw Error("Choose unused, distinct GLB and manifest paths")
  const generated = save ? await generatePlacementAssembly(elements) : undefined
  const render =
    v.glb || v["load-models"] ? renderPlacementImage3D : renderPlacementImage
  const { png, warnings } = await render(elements, {
    glb: v.glb ? readFileSync(v.glb) : generated?.glb,
    manifest: v.manifest !== undefined ? json(v.manifest) : generated?.manifest,
    loadModels: !save && v["load-models"],
    refs: v.refs?.split(","),
    side: v.side,
    region: v.region?.split(",").map(Number),
    width: v.width === undefined ? undefined : Number(v.width),
    padding: v.padding === undefined ? undefined : Number(v.padding),
    aliases: v.aliases ? json(v.aliases) : {},
    polarity: v.polarity ? json(v.polarity) : {},
    background: v.background
      ? {
          side: v.side ?? "top",
          png: readFileSync(v.background),
          bounds: v.bounds.split(",").map(Number),
        }
      : undefined,
  })
  if (generated) {
    writeFileSync(save, generated.glb, { flag: "wx" })
    writeFileSync(
      save + ".json",
      JSON.stringify(generated.manifest, null, 2) + "\n",
      { flag: "wx" },
    )
  }
  writeFileSync(out, png)
  for (const warning of warnings) console.error(warning)
} catch (e) {
  console.error(e.message)
  process.exitCode = 1
}
