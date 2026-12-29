/** Random numbers that are the same every time. */
export class Random {
  #state: number

  constructor(seed: number) {
    this.#state = seed
  }

  /** From 0 to 1. */
  next(): number {
    this.#state = (this.#state + 0x6d2b79f5) | 0
    let t = Math.imul(this.#state ^ (this.#state >>> 15), 1 | this.#state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  /** Normally distributed around 0. */
  normal(): number {
    return Math.sqrt(-2 * Math.log(1 - this.next())) * Math.cos(2 * Math.PI * this.next())
  }

  between(least: number, most: number): number {
    return least + this.next() * (most - least)
  }

  id(length: number, letters = '0123456789abcdef'): string {
    return Array.from({ length }, () => letters[Math.floor(this.next() * letters.length)]).join('')
  }

  uuid(): string {
    return [8, 4, 4, 4, 12].map((length) => this.id(length)).join('-')
  }
}

export const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
