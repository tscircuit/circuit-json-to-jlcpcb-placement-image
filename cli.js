#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs"
import { parseArgs } from "node:util"
import { renderPlacementImage } from "./index.js"
const usage =
  "placement-image board.json out.png [--refs D1,U1] [--side top|bottom] [--region=xmin,ymin,xmax,ymax] [--padding mm] [--width pixels] [--aliases aliases.json] [--polarity pins.json] [--background render.png --bounds=xmin,ymin,xmax,ymax]"
const json = (path) => JSON.parse(readFileSync(path, "utf8"))
try {
  const string = { type: "string" }
  const { values: v, positionals } = parseArgs({
    allowPositionals: true,
    options: {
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
  if (positionals.length !== 2 || !!v.background !== !!v.bounds)
    throw Error(usage)
  const [input, out] = positionals
  const { png, warnings } = renderPlacementImage(json(input), {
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
  writeFileSync(out, png)
  for (const warning of warnings) console.error(warning)
} catch (e) {
  console.error(e.message)
  process.exitCode = 1
}
