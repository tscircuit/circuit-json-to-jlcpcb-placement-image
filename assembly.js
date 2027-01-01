import { Resvg } from "@resvg/resvg-js"
import { lineAlphabet } from "@tscircuit/alphabet"
import { renderMeshes } from "./meshes.js"
import { resolve } from "./orientation.js"

// Single-stroke lettering remains legible on small package tops.
function lettering(ref, x, y, w, h, scale, rotation) {
  const vertical =
      Math.max(w, h) / Math.min(w, h) > 1.1 ? h > w : rotation % 180 !== 0,
    length = (vertical ? h : w) * 0.95
  const size = Math.min(
    (vertical ? w : h) * 1.35,
    Math.max(w, h) > 6 * scale ? 1.44 * scale : 0.76 * scale,
  )
  if (size < 4) return ""
  const advance = Math.min(size * 0.35, length / ref.length)
  let paths = ""
  for (const [i, ch] of [...ref.toUpperCase()].entries()) {
    const strokes = lineAlphabet[ch] ?? lineAlphabet["?"]
    if (!strokes) throw Error("Unsupported label character: " + ch)
    const X = (u) => (i - ref.length / 2) * advance + u * advance
    const Y = (v) => (0.39 - v) * size
    for (const p of strokes)
      paths += "M" + X(p.x1) + " " + Y(p.y1) + "L" + X(p.x2) + " " + Y(p.y2)
  }
  return `<path transform="translate(${x} ${y}) rotate(${vertical ? -90 : 0})" d="${paths}" fill="none" stroke="#bdbdbd" stroke-width="${Math.max(1, scale * 0.027)}"/>`
}

// The placement view separates the solder land, exposed foot, bent lead and
// shadow on the housing into discrete bands. Draw along the pad's long axis.
function terminals(part, project, scale) {
  const [cx, cy] = project(part.center)
  const pads = part.pads.filter(
    (p) => p.type === "pcb_smtpad" && p.shape === "rect",
  )
  const connector = /^J/.test(part.designRef)
  const dualRow =
    pads.length >= 8 &&
    pads.every((p) => p.height > p.width * 2 || p.width > p.height * 2)
  const exposed = pads.find(
    (p) =>
      Math.abs(p.x - part.center.x) < 0.02 &&
      Math.abs(p.y - part.center.y) < 0.02,
  )
  let svg = ""
  const twoTerminal = pads.length === 2 && !connector
  if (pads.length < 2) return svg
  for (const pad of pads) {
    const [x, y] = project(pad)
    if (exposed === pad) {
      if (pads.length > 5 && pad.width > 1 && pad.height > 1)
        svg += `<rect x="${x - (pad.width * scale) / 2}" y="${y - (pad.height * scale) / 2}" width="${pad.width * scale}" height="${pad.height * scale}" fill="#4c4c4c"/>`
      continue
    }
    const horizontal = twoTerminal
      ? Math.abs(x - cx) > Math.abs(y - cy)
      : pad.width > pad.height
    const length = horizontal ? pad.width : pad.height
    const breadth = horizontal ? pad.height : pad.width
    if (!twoTerminal && length < 1.4 * breadth) continue
    const direction = Math.sign(horizontal ? cx - x : cy - y)
    if (!direction) continue
    const band = (from, to, fraction, fill) => {
      const w = breadth * fraction * scale
      return `<rect x="${from * length * scale}" y="${-w / 2}" width="${(to - from) * length * scale}" height="${w}" fill="${fill}"/>`
    }
    let lead = ""
    if (twoTerminal) {
      const diode = /^D/.test(part.designRef) || part.kind === "simple_diode"
      if (diode)
        lead =
          band(-0.24, 0.24, 0.8, "#e7e7e7") +
          band(0.24, 0.44, 0.82, "#4c4c4c") +
          band(0.44, 0.53, 0.9, "#252525")
      else
        lead =
          band(-0.08, 0.33, 0.97, "#4c4c4c") + band(0.33, 0.53, 0.97, "#252525")
    } else if (connector) {
      lead =
        band(-0.5, 0.5, 1, "#c3c3c3") +
        (length < 1 ? band(-0.36, 0.1, 0.72, "#e7e7e7") : "") +
        band(0.05, 0.56, 1, "#252525") +
        band(0.05, 0.41, 0.72, "#4c4c4c")
    } else if (exposed && pads.length > 5) {
      lead = band(-0.5, 0, 1, "#c3c3c3") + band(0, 0.56, 1, "#4c4c4c")
    } else if (dualRow && length > 1.2) {
      lead =
        band(-0.27, 0.125, 0.8, "#e7e7e7") +
        band(0.125, 0.39, 0.8, "#a0a0a0") +
        band(0.39, 0.52, 0.8, "#252525")
    } else if (pads.length === 3) {
      lead =
        band(-0.25, 0.1, 0.77, "#e7e7e7") +
        band(0.1, 0.31, 0.77, "#a0a0a0") +
        band(0.31, 0.51, 0.77, "#252525")
    }
    if (lead)
      svg += `<g transform="translate(${x} ${y}) rotate(${horizontal ? (direction > 0 ? 0 : 180) : direction * 90})">${lead}</g>`
  }
  return svg
}

function substrate({ elements, board, project, scale, side }) {
  const box = ([x, y], w, h, fill, r = 0, angle = 0) =>
    `<rect x="${x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" rx="${r}" fill="${fill}" transform="rotate(${angle} ${x} ${y})"/>`
  let mask = board.outline?.length
    ? `<polygon points="${board.outline.map(project).join(" ")}" fill="#0f6709"/>`
    : box(
        project(board.center),
        board.width * scale,
        board.height * scale,
        "#0f6709",
      )
  let copper = "",
    pads = "",
    drills = ""
  for (const e of elements) {
    if (e.type === "pcb_trace") {
      for (const [i, p] of e.route.entries()) {
        const q = e.route[i - 1]
        if (
          p.layer !== side ||
          q?.layer !== side ||
          p.route_type !== "wire" ||
          q.route_type !== "wire"
        )
          continue
        copper += `<path d="M${project(q)} L${project(p)}" stroke="#517f15" stroke-width="${p.width * scale + 0.72}" stroke-linecap="round"/>`
      }
      continue
    }
    if (
      !["pcb_via", "pcb_hole", "pcb_plated_hole", "pcb_smtpad"].includes(
        e.type,
      ) ||
      (e.layer && e.layer !== side)
    )
      continue
    if (!Number.isFinite(e.x) || !Number.isFinite(e.y)) continue
    const xy = project(e),
      via = e.type === "pcb_via"
    const d = e.outer_diameter ?? 2 * e.radius
    const w = (e.width ?? e.outer_width ?? d) * scale,
      h = (e.height ?? e.outer_height ?? d) * scale
    if (Number.isFinite(w + h))
      pads += box(
        xy,
        w + (via ? 0.75 : 1.9),
        h + (via ? 0.75 : 1.9),
        via ? "#517f15" : "#c3c3c3",
        via || ["circle", "oval", "pill"].includes(e.shape)
          ? Math.min(w, h) / 2
          : 0,
        (side === "top" ? -1 : 1) * (e.ccw_rotation ?? 0),
      )
    if (e.hole_width && e.hole_height) {
      drills += box(
        xy,
        e.hole_width * scale,
        e.hole_height * scale,
        "white",
        (Math.min(e.hole_width, e.hole_height) * scale) / 2,
        (side === "top" ? -1 : 1) * (e.ccw_rotation ?? 0),
      )
    }
    if (e.hole_diameter)
      drills += `<circle cx="${xy[0]}" cy="${xy[1]}" r="${(e.hole_diameter * scale) / 2}" fill="white"/>`
  }
  return mask + copper + pads + drills
}

export function renderAssembly(ctx) {
  const { selected, project, width, height, scale, polarity } = ctx
  const { png, missing, visible } = renderMeshes(ctx)
  if (!visible.size) throw Error("No matching CAD geometry in frame")
  const warnings = missing.map((ref) => ref + ": missing CAD geometry")
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}"><rect width="100%" height="100%" fill="white"/>`
  svg += substrate(ctx)
  svg += `<image width="${width}" height="${height}" xlink:href="data:image/png;base64,${png.toString("base64")}"/>`
  for (const part of ctx.parts)
    if (visible.has(part.pcb_component_id))
      svg += terminals(part, project, scale)
  const markers = []
  let signs = ""
  for (const p of selected) {
    if (!visible.has(p.pcb_component_id)) continue
    const { ref, designRef } = p
    const across = p.pads.length === 3
    const rotation = p.rotation ?? 0
    const shift = scale * (Math.max(p.width, p.height) > 6 ? 0.34 : 0.16)
    const angle = (rotation * Math.PI) / 180
    const [x, y] = project(p.center)
    svg += lettering(
      ref,
      x + shift * Math.cos(angle),
      y - shift * Math.sin(angle),
      (across ? p.height : p.width) * scale,
      (across ? p.width : p.height) * scale,
      scale,
      p.rotation ?? 0,
    )
    const { marks = [], warning } = resolve(
      p,
      Object.hasOwn(polarity, designRef) ? polarity[designRef] : undefined,
    )
    if (warning) warnings.push(ref + ": " + warning)
    for (const { pad, symbol } of marks) {
      const [cx, cy] = project(pad)
      const pin = symbol === "1"
      const radius =
        scale *
        (pin
          ? p.pads.length > 6
            ? 0.28
            : p.pads.length === 4
              ? 0.23
              : 0.16
          : Math.min(0.39, Math.min(p.width, p.height) * 0.49))
      if (
        cx < radius ||
        cy < radius ||
        cx + radius > width ||
        cy + radius > height
      ) {
        const reason =
          cx < 0 || cy < 0 || cx >= width || cy >= height
            ? "center off-image"
            : "clipped by crop"
        warnings.push(
          ref +
            " " +
            symbol +
            " marker omitted (" +
            reason +
            "), increase padding",
        )
        continue
      }
      if (radius < 2) warnings.push(ref + ": zoom in to read markers")
      markers.push({
        ref,
        id: p.pcb_component_id,
        pin: pad.pin,
        symbol,
        x: pad.x,
        y: pad.y,
        cx,
        cy,
      })
      signs += pin
        ? `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="red"/>`
        : `<path d="M${cx - radius} ${cy}h${radius * 2}${symbol === "+" ? " M" + cx + " " + (cy - radius) + "v" + radius * 2 : ""}" stroke="red" stroke-width="${radius * 0.52}"/>`
    }
  }
  svg += signs + "</svg>"
  return {
    png: new Resvg(svg, { shapeRendering: 1, imageRendering: 1 })
      .render()
      .asPng(),
    markers,
    warnings,
    refs: selected.map((p) => p.ref),
  }
}
