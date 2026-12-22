// Reads and writes `piles.bin`: the falls of all puffers, worked out beforehand by `npm run piles`.
import type { Drop, Pose } from './physics.ts'

const VALUES = 14
const PLACE_SCALE = 8000
const TURN_SCALE = 32767
const BEND_SCALE = 32767 / 0.25
const SIZE_SCALE = 10000
const scaleOf = (value: number) => value < 3 ? PLACE_SCALE : value < 7 ? TURN_SCALE : BEND_SCALE

/** A list of numbers: how many piles, then for every pile how many drops, then the drops. */
export function packPiles(piles: Drop[][]): Int16Array {
  const out: number[] = [piles.length]
  for (const drops of piles) {
    out.push(drops.length)
    for (const drop of drops) {
      out.push(drop.shape, Math.round(drop.size * SIZE_SCALE), drop.frames[0]!.length, drop.moving.length, ...drop.moving)
      // Each number is stored as the change since the frame before, which compresses well.
      for (const poses of drop.frames) {
        for (let value = 0; value < VALUES; value++) {
          let previous = 0
          for (const pose of poses) {
            const now = Math.round(pose[value]! * scaleOf(value))
            out.push(now - previous)
            previous = now
          }
        }
      }
    }
  }
  return Int16Array.from(out)
}

export function unpackPiles(data: Int16Array): Pile[] {
  let at = 0
  const next = () => data[at++]!
  return Array.from({ length: next() }, () => new Pile(Array.from({ length: next() }, () => {
    const shape = next()
    const size = next() / SIZE_SCALE
    const length = next()
    const moving = Array.from({ length: next() }, next)
    const frames = moving.map(() => {
      const poses = Array.from({ length }, () => new Float64Array(VALUES))
      for (let value = 0; value < VALUES; value++) {
        let now = 0
        // The sum has to wrap around like the numbers in the file.
        for (const pose of poses) pose[value] = (now = (now + next()) << 16 >> 16) / scaleOf(value)
      }
      return poses
    })
    return { shape, size, moving, frames }
  })))
}

/** One heap of puffers and how it came about. */
export class Pile {
  readonly drops: Drop[]
  /** After every drop, where each puffer lies. */
  private rests: Pose[][] = [[]]

  constructor(drops: Drop[]) {
    this.drops = drops
    for (const [index, drop] of drops.entries()) {
      const rest = [...this.rests[index]!]
      drop.moving.forEach((puffer, row) => { rest[puffer] = drop.frames[row]!.at(-1)! })
      this.rests.push(rest)
    }
  }

  get size(): number {
    return this.drops.length
  }

  /** The time the last of `count` puffers takes to fall and settle, in frames. */
  framesOf(count: number): number {
    return this.drops[count - 1]!.frames[0]!.length - 1
  }

  /** Where all puffers are after `count` drops, or `frame` frames into the last of them. */
  poses(count: number, frame = Infinity): Pose[] {
    const rest = this.rests[count]!
    if (count === 0 || frame >= this.framesOf(count)) return rest
    const drop = this.drops[count - 1]!
    const low = Math.floor(frame)
    const poses = [...this.rests[count - 1]!]
    drop.moving.forEach((puffer, row) => { poses[puffer] = blend(drop.frames[row]![low]!, drop.frames[row]![low + 1]!, frame - low) })
    return poses
  }

  /** Height of the heap, without the puffer that is still falling. */
  top(count: number): number {
    return Math.max(0, ...this.rests[count]!.map(pose => pose[1]!))
  }
}

function blend(a: Pose, b: Pose, t: number): Pose {
  const pose = new Float64Array(VALUES)
  const isOpposite = a[3]! * b[3]! + a[4]! * b[4]! + a[5]! * b[5]! + a[6]! * b[6]! < 0
  for (let value = 0; value < VALUES; value++) {
    const to = isOpposite && value > 2 && value < 7 ? -b[value]! : b[value]!
    pose[value] = a[value]! + (to - a[value]!) * t
  }
  const length = Math.hypot(pose[3]!, pose[4]!, pose[5]!, pose[6]!)
  for (let value = 3; value < 7; value++) pose[value]! /= length
  return pose
}
