import { Resvg } from "@resvg/resvg-js"
import { lineAlphabet } from "@tscircuit/alphabet"
import { renderMeshes } from "./meshes.js"
import { resolve } from "./orientation.js"

// Single-stroke lettering remains legible on small package tops.
function lettering(ref, x, y, w, h, scale, rotation) {
  const vertical =
      Math.max(w, h) / Math.min(w, h) > 1.1 ? h > w : rotation % 180 !== 0,
    length = (vertical ? h : w) * 0.9
  const size = Math.min(
    (vertical ? w : h) * 1.35,
    Math.max(w, h) > 6 * scale ? 1.44 * scale : 0.76 * scale,
  )
  if (size < 4) return ""
  const advance = Math.min(size * 0.41, length / ref.length)
  let paths = ""
  for (const [i, ch] of [...ref.toUpperCase()].entries()) {
    const strokes = lineAlphabet[ch] ?? lineAlphabet["?"]
    if (!strokes) throw Error("Unsupported label character: " + ch)
    const X = (u) => (i - ref.length / 2) * advance + u * advance
    const Y = (v) => (0.39 - v) * size
    for (const p of strokes)
      paths += "M" + X(p.x1) + " " + Y(p.y1) + "L" + X(p.x2) + " " + Y(p.y2)
  }
  return `<path transform="translate(${x} ${y}) rotate(${vertical ? -90 : 0})" d="${paths}" fill="none" stroke="#ccc" stroke-width="${Math.max(1, scale * 0.027)}"/>`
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
        copper += `<path d="M${project(q)} L${project(p)}" stroke="#517f15" stroke-width="${p.width * scale}" stroke-linecap="round"/>`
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
        w,
        h,
        via ? "#517f15" : "#c3c3c3",
        via || ["circle", "oval", "pill"].includes(e.shape)
          ? Math.min(w, h) / 2
          : 0,
        (side === "top" ? -1 : 1) * (e.ccw_rotation ?? 0),
      )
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
  const markers = []
  let signs = ""
  for (const p of selected) {
    if (!visible.has(p.pcb_component_id)) continue
    const { ref, designRef } = p
    svg += lettering(
      ref,
      ...project(p.center),
      p.width * scale,
      p.height * scale,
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
    png: new Resvg(svg).render().asPng(),
    markers,
    warnings,
    refs: selected.map((p) => p.ref),
  }
}
