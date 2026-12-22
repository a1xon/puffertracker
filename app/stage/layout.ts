// Where the plates stand and where the camera looks from. Pure numbers, so it can be tested.
import { PLATE_RADIUS, PLATE_TOP } from './shapes.ts'

/** Camera angle above the table. 90° is straight from above, where a heap would look flat. */
export const CAMERA_ANGLE = 60 * Math.PI / 180

const COLUMN_WIDTH = 3.75
/** Free table in front of a plate for the guest's name. */
export const LABEL_DEPTH = 1.25
const GAP = 0.45

export interface Spot {
  x: number
  z: number
}

export interface TableLayout {
  spots: Spot[]
  columns: number
}

/** The most room upwards that a heap of this many puffers needs. */
export const heapHeight = (count: number) => PLATE_TOP + (count ? 0.3 + 0.09 * count : 0)

/** How much table a heap hides behind the middle of its plate. */
const hidden = (count: number) => Math.max(PLATE_RADIUS, 0.8 + heapHeight(count) / Math.tan(CAMERA_ANGLE))

function rowDepths(counts: number[], columns: number): number[] {
  const depths: number[] = []
  for (let start = columns; start < counts.length; start += columns) {
    const tallest = Math.max(...counts.slice(start, start + columns))
    depths.push(PLATE_RADIUS + LABEL_DEPTH + GAP + hidden(tallest))
  }
  return depths
}

/** Width and height of the picture that shows the whole table with this many columns. */
function pictureSize(counts: number[], columns: number) {
  const depth = rowDepths(counts, columns).reduce((sum, value) => sum + value, 0)
  return {
    width: Math.min(columns, Math.max(1, counts.length)) * COLUMN_WIDTH,
    height: (depth + PLATE_RADIUS * 2 + LABEL_DEPTH) * Math.sin(CAMERA_ANGLE) + heapHeight(counts[0] ?? 0) * Math.cos(CAMERA_ANGLE),
  }
}

/** The shape a page that scrolls should give the table, so that it has no empty space. */
export function tableAspect(counts: number[], columns: number): number {
  const { width, height } = pictureSize(counts, columns)
  return width / height
}

/**
 * Plates in rows, best guest first. The big heaps end up in the back row, where they hide nobody,
 * and every row leaves enough room for the heaps in front of it.
 */
export function layOutTable(counts: number[], aspect: number): TableLayout {
  let best = { columns: 1, scale: 0 }
  for (let columns = 1; columns <= Math.max(1, counts.length); columns++) {
    const { width, height } = pictureSize(counts, columns)
    const scale = Math.min(aspect / width, 1 / height)
    if (scale > best.scale * 1.001) best = { columns, scale }
  }

  const { columns } = best
  const depths = rowDepths(counts, columns)
  const spots: Spot[] = []
  let z = 0
  for (let row = 0; row * columns < counts.length; row++) {
    if (row > 0) z += depths[row - 1]!
    const inRow = Math.min(columns, counts.length - row * columns)
    for (let column = 0; column < inRow; column++) spots.push({ x: (column - (inRow - 1) / 2) * COLUMN_WIDTH, z })
  }
  return { spots, columns }
}
