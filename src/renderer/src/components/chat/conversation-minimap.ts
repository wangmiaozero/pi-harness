import { stripDeliveryMarker } from '@shared/workspace/session-input'
import type { AgentMessage } from '@shared/types/workspace'
import { stripImageMetadataSuffix } from '@shared/workspace/image-attachments'

export interface MinimapMessage {
  key: string
  message: AgentMessage
}

export interface ConversationMinimapEntry {
  id: string
  role: 'user' | 'assistant'
  preview: string
}

export interface ConversationMinimapTurn {
  id: string
  entries: ConversationMinimapEntry[]
}

export const CONVERSATION_MINIMAP_PREVIEW_MAX_CHARS = 280

/** Keep navigation available for a long single exchange with two destinations. */
export function shouldRenderConversationMinimap(input: {
  turns: readonly ConversationMinimapTurn[]
  overflows: boolean
}): boolean {
  return input.overflows && (input.turns.length > 1 || input.turns[0]?.entries.length === 2)
}

/** Plain text of a message: user strings or text blocks; tool noise stays out. */
export function messageTextContent(message: AgentMessage): string {
  const content: unknown = (message as { content?: unknown }).content
  if (typeof content === 'string') return stripDeliveryMarker(content).trim()
  if (!Array.isArray(content)) return ''
  const hasImages = content.some(
    (block) => block && typeof block === 'object' && (block as { type?: unknown }).type === 'image'
  )
  const parts: string[] = []
  for (const block of content) {
    if (
      block &&
      typeof block === 'object' &&
      (block as { type?: unknown }).type === 'text' &&
      typeof (block as { text?: unknown }).text === 'string'
    ) {
      const text = stripImageMetadataSuffix(stripDeliveryMarker((block as { text: string }).text), hasImages).trim()
      if (text) parts.push(text)
    }
  }
  return parts.join('\n\n').trim()
}

function appendPreview(current: string, next: string): string {
  if (!next || current.length >= CONVERSATION_MINIMAP_PREVIEW_MAX_CHARS) {
    return current
  }
  return `${current}${current ? '\n\n' : ''}${next}`.slice(
    0,
    CONVERSATION_MINIMAP_PREVIEW_MAX_CHARS
  )
}

/** Collect each prompt and the public reply fragments that follow it. */
export function buildConversationMinimapTurns(
  messages: readonly MinimapMessage[]
): ConversationMinimapTurn[] {
  const turns: ConversationMinimapTurn[] = []
  let turn: ConversationMinimapTurn | undefined
  let reply: ConversationMinimapEntry | undefined

  for (const { key, message } of messages) {
    if (message.role === 'user') {
      turn = {
        id: key,
        entries: [
          { id: key, role: 'user', preview: appendPreview('', messageTextContent(message)) }
        ]
      }
      turns.push(turn)
      reply = undefined
      continue
    }
    if (
      message.role !== 'assistant' ||
      (reply && reply.preview.length >= CONVERSATION_MINIMAP_PREVIEW_MAX_CHARS)
    ) {
      continue
    }
    const content = messageTextContent(message)
    if (!content) continue
    if (reply) {
      reply.preview = appendPreview(reply.preview, content)
    } else {
      reply = { id: key, role: 'assistant', preview: appendPreview('', content) }
      if (!turn) {
        turn = { id: key, entries: [] }
        turns.push(turn)
      }
      turn.entries.push(reply)
    }
  }

  return turns
}
