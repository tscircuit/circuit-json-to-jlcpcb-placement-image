// Pads are already in board coordinates, including rotation and side transforms.
export function getParts(elements, side) {
  const index = (type) =>
    new Map(
      elements.filter((e) => e.type === type).map((e) => [e[type + "_id"], e]),
    )
  const sources = index("source_component"),
    ports = index("source_port"),
    pcbPorts = index("pcb_port")
  const vias = new Set(
    elements
      .filter((e) => e.type === "source_manually_placed_via")
      .map((e) => e.source_manually_placed_via_id),
  )
  const pads = new Map()
  for (const p of elements) {
    if (
      !["pcb_smtpad", "pcb_plated_hole"].includes(p.type) ||
      (p.layer && p.layer !== side)
    )
      continue
    const id =
      p.pcb_component_id ?? pcbPorts.get(p.pcb_port_id)?.pcb_component_id
    if (!pads.has(id)) pads.set(id, [])
    pads.get(id).push(p)
  }
  return elements
    .filter(
      (p) =>
        p.type === "pcb_component" &&
        p.layer === side &&
        !p.do_not_place &&
        !vias.has(p.source_component_id),
    )
    .map((p) => {
      const source = sources.get(p.source_component_id),
        id = p.pcb_component_id
      return {
        ...p,
        ref: source?.name ?? id,
        kind: source?.ftype,
        pads: (pads.get(id) ?? []).map((pad) => {
          const port = ports.get(pcbPorts.get(pad.pcb_port_id)?.source_port_id)
          const hints = [
            ...(pad.port_hints ?? []),
            // Core adds pos/neg aliases even to nonpolar ceramic capacitors.
            ...(port?.port_hints ?? []).filter(
              (h) =>
                source?.ftype !== "simple_capacitor" ||
                !["pos", "neg"].includes(h.toLowerCase()),
            ),
            port?.name,
            port?.pin_number,
          ]
            .filter((x) => x != null)
            .map((x) => String(x).toLowerCase())
          const numbers = new Set(
            hints
              .map((h) => h.match(/^(?:pin|p)?0*(\d+)$/)?.[1])
              .filter(Boolean),
          )
          return {
            ...pad,
            hints,
            pin: numbers.size === 1 ? Number([...numbers][0]) : undefined,
          }
        }),
      }
    })
}

export function resolve(part, override) {
  const { pads, kind, designRef: ref = part.ref } = part
  const one = (predicate) => {
    const matches = pads.filter(predicate)
    return matches.length === 1 ? matches[0] : undefined
  }
  const pin = (n) => (Number.isInteger(n) ? one((p) => p.pin === n) : undefined)
  const role = (names) => one((p) => p.hints.some((h) => names.includes(h)))
  // A D reference can also designate a multi-terminal protection IC.
  const multiPadChip = kind === "simple_chip" && pads.length > 2
  const diode =
    !multiPadChip &&
    (["simple_diode", "simple_led"].includes(kind) || /^D/i.test(ref))
  const cap = kind === "simple_capacitor" || /^C\d/i.test(ref)
  const plus = role([
    "+",
    "pos",
    "positive",
    "plus",
    "anode",
    ...(diode ? ["a"] : []),
  ])
  const minus = role([
    "-",
    "neg",
    "negative",
    "minus",
    "cathode",
    ...(diode ? ["k"] : []),
  ])
  if (
    override ||
    diode ||
    ((cap || kind === "simple_chip") && (plus || minus) && pads.length === 2)
  ) {
    const a = override ? pin(override.plus) : plus,
      b = override ? pin(override.minus) : minus
    if (
      !a ||
      !b ||
      a === b ||
      [a, b].some((p) => ![p.x, p.y].every(Number.isFinite)) ||
      (a.x === b.x && a.y === b.y)
    )
      return { warning: "unresolved polarity" }
    return {
      marks: [
        { symbol: "+", pad: a },
        { symbol: "−", pad: b },
      ],
    }
  }
  if (/^U/i.test(ref) || multiPadChip) {
    const first = pin(1)
    return first
      ? { marks: [{ symbol: "1", pad: first }] }
      : { warning: "unresolved pin 1" }
  }
  return {}
}
