import type { Piece } from '../ledger/ledger.ts'
import type { Kind } from '../ledger/types.ts'

export const KIND_NAMES: Record<Kind, string> = {
  tools: 'Tool definitions',
  system: 'System prompt',
  notes: 'Instructions and reminders',
  prompt: 'Your messages',
  thinking: 'Thinking',
  reply: 'Replies',
  call: 'Tool calls and edits',
  command: 'Command output',
  file: 'Files and searches',
  other: 'Web, servers and agents',
  summary: 'Compaction summaries',
  unknown: 'Not in the log',
}

/** What is there before the person writes anything. */
export const SETUP: readonly Kind[] = ['tools', 'system', 'notes']

export const sourceOf = ({ kind, source }: Pick<Piece, 'kind' | 'source'>) => source ?? KIND_NAMES[kind]
