# circuit-json-to-jlcpcb-placement-image

Render a populated board from its real component meshes and Circuit JSON routing. An orthographic camera and a depth buffer project the assembly into a placement-review palette. Red dots identify pin 1. Red **+** and **−** mark the anode and cathode of a diode or the verified poles of a capacitor.

## Known-board snapshots

These PNGs come from the board data and 3D component meshes. The lead finish uses solid color bands for the solder land, exposed foot, bend and shadow. The red marks use the design pad coordinates.

### AG32 · DPCESD

![AG32 top side around DPCESD, with the anode on the right](snapshots/AG32-DPCESD.png)

### AG32 · DCAMESD

![AG32 top side around DCAMESD, with the anode on the left](snapshots/AG32-DCAMESD.png)

### Panel6 · D101 and D201

![Panel6 top side showing pin 1 on both protection arrays](snapshots/Panel6-D101-D201.png)

Run `npm run examples` to fetch the pinned [AG32 0.2.0](https://tscircuit.com/seveibar/ch-usb-pd-motherboard?version=0.2.0) release and [Panel6 design](https://github.com/tscircuit/basic-usbc-devices/blob/169c1ef5076e1d2269220dd1ad1a80ce487ad36f/output/panel6.circuit.json), load Panel6 CAD and compare every rendered pixel. Use `npm run examples -- --update` to intentionally replace the snapshots. For offline comparison, set `PLACEMENT_INPUTS` to a directory containing the pinned `ag.json`, `ag.glb`, `panel6.json`, `panel6.glb` and `panel6.glb.json`. The AG32 release GLB has no generation manifest, so the renderer warns even though the example pins both download hashes. Panel6 resolves its model URLs at generation time. Changes to upstream models may change the result.

## Render a real assembly

Use Node 22 or newer. Run `npm ci` and `npm test` in this checkout.

```sh
# Generate from this trusted board and save a new GLB and board.glb.json
node cli.js board.json top.png --load-models --save-glb board.glb --region=-20,-12,20,12 --width 2000

# Reuse the pair offline
node cli.js board.json review.png --glb board.glb --manifest board.glb.json --refs D1,U2 --padding 5
node cli.js board.json bottom.png --glb board.glb --manifest board.glb.json --side bottom
```

The installed command is `placement-image`. Choose one input mode. Use a pinned local GLB for reproducible output. The assembly must use the circuit-json-to-gltf coordinate convention and include component IDs in node extras. `--load-models` allows network access to model URLs in your design. Only use it on trusted inputs. The renderer skips missing models and reports them. It never sends a placement to a manufacturer.

**Revision checks.** Prefer `--load-models` to generate geometry from the exact input. For offline reuse, pass the saved manifest explicitly. It records SHA-256 of the generated GLB bytes and of the parsed circuit serialized with `JSON.stringify` (key and array order matter). A mismatch stops rendering. Without a manifest, external GLBs produce a warning on stderr and in API warnings. A part rotated 180° can retain its ID, center and bounds. A matching manifest only establishes which files were generated together. It cannot validate the original CAD orientation, pad mapping or factory library.

Bodies and contacts come from CAD geometry. The board uses Circuit JSON traces, holes, vias and pads. Non-PCB assembly items such as a display mounted over the board are excluded. Material colors are simplified for review. Package outlines, lead widths and pin indicators can differ from a factory's part library. Check the actual placement file before approval.

## API

```js
import { readFileSync, writeFileSync } from "node:fs"
import { renderPlacementImage3D } from "circuit-json-to-jlcpcb-placement-image"

const circuit = JSON.parse(readFileSync("board.json", "utf8"))
const { png, markers, warnings } = await renderPlacementImage3D(circuit, {
  glb: readFileSync("board.glb"),
  manifest: JSON.parse(readFileSync("board.glb.json", "utf8")),
  refs: ["D1", "U2"],
  padding: 5,
  width: 1600,
})
writeFileSync("review.png", png)
console.log(markers, warnings)
```

Use `loadModels: true` in place of both `glb` and `manifest` to resolve CAD directly. To cache a pair in code, call `const { glb, manifest } = await generatePlacementAssembly(circuit)` from this package. The synchronous `renderPlacementImage` function and explicit `--diagram` flag retain the older footprint diagram for compatibility.

- Default to the whole top side. Specify `side: "bottom"` for a horizontal mirror. All inputs stay in board millimetres, with Y increasing upwards.
- `region` uses `[xmin, ymin, xmax, ymax]`. It selects component centers before adding context padding (3 mm by default). With only `refs`, the crop fits the selected footprints. References are case sensitive and match every instance. Requested references missing from the selection raise an error.
- Output width defaults to 1600 pixels. Markers include the component ID, pad coordinates in mm and projected pixel coordinates `cx, cy`. Inspect warnings on dense layouts or tight crops. The CLI prints them on stderr. Use smaller regions if labels are omitted.

### Tight crops

An explicit region keeps its requested bounds plus padding. A component can appear in `refs` even if its pads lie outside the crop. The renderer omits each badge that cannot fit completely, including its border, from both the PNG and `markers`. Each omission produces a warning naming the reference and symbol. A visible polarity sign can therefore appear alone.

For example, `--refs D1 --region=-6.2,2.8,-5.8,3.2 --padding 0` on the sample board selects D1 but excludes both pads. Remove `--region` to frame the footprint automatically or increase `--padding` to include nearby landmarks.

## Factory labels

Use an optional JSON object mapping design references to factory references. For example, save `{"D1":"D11","U1":"U11"}` in `aliases.json` and run

```sh
node cli.js board.json labels.png --glb board.glb --aliases aliases.json --refs D11,U11
```

The API equivalent is `{ aliases: { D1: "D11", U1: "U11" }, refs: ["D11", "U11"] }`. A mapped name replaces its design name in selection, labels, warnings and returned references. Unmapped names stay unchanged. Orientation and `polarity` keys always use the **design** reference. Aliases are case sensitive. Each source must identify exactly one placed part on the selected side before cropping. Duplicate targets and targets matching another design name are rejected. Verify the mapping against your placement list before use.

## Orientation evidence

The renderer joins SMT pads and plated holes to PCB ports and source ports. Final pad positions already include placement transforms. It reads anode/cathode, A/K on diodes, and explicit positive/negative hints. Generic chips with more than two pads use unique numeric pin 1, including D-prefixed protection arrays. Missing or ambiguous pin 1 generates a warning and no marker. U references also use pin 1. Check generic chip classifications against your parts list.

For opaque numbered parts, supply a verified reference-to-pin mapping with `polarity` or `--polarity pins.json`. For example, when D1 pin 2 is the anode and pin 1 is the cathode, use

```json
{"D1":{"plus":2,"minus":1}}
```

This mapping takes precedence. Verify it against the package data and circuit connections. An ambiguous or missing pad suppresses the pair. Bare pos/neg port aliases on simple capacitors are insufficient because they also occur on nonpolar parts. Supply verified pin numbers for polarized parts. Ground alone, generic models and silkscreen cannot establish polarity.

## Use an existing 3D view

For a calibrated overlay with the synchronous API, supply a pre-rendered orthographic PNG for the same side and its exact visible board-coordinate bounds, including margins. For example, for a 1500 × 1000 top render spanning 30 × 20 mm centered on the origin, run

```sh
placement-image board.json review.png --background top3d.png --bounds=-15,-10,15,10 --refs U1
```

The API equivalent is `background: { png: readFileSync("top3d.png"), bounds: [-15,-10,15,10], side: "top" }`. Bottom backgrounds must already show the view from below. Confirm alignment against known landmarks. Perspective images, rotated cameras, and uncalibrated screenshots are unsuitable. The tool checks aspect ratio and cannot verify the camera pose. This overlay mode does not fetch CAD assets.

## Verify a board

Use a local board with known pin coordinates to check the actual PNG, including the projected marker pixel and a byte comparison between CLI and API output. Pass the design reference, symbol (`1`, `+`, or `−`) and X/Y in millimetres. Append a pin mapping file when needed.

```sh
node verify-cad.js board.json board.glb U1 1 -2.3 5.1
```
