import { createHash, type Hash } from 'node:crypto'
import type { Hasher } from '../log/sha256.ts'

/** SHA-256 with the processor's own instructions. */
export class NodeHasher implements Hasher {
  #hash: Hash = createHash('sha256')

  update(text: string): NodeHasher {
    this.#hash.update(text)
    return this
  }

  digest(ending = ''): string {
    return this.#hash.copy().update(ending).digest('hex')
  }
}
