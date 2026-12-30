export type Bounds = readonly [number, number, number, number]
export type Side = "top" | "bottom"
export interface PlacementOptions {
  side?: Side
  refs?: readonly string[]
  region?: Bounds
  padding?: number
  width?: number
  polarity?: Record<string, { plus: number; minus: number }>
  background?: { png: import("node:buffer").Buffer; bounds: Bounds; side: Side }
}
export interface Marker {
  ref: string
  id: string
  symbol: "+" | "−" | "1"
  pin?: number
  x: number
  y: number
  cx: number
  cy: number
}
export function renderPlacementImage(
  elements: readonly { type: string }[],
  options?: PlacementOptions,
): {
  png: import("node:buffer").Buffer
  markers: Marker[]
  warnings: string[]
  refs: string[]
}
