import { NodeIO } from "@gltf-transform/core"
import { PNG } from "pngjs"

// Orthographic CPU rasterizer. The height buffer resolves overlapping leads,
// exposed pads and package bodies without relying on GLB primitive order.
function triangle(image, depth, a, b, c, shade) {
  const { width, height, data } = image
  const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])))
  const x1 = Math.min(width - 1, Math.ceil(Math.max(a[0], b[0], c[0])))
  const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])))
  const y1 = Math.min(height - 1, Math.ceil(Math.max(a[1], b[1], c[1])))
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    ex = c[0] - a[0],
    ey = c[1] - a[1]
  const det = dx * ey - dy * ex
  if (Math.abs(det) < 1e-8) return
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5 - a[0],
        py = y + 0.5 - a[1]
      const u = (px * ey - py * ex) / det,
        v = (dx * py - dy * px) / det
      if (u < 0 || v < 0 || u + v > 1) continue
      const i = y * width + x,
        z = a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2])
      if (z < depth[i]) continue
      depth[i] = z
      data[4 * i] = data[4 * i + 1] = data[4 * i + 2] = shade
      data[4 * i + 3] = 255
    }
}

export async function readAssembly(glb) {
  const doc = await new NodeIO().readBinary(glb)
  const models = new Map()
  for (const node of doc.getRoot().listNodes()) {
    const id = node.getExtras().tscircuit?.pcb_component_id
    if (!id || !node.getMesh()) continue
    if (!models.has(id)) models.set(id, [])
    models.get(id).push(node)
  }
  if (!models.size)
    throw Error("Expected a circuit-json-to-gltf GLB with component IDs")
  return models
}

export function renderMeshes({
  models,
  parts,
  side,
  width,
  height,
  project,
  scale,
}) {
  const image = new PNG({ width, height })
  const depth = new Float32Array(width * height).fill(-Infinity)
  const visible = new Set()
  const missing = []
  for (const part of parts) {
    const id = part.pcb_component_id
    const [px, py] = project(part.center)
    if (
      px + part.width * scale < 0 ||
      py + part.height * scale < 0 ||
      px - part.width * scale > width ||
      py - part.height * scale > height
    )
      continue
    const nodes = models.get(id)
    if (!nodes) {
      missing.push(part.ref)
      continue
    }
    for (const node of nodes) {
      const m = node.getWorldMatrix()
      // circuit-json-to-gltf stores (-boardX, elevation, boardY), in mm.
      const point = ([x, y, z]) => {
        const X = -(m[0] * x + m[4] * y + m[8] * z + m[12])
        const Y = m[2] * x + m[6] * y + m[10] * z + m[14]
        const Z = m[1] * x + m[5] * y + m[9] * z + m[13]
        return [...project({ x: X, y: Y }), side === "top" ? Z : -Z]
      }
      const primitives = node.getMesh().listPrimitives()
      const meshes = primitives.map((primitive) => {
        const pos = primitive.getAttribute("POSITION")
        const points = Array.from({ length: pos.getCount() }, (_, i) =>
          point(pos.getElement(i, [])),
        )
        return {
          points,
          indices: primitive.getIndices()?.getArray(),
          color: primitive.getMaterial()?.getBaseColorFactor() ?? [0, 0, 0],
        }
      })
      const bounds = [Infinity, Infinity, -Infinity, -Infinity, -Infinity]
      for (const { points } of meshes)
        for (const [x, y, z] of points) {
          bounds[0] = Math.min(bounds[0], x)
          bounds[1] = Math.min(bounds[1], y)
          bounds[2] = Math.max(bounds[2], x)
          bounds[3] = Math.max(bounds[3], y)
          bounds[4] = Math.max(bounds[4], z)
        }
      if (
        px < bounds[0] - scale ||
        px > bounds[2] + scale ||
        py < bounds[1] - scale ||
        py > bounds[3] + scale
      )
        throw Error("GLB placement differs from Circuit JSON for " + part.ref)
      for (const { points, indices, color } of meshes) {
        const passive =
          ["simple_resistor", "simple_capacitor"].includes(part.kind) ||
          /^Y/.test(part.designRef)
        const metal = meshes.length > 1 && Math.min(...color.slice(0, 3)) > 0.6
        for (let i = 0; i < (indices?.length ?? points.length); i += 3) {
          const a = points[indices?.[i] ?? i],
            b = points[indices?.[i + 1] ?? i + 1],
            c = points[indices?.[i + 2] ?? i + 2]
          const top = Math.max(a[2], b[2], c[2])
          const low = top < bounds[4] - 0.3
          const sloped =
            Math.max(a[2], b[2], c[2]) - Math.min(a[2], b[2], c[2]) > 0.015
          // Flatten model artwork (including generic polarity stripes) into the
          // placement palette. Low faces of single-material ICs expose the leads.
          const contact =
            metal ||
            (meshes.length === 1 &&
              low &&
              part.pads.length >= 3 &&
              !/^J/.test(part.designRef))
          triangle(
            image,
            depth,
            a,
            b,
            c,
            passive
              ? metal
                ? 76
                : 20
              : contact
                ? sloped
                  ? 160
                  : 231
                : sloped
                  ? 37
                  : 20,
          )
        }
      }
      visible.add(id)
    }
  }
  return { png: PNG.sync.write(image), visible, missing }
}
