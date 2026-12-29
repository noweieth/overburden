import type { Nano } from '../ledger/types.ts'

export function dollars(nano: Nano): string {
  const value = nano / 1e9
  if (value === 0) return '$0'
  if (value < 0.0005) return '<$0.001'
  if (value < 0.0095) return `$${value.toFixed(3)}`
  if (value < 1000) return `$${value.toFixed(2)}`
  return `$${Math.round(value).toLocaleString('en-US')}`
}

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** 940, 9.4K, 94K, 940K, 9.4M, 94M. */
export function tokens(count: number): string {
  if (count < 1000) return String(count)
  if (count < 9950) return `${(count / 1000).toFixed(1)}K`
  if (count < 999_500) return `${Math.round(count / 1000)}K`
  if (count < 9_950_000) return `${(count / 1e6).toFixed(1)}M`
  if (count < 999_500_000) return `${Math.round(count / 1e6)}M`
  return `${(count / 1e9).toFixed(1)}B`
}

export const count = (value: number) => value.toLocaleString('en-US')

/** "1 call", "2 calls". */
export const plural = (value: number, word: string, many = `${word}s`) =>
  `${count(value)} ${value === 1 ? word : many}`

export const percent = (part: number, whole: number) =>
  whole ? `${Math.round((part / whole) * 100)}%` : '0%'

export function bytes(size: number): string {
  if (size < 1e6) return `${Math.max(1, Math.round(size / 1e3))} KB`
  if (size < 1e9) return `${Math.round(size / 1e6)} MB`
  return `${(size / 1e9).toFixed(1)} GB`
}

const clockFormat = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })
const dayFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })
const yearFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

export const clock = (time: number) => clockFormat.format(time)

export function day(time: number, now = Date.now()): string {
  const sameYear = new Date(time).getFullYear() === new Date(now).getFullYear()
  return (sameYear ? dayFormat : yearFormat).format(time)
}

/** "35 min", "2.5 h", "3 days". */
export function duration(milliseconds: number): string {
  const minutes = Math.round(milliseconds / 60_000)
  if (minutes < 60) return `${Math.max(1, minutes)} min`
  const hours = minutes / 60
  if (hours >= 48) return `${Math.round(hours / 24)} days`
  return `${hours < 10 ? Number(hours.toFixed(1)) : Math.round(hours)} h`
}

/** "claude-opus-5-6" becomes "Opus 5.6", and "gpt-6.3-astra" "GPT-6.3 Astra". */
export function modelName(model: string): string {
  const claude = /claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?!\d)/.exec(model)
  if (claude) return `${capital(claude[1])} ${claude[2]}${claude[3] ? `.${claude[3]}` : ''}`
  const gpt = /^gpt-([\d.]+)(?:-([a-z]+))?/.exec(model)
  if (gpt) return `GPT-${gpt[1]}${gpt[2] ? ` ${capital(gpt[2])}` : ''}`
  return model
}

const capital = (word: string) => word[0].toUpperCase() + word.slice(1)
