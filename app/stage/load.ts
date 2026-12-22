import pilesUrl from './piles.bin?url'
import { unpackPiles } from './piles.ts'
import type { Pile } from './piles.ts'

/** Fetches the recorded falls. The file is gzip inside, whatever the server does. */
export async function loadPiles(): Promise<Pile[]> {
  const response = await fetch(pilesUrl)
  if (!response.ok || !response.body) throw new Error(`The heaps did not load: ${response.status}`)
  const data = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  return unpackPiles(new Int16Array(data))
}
