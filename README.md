# circuit-json-to-jlcpcb-placement-image

Create a placement-review PNG from one Circuit JSON board. Yellow circles mark the physical pads. For a diode **+** means anode and **−** means cathode, even when the anode is grounded. **1** identifies pin 1.

![Two diodes, polarized capacitor and IC](examples/top.png)

## Run locally

Use Node 20 or newer. From this checkout, run

```sh
npm ci
npm test
node cli.js examples/board.json top.png
node cli.js examples/board.json crop.png --region=-9,-4,-3,5 --refs D2
node cli.js examples/board.json bottom.png --side bottom --refs U2
```

The installed binary is `placement-image`. Run `npm run examples` to rebuild the synthetic board and all three snapshots.

| One selected reference in a region | Bottom viewed from below |
| --- | --- |
| ![Selected D2](examples/region.png) | ![Mirrored pin 1](examples/bottom.png) |

## API

```js
import { readFileSync, writeFileSync } from "node:fs"
import { renderPlacementImage } from "circuit-json-to-jlcpcb-placement-image"

const circuit = JSON.parse(readFileSync("examples/board.json", "utf8"))
const { png, markers, warnings } = renderPlacementImage(circuit, {
  refs: ["D1", "D2"],
  padding: 4,
  width: 1600,
})
writeFileSync("diodes.png", png)
console.log(markers, warnings)
```

- Default to the whole top side. Specify `side: "bottom"` for a horizontal mirror. All inputs stay in board millimetres, with Y increasing upwards.
- `region` uses `[xmin, ymin, xmax, ymax]`. It selects component centers before adding context padding (3 mm by default). With only `refs`, the crop fits the selected footprints. References are case sensitive and match every instance. Requested references missing from the selection raise an error.
- Output width defaults to 1600 pixels. Markers include the component ID, pad coordinates in mm and projected pixel coordinates `cx, cy`. Inspect warnings on dense layouts or tight crops. The CLI prints them on stderr. Use smaller regions if labels are omitted.

### Tight crops

An explicit region keeps its requested bounds plus padding. A component can appear in `refs` even if its pads lie outside the crop. The renderer omits each badge that cannot fit completely, including its border, from both the PNG and `markers`. Each omission produces a warning naming the reference and symbol. A visible polarity sign can therefore appear alone.

For example, `--refs D1 --region=-6.2,2.8,-5.8,3.2 --padding 0` on the sample board selects D1 but excludes both pads. Remove `--region` to frame the footprint automatically or increase `--padding` to include nearby landmarks.

## Factory labels

Use an optional JSON object mapping design references to factory references. For example, save `{"D1":"D11","U1":"U11"}` in `aliases.json` and run

```sh
node cli.js examples/board.json labels.png --aliases aliases.json --refs D11,U11
```

The API equivalent is `{ aliases: { D1: "D11", U1: "U11" }, refs: ["D11", "U11"] }`. A mapped name replaces its design name in selection, labels, warnings and returned references. Unmapped names stay unchanged. Orientation and `polarity` keys always use the **design** reference. Aliases are case sensitive. Each source must identify exactly one placed part on the selected side before cropping. Duplicate targets and targets matching another design name are rejected. Verify the mapping against your placement list before use.

## Orientation evidence

The renderer joins SMT pads and plated holes to PCB ports and source ports. Final pad positions already include placement transforms. It reads anode/cathode, A/K on diodes, and explicit positive/negative hints. Generic chips with more than two pads use unique numeric pin 1, including D-prefixed protection arrays. Missing or ambiguous pin 1 generates a warning and no marker. U references also use pin 1. Check generic chip classifications against your parts list.

For opaque numbered parts, supply a verified reference-to-pin mapping with `polarity` or `--polarity pins.json`. For example, when D1 pin 2 is the anode and pin 1 is the cathode, use

```json
{"D1":{"plus":2,"minus":1}}
```

This mapping takes precedence. Verify it against the package data and circuit connections. An ambiguous or missing pad suppresses the pair. Unmarked capacitors are treated as nonpolar. Ground alone, generic models and silkscreen cannot establish polarity.

## Use an existing 3D view

By default the offline renderer draws simplified shaded bodies, pads and board landmarks. For populated 3D imagery, supply a pre-rendered orthographic PNG for the same side and its exact visible board-coordinate bounds, including margins. For example, for a 1500 × 1000 top render spanning 30 × 20 mm centered on the origin, run

```sh
placement-image board.json review.png --background top3d.png --bounds=-15,-10,15,10 --refs U1
```

The API equivalent is `background: { png: readFileSync("top3d.png"), bounds: [-15,-10,15,10], side: "top" }`. Bottom backgrounds must already show the view from below. Confirm alignment against known landmarks. Perspective images, rotated cameras, and uncalibrated screenshots are unsuitable. The tool checks aspect ratio and cannot verify the camera pose. It does not fetch CAD assets or submit anything to a manufacturer.
