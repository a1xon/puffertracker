// Works out how the puffers fall and pile up, and writes app/stage/piles.bin. Run it with `npm run piles`
// after changing app/stage/physics.ts or app/stage/shapes.ts.
import { writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { Worker, isMainThread, parentPort } from 'node:worker_threads'
import { gzipSync } from 'node:zlib'
import { buildPile } from '../app/stage/physics.ts'
import type { Drop } from '../app/stage/physics.ts'
import { packPiles } from '../app/stage/piles.ts'

/** One for each usual guest, so that no two plates look the same. */
const PILES = 12
/** More than anyone can eat: 30 puffers are 7500 kcal. */
const PUFFERS = 30

if (isMainThread) {
  const piles: Drop[][] = []
  let next = 0
  const work = async () => {
    const worker = new Worker(new URL(import.meta.url))
    while (next < PILES) {
      const seed = next++
      worker.postMessage(seed)
      piles[seed] = await new Promise<Drop[]>((resolve, reject) => {
        worker.once('message', resolve)
        worker.once('error', reject)
      })
      console.log(`Pile ${seed + 1} of ${PILES} is done`)
    }
    await worker.terminate()
  }
  // Leaves some of the computer free for other work.
  await Promise.all(Array.from({ length: Math.min(PILES, Math.max(1, availableParallelism() - 4)) }, work))
  const data = packPiles(piles)
  const file = gzipSync(new Uint8Array(data.buffer), { level: 9 })
  writeFileSync(new URL('../app/stage/piles.bin', import.meta.url), file)
  console.log(`Wrote app/stage/piles.bin, ${Math.round(file.length / 1024)} kB`)
} else {
  parentPort!.on('message', (seed: number) => parentPort!.postMessage(buildPile(seed, PUFFERS)))
}
