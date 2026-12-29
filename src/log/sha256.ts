/** A hash that can be read before all the text is in. */
export interface Hasher {
  update(text: string): Hasher
  /** The hash, in hex, of everything so far and `ending`. Later updates continue without the ending. */
  digest(ending?: string): string
}

const K = new Uint32Array(64)
const START = new Uint32Array(8)
{
  // The fractional parts of the cube and square roots of the first 64 primes.
  const fraction = (x: number) => ((x - Math.floor(x)) * 2 ** 32) | 0
  let found = 0
  for (let n = 2; found < 64; n++) {
    let prime = true
    for (let d = 2; d * d <= n; d++) if (n % d === 0) prime = false
    if (!prime) continue
    if (found < 8) START[found] = fraction(n ** (1 / 2))
    K[found++] = fraction(n ** (1 / 3))
  }
}

const encoder = new TextEncoder()

/** SHA-256 for browsers, whose own version only works asynchronously. */
export class Sha256 implements Hasher {
  #state = new Uint32Array(START)
  #block = new Uint8Array(64)
  #filled = 0
  #length = 0

  update(text: string): Sha256 {
    const bytes = encoder.encode(text)
    this.#length += bytes.length
    let at = 0
    if (this.#filled) {
      at = Math.min(64 - this.#filled, bytes.length)
      this.#block.set(bytes.subarray(0, at), this.#filled)
      this.#filled += at
      if (this.#filled < 64) return this
      compress(this.#state, this.#block, 0)
      this.#filled = 0
    }
    for (; at + 64 <= bytes.length; at += 64) compress(this.#state, bytes, at)
    this.#block.set(bytes.subarray(at))
    this.#filled = bytes.length - at
    return this
  }

  digest(ending = ''): string {
    if (ending) return this.#copy().update(ending).digest()
    const state = new Uint32Array(this.#state)
    const tail = new Uint8Array(this.#filled < 56 ? 64 : 128)
    tail.set(this.#block.subarray(0, this.#filled))
    tail[this.#filled] = 0x80
    new DataView(tail.buffer).setBigUint64(tail.length - 8, BigInt(this.#length) * 8n)
    for (let at = 0; at < tail.length; at += 64) compress(state, tail, at)
    return Array.from(state, (word) => word.toString(16).padStart(8, '0')).join('')
  }

  #copy(): Sha256 {
    const copy = new Sha256()
    copy.#state.set(this.#state)
    copy.#block.set(this.#block)
    copy.#filled = this.#filled
    copy.#length = this.#length
    return copy
  }
}

const words = new Uint32Array(64)

function compress(state: Uint32Array, bytes: Uint8Array, at: number) {
  for (let i = 0; i < 16; i++, at += 4)
    words[i] = (bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]
  for (let i = 16; i < 64; i++) {
    const a = words[i - 15]
    const b = words[i - 2]
    const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3)
    const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10)
    words[i] = words[i - 16] + s0 + words[i - 7] + s1
  }
  let [a, b, c, d, e, f, g, h] = state
  for (let i = 0; i < 64; i++) {
    const s1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))
    const t1 = (h + s1 + ((e & f) ^ (~e & g)) + K[i] + words[i]) | 0
    const s0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))
    const t2 = (s0 + ((a & b) ^ (a & c) ^ (b & c))) | 0
    h = g
    g = f
    f = e
    e = (d + t1) | 0
    d = c
    c = b
    b = a
    a = (t1 + t2) | 0
  }
  state[0] += a
  state[1] += b
  state[2] += c
  state[3] += d
  state[4] += e
  state[5] += f
  state[6] += g
  state[7] += h
}
