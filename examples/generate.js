import { writeFileSync } from "node:fs"
import { renderPlacementImage } from "../index.js"
const board = [
  {
    type: "pcb_board",
    pcb_board_id: "pcb_board_0",
    center: { x: 0, y: 0 },
    width: 24,
    height: 14,
    num_layers: 2,
  },
]
function add(name, ftype, x, y, width, height, ports, layer = "top") {
  const source_component_id = "source_component_" + name,
    pcb_component_id = "pcb_component_" + name
  board.push(
    {
      type: "source_component",
      source_component_id,
      name,
      ftype,
      ...(ftype === "simple_capacitor" ? { capacitance: 0.0001 } : {}),
    },
    {
      type: "pcb_component",
      source_component_id,
      pcb_component_id,
      center: { x, y },
      width,
      height,
      layer,
      rotation: 0,
    },
  )
  ports.forEach(([label, dx, dy = 0], i) => {
    const source_port_id = "source_port_" + name + i,
      pcb_port_id = "pcb_port_" + name + i
    board.push(
      {
        type: "source_port",
        source_port_id,
        source_component_id,
        name: label,
        pin_number: i + 1,
      },
      {
        type: "pcb_port",
        pcb_port_id,
        pcb_component_id,
        source_port_id,
        x: x + dx,
        y: y + dy,
        layers: [layer],
      },
      {
        type: "pcb_smtpad",
        pcb_smtpad_id: "pcb_smtpad_" + name + i,
        pcb_component_id,
        pcb_port_id,
        x: x + dx,
        y: y + dy,
        width: 1,
        height: ports.length > 2 ? 0.8 : 1.6,
        shape: "rect",
        layer,
      },
    )
  })
}
add("D1", "simple_diode", -6, 3, 5, 1.8, [
  ["cathode", 2],
  ["anode", -2],
])
add("D2", "simple_diode", -6, -2, 5, 1.8, [
  ["cathode", -2],
  ["anode", 2],
])
add("C1", "simple_capacitor", 5, 4, 5, 2.4, [
  ["positive", -2],
  ["negative", 2],
])
const ic = [
  ["P1", -2.5, 1.5],
  ["P2", -2.5],
  ["P3", -2.5, -1.5],
  ["P4", 2.5, -1.5],
  ["P5", 2.5],
  ["P6", 2.5, 1.5],
]
add("U1", "simple_chip", 5, -2, 6, 4, ic)
add("U2", "simple_chip", -4, 0, 6, 4, ic, "bottom")
for (const x of [-10.5, 10.5])
  for (const y of [-5.5, 5.5])
    board.push({
      type: "pcb_hole",
      pcb_hole_id: "pcb_hole_" + board.length,
      x,
      y,
      hole_diameter: 1.4,
      hole_shape: "circle",
    })
const save = (file, data) => writeFileSync(new URL(file, import.meta.url), data)
save("board.json", JSON.stringify(board, null, 2) + "\n")
for (const [name, opts] of Object.entries({
  top: {},
  region: { region: [-9, -4, -3, 5], refs: ["D2"] },
  bottom: { side: "bottom" },
}))
  save(name + ".png", renderPlacementImage(board, { width: 960, ...opts }).png)
