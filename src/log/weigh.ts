/**
 * Guesses how many tokens a piece of content takes. The logs say how much each call added in total, so
 * these guesses only decide how a measured total is shared when a call added several pieces at once.
 */

// Tokens per character, fitted on results whose exact size is known.
const DIGIT = 1.05
const SPACE = 0.42
const LETTER = 0.34
const PUNCTUATION = 0.81
const OTHER = 1.22

const PER_CHARACTER = new Float64Array(128).map((_, code) => {
  if (code >= 48 && code <= 57) return DIGIT
  if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) return LETTER
  if (code === 32 || (code >= 9 && code <= 13)) return SPACE
  return PUNCTUATION
})

export function textTokens(text: string): number {
  let tokens = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    tokens += code < 128 ? PER_CHARACTER[code] : OTHER
  }
  return tokens
}

/** The system prompt and the tool definitions are plain English and take fewer tokens per character. */
export const PROMPT_TOKENS_PER_CHARACTER = 0.313
export const TOOL_TOKENS_PER_CHARACTER = 0.336

/** What an image costs when its size can't be read. */
const UNKNOWN_IMAGE = 1500

/** Tokens for a base64 image, from the width and height in its first bytes. */
export function imageTokens(base64: string | undefined): number {
  const size = base64 ? imageSize(base64) : null
  if (!size) return UNKNOWN_IMAGE
  return Math.max(1, (1.07 * size.width * size.height) / 750)
}

export function imageSize(base64: string): { width: number; height: number } | null {
  // Reads single bytes, because the image itself can be many megabytes long.
  const byte = (at: number) => {
    const from = Math.floor(at / 3) * 4
    const bits =
      (SIX_BITS[base64.charCodeAt(from)] << 18) |
      (SIX_BITS[base64.charCodeAt(from + 1)] << 12) |
      (SIX_BITS[base64.charCodeAt(from + 2)] << 6) |
      SIX_BITS[base64.charCodeAt(from + 3)]
    return (bits >> (16 - 8 * (at % 3))) & 255
  }
  const big = (at: number) => (byte(at) << 8) | byte(at + 1)
  const little = (at: number) => byte(at) | (byte(at + 1) << 8)
  const length = (base64.length / 4) * 3
  if (length < 30) return null

  // PNG
  if (big(0) === 0x8950) return { width: big(16) * 65536 + big(18), height: big(20) * 65536 + big(22) }
  // GIF
  if (big(0) === 0x4749) return { width: little(6), height: little(8) }
  // WebP, in its three variants
  if (big(0) === 0x5249 && big(8) === 0x5745) {
    const variant = byte(15)
    if (variant === 0x20) return { width: little(26) & 0x3fff, height: little(28) & 0x3fff }
    if (variant === 0x4c)
      return {
        width: (little(21) & 0x3fff) + 1,
        height: ((((little(23) << 16) | little(21)) >>> 14) % 0x4000) + 1,
      }
    return { width: (little(24) | (byte(26) << 16)) + 1, height: (little(27) | (byte(29) << 16)) + 1 }
  }
  // JPEG: a chain of segments, one of which holds the size.
  if (big(0) === 0xffd8) {
    for (let at = 2; at + 9 < length;) {
      const marker = byte(at + 1)
      if (byte(at) !== 0xff) return null
      const holdsSize = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)
      if (holdsSize) return { width: big(at + 7), height: big(at + 5) }
      at += marker === 0xff ? 1 : 2 + big(at + 2)
    }
  }
  return null
}

const SIX_BITS = new Uint8Array(128)
for (const [i, character] of [
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/',
].entries())
  SIX_BITS[character.charCodeAt(0)] = i
