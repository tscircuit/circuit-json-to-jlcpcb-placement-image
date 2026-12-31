import { createHash } from "node:crypto"
import { renderAssembly } from "./assembly.js"
import { Resvg } from "@resvg/resvg-js"
import { createRequire } from "node:module"
import { getParts, resolve } from "./orientation.js"
const font = createRequire(import.meta.url).resolve(
  "dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf",
)
const escape = (s) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
const bounds = ({ center: { x, y }, width: w, height: h }) => [
  x - w / 2,
  y - h / 2,
  x + w / 2,
  y + h / 2,
]
function valid(b) {
  if (
    !Array.isArray(b) ||
    b.length !== 4 ||
    !b.every(Number.isFinite) ||
    b[2] <= b[0] ||
    b[3] <= b[1]
  )
    throw Error("Expected [xmin,ymin,xmax,ymax] in mm")
  return b
}
// Resolve aliases before region filtering so a crop cannot mask a collision.
function applyAliases(parts, aliases) {
  if (!aliases || typeof aliases !== "object" || Array.isArray(aliases))
    throw Error(
      "Expected aliases to map design references to factory references",
    )
  const counts = new Map()
  for (const { ref } of parts) counts.set(ref, (counts.get(ref) ?? 0) + 1)
  const targets = new Set()
  for (const [source, target] of Object.entries(aliases)) {
    if (!counts.has(source)) throw Error("Unknown design reference: " + source)
    if (counts.get(source) !== 1)
      throw Error("Ambiguous design reference: " + source)
    if (typeof target !== "string" || !target || /[\s,]/.test(target))
      throw Error("Invalid factory reference for " + source)
    if (targets.has(target) || (source !== target && counts.has(target)))
      throw Error("Factory reference collision: " + target)
    targets.add(target)
  }
  return parts.map((part) => ({
    ...part,
    designRef: part.ref,
    ref: Object.hasOwn(aliases, part.ref) ? aliases[part.ref] : part.ref,
  }))
}

const digest = (value) => createHash("sha256").update(value).digest("hex")

export async function generatePlacementAssembly(elements) {
  // Capture the exact input before asynchronous model loading.
  const json = JSON.stringify(elements)
  const { convertCircuitJsonToGltf } = await import("circuit-json-to-gltf")
  const glb = new Uint8Array(
    await convertCircuitJsonToGltf(JSON.parse(json), {
      format: "glb",
      showBoundingBoxes: false,
      renderBoardTextures: false,
    }),
  )
  return {
    glb,
    manifest: { circuitSha256: digest(json), glbSha256: digest(glb) },
  }
}

export async function renderPlacementImage3D(elements, options = {}) {
  const { glb, loadModels = false, background, manifest } = options
  if (
    background ||
    Boolean(glb) === Boolean(loadModels) ||
    (loadModels && manifest !== undefined)
  )
    throw Error("Supply a GLB with optional manifest or enable loadModels")
  const assembly = loadModels
    ? await generatePlacementAssembly(elements)
    : { glb, manifest }
  if (assembly.manifest !== undefined) {
    if (assembly.manifest?.circuitSha256 !== digest(JSON.stringify(elements)))
      throw Error(
        "Circuit JSON does not match the assembly manifest. Regenerate the GLB.",
      )
    if (assembly.manifest.glbSha256 !== digest(assembly.glb))
      throw Error(
        "GLB does not match the assembly manifest. Regenerate the GLB.",
      )
  }
  const { readAssembly } = await import("./meshes.js")
  const result = render(elements, options, await readAssembly(assembly.glb))
  if (assembly.manifest === undefined)
    result.warnings.unshift(
      "Unbound external GLB: revision and orientation unverified. Matching IDs and centers cannot detect a 180° rotation. Use --load-models or a matching generation manifest.",
    )
  return result
}

export function renderPlacementImage(elements, options = {}) {
  return render(elements, options)
}

function render(elements, options, models) {
  const {
    side = "top",
    refs,
    region,
    padding = 3,
    width = 1600,
    polarity = {},
    aliases = {},
    background,
  } = options
  if (
    !["top", "bottom"].includes(side) ||
    !Number.isInteger(width) ||
    width < 320 ||
    width > 8192 ||
    !Number.isFinite(padding) ||
    padding < 0
  )
    throw Error("Invalid side, width or padding")
  if (refs && (!Array.isArray(refs) || !refs.length))
    throw Error("Expected nonempty refs array")
  const board = elements.find((e) => e.type === "pcb_board")
  if (!board) throw Error("Missing pcb_board")
  const parts = applyAliases(getParts(elements, side), aliases)
  if (region) valid(region)
  const selected = parts.filter(
    ({ ref, center: { x, y } }) =>
      (!refs || refs.includes(ref)) &&
      (!region ||
        (x >= region[0] && x <= region[2] && y >= region[1] && y <= region[3])),
  )
  for (const ref of refs ?? [])
    if (!selected.some((p) => p.ref === ref))
      throw Error("No matching placement for " + ref)
  const boxes = selected.map(bounds)
  const frame = valid(
    region ??
      (refs
        ? boxes.reduce((a, b) => [
            Math.min(a[0], b[0]),
            Math.min(a[1], b[1]),
            Math.max(a[2], b[2]),
            Math.max(a[3], b[3]),
          ])
        : bounds(board)),
  )
  const [left, bottom, right, top] = frame
  const scale = width / (right - left + 2 * padding)
  const height = Math.ceil((top - bottom + 2 * padding) * scale)
  if (height > 8192 || height < 1)
    throw Error("Adjust width or crop for image height")
  const X = (x) => (side === "top" ? x - left : right - x) + padding
  const project = ({ x, y }) => [X(x) * scale, (top - y + padding) * scale]
  if (models)
    return renderAssembly({
      models,
      elements,
      board,
      parts,
      selected,
      side,
      project,
      scale,
      width,
      height,
      polarity,
    })
  const rect = ([x, y], w, h, fill, r = 2, extra = "") =>
    `<rect x="${x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${extra}/>`
  const text = (x, y, s, size, color) =>
    `<text x="${x}" y="${y + size * 0.35}" font-size="${size}" fill="${color}" text-anchor="middle">${escape(s)}</text>`
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" font-family="DejaVu Sans" font-weight="bold">
 <defs><linearGradient id="body" x2="0" y2="1"><stop stop-color="#474f59"/><stop offset=".15" stop-color="#2b3036"/><stop offset=".93" stop-color="#181e24"/><stop offset="1" stop-color="#080e12"/></linearGradient>
 <linearGradient id="metal"><stop stop-color="#969788"/><stop offset=".45" stop-color="#f2edda"/><stop offset="1" stop-color="#acafa7"/></linearGradient></defs>
 <rect width="100%" height="100%" fill="#101a23"/>`
  if (background) {
    const [l, b, r, t] = valid(background.bounds)
    if (
      background.side !== side ||
      !Buffer.isBuffer(background.png) ||
      background.png.toString("hex", 0, 8) !== "89504e470d0a1a0a"
    )
      throw Error("Expected matching side and PNG background")
    const w = background.png.readUInt32BE(16),
      h = background.png.readUInt32BE(20)
    if (Math.abs((w * (t - b)) / (r - l) - h) > 1.01)
      throw Error("Background aspect ratio does not match bounds")
    const [x, y] = project({ x: side === "top" ? l : r, y: t })
    svg += `<image x="${x}" y="${y}" width="${(r - l) * scale}" height="${(t - b) * scale}" preserveAspectRatio="none" xlink:href="data:image/png;base64,${background.png.toString("base64")}"/>`
  } else {
    svg += board.outline?.length
      ? `<polygon points="${board.outline.map(project).join(" ")}" fill="#11614f"/>`
      : rect(
          project(board.center),
          board.width * scale,
          board.height * scale,
          "#11614f",
          8,
        )
    for (const p of elements) {
      if (p.type === "pcb_trace")
        for (const [i, q] of p.route.entries()) {
          const prev = p.route[i - 1]
          if (
            q.layer !== side ||
            prev?.layer !== side ||
            q.route_type !== "wire" ||
            prev.route_type !== "wire"
          )
            continue
          svg += `<path d="M${project(prev)} L${project(q)}" stroke="#267661" stroke-width="${q.width * scale}" stroke-linecap="round"/>`
        }
      if (
        p.type === "pcb_hole" ||
        p.type === "pcb_via" ||
        p.type === "pcb_plated_hole" ||
        (p.type === "pcb_smtpad" && p.layer === side)
      ) {
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue
        const xy = project(p),
          d = p.outer_diameter ?? p.hole_diameter ?? 2 * p.radius
        const w = (p.width ?? p.outer_width ?? d) * scale,
          h = (p.height ?? p.outer_height ?? d) * scale
        if (Number.isFinite(w + h))
          svg += rect(
            xy,
            w,
            h,
            "url(#metal)",
            p.shape === "circle" ||
              p.type === "pcb_hole" ||
              p.type === "pcb_via"
              ? w / 2
              : 2,
            `transform="rotate(${(side === "top" ? -1 : 1) * (p.ccw_rotation ?? 0)} ${xy.join(" ")})"`,
          )
        if (p.hole_diameter)
          svg += `<circle cx="${xy[0]}" cy="${xy[1]}" r="${(p.hole_diameter * scale) / 2}" fill="#101a23"/>`
      }
    }
    for (const p of parts) {
      const [x, y] = project(p.center),
        w = p.width * scale,
        h = p.height * scale
      const bw = w * (w > h * 1.3 ? 0.66 : 0.81),
        bh = h * (h > w * 1.3 ? 0.66 : 0.81)
      svg +=
        rect([x + 2, y + 3], bw, bh, "#092b25", 4) +
        rect(
          [x, y],
          bw,
          bh,
          p.kind === "simple_capacitor" ? "#c29760" : "url(#body)",
          4,
        )
    }
  }
  const warnings = [],
    markers = [],
    labels = [],
    badges = []
  const occupied = selected.map((p) => {
    const [x, y] = project(p.center)
    return [x, y, p.width * scale + 8, p.height * scale + 8]
  })
  const fits = ([x, y, w, h]) =>
    x >= w / 2 &&
    y >= h / 2 &&
    x + w / 2 <= width &&
    y + h / 2 <= height &&
    !occupied.some(
      ([cx, cy, cw, ch]) =>
        Math.abs(x - cx) < (w + cw) / 2 && Math.abs(y - cy) < (h + ch) / 2,
    )
  occupied.push([55, 20, 100, 30])
  const yellow = "#ffdf44",
    ink = "#0b141d"
  for (const p of selected) {
    const [x, y] = project(p.center),
      w = p.width * scale,
      h = p.height * scale
    const { marks = [], warning } = resolve(
      p,
      Object.hasOwn(polarity, p.designRef) ? polarity[p.designRef] : undefined,
    )
    if (warning) warnings.push(p.ref + ": " + warning)
    const points = marks.map((m) => project(m.pad))
    const gap =
      points.length === 2
        ? Math.hypot(points[0][0] - points[1][0], points[0][1] - points[1][1])
        : Infinity
    const radius = Math.min(
      22,
      width * 0.023,
      gap * 0.4,
      Math.max(6, Math.min(w, h) * 0.37),
    )
    if (radius < 6) warnings.push(p.ref + ": zoom in to read markers")
    const size = Math.min(
      23,
      Math.max(10, w / (p.ref.length * 0.8 + 1)),
      width * 0.03,
    )
    const labelWidth = size * (p.ref.length * 0.83 + 1)
    const offset = h / 2 + size + 6
    const candidates = [
      [x, y + offset],
      [x, y - offset],
      [x + w / 2 + labelWidth / 2 + 8, y],
      [x - w / 2 - labelWidth / 2 - 8, y],
    ].map(([a, b]) => [a, b, labelWidth, size * 1.45])
    const location = candidates.find(fits)
    labels.push(
      rect(
        [x, y],
        w + 6,
        h + 6,
        "none",
        5,
        `stroke="${warning ? "#ff986d" : yellow}" stroke-width="2"`,
      ),
    )
    if (location) {
      occupied.push(location)
      labels.push(
        rect(location, labelWidth, size * 1.45, ink, 5),
        text(location[0], location[1], p.ref, size, "white"),
      )
    } else
      warnings.push(p.ref + ": label omitted; zoom in or select fewer refs")
    const strokeWidth = Math.min(3, radius * 0.15)
    const extent = radius + strokeWidth / 2
    marks.forEach(({ symbol, pad }, i) => {
      const [cx, cy] = points[i]
      // Keep the PNG and the returned markers in sync, including the border.
      if (
        cx < extent ||
        cy < extent ||
        cx + extent > width ||
        cy + extent > height
      ) {
        const outside = cx < 0 || cy < 0 || cx >= width || cy >= height
        const reason = outside ? "center off-image" : "clipped by crop"
        warnings.push(
          `${p.ref}: ${symbol} marker omitted (${reason}), increase padding or expand the region`,
        )
        return
      }
      markers.push({
        ref: p.ref,
        id: p.pcb_component_id,
        symbol,
        pin: pad.pin,
        x: pad.x,
        y: pad.y,
        cx,
        cy,
      })
      badges.push(
        `<circle cx="${cx}" cy="${cy}" r="${radius}" stroke="${ink}" stroke-width="${strokeWidth}" fill="${yellow}"/>`,
        text(cx, cy, symbol, 1.55 * radius, ink),
      )
    })
  }
  svg +=
    labels.join("") +
    badges.join("") +
    rect([55, 20], 98, 28, ink, 4) +
    text(55, 20, side.toUpperCase(), 16, "white") +
    "</svg>"
  const png = new Resvg(svg, {
    font: { loadSystemFonts: false, fontFiles: [font] },
  })
    .render()
    .asPng()
  return { png, markers, warnings, refs: selected.map((p) => p.ref) }
}
