import type {
  AgentMessage,
  AssistantContentBlock,
  AssistantMessage,
  ToolCallContent,
  ToolResultMessage
} from '@shared/types/workspace'
import type { MessageFileChanges } from './message-file-changes'
import { hasRenderableThinking } from './message-visibility'
import { ASK_USER } from '@shared/schemas/ask-user'

export interface HistoryItem {
  key: string
  message: AgentMessage
  entryId?: string
  fileChanges?: MessageFileChanges
  streaming?: boolean
}

export interface ToolResultEntry {
  message: ToolResultMessage
  entryId?: string
}

export type ToolResults = ReadonlyMap<string, ToolResultEntry>
export type ActivityKind = 'read' | 'search' | 'write' | 'edit' | 'command' | 'tool' | 'thinking'
export type PresentationItem =
  | { type: 'message'; key: string; item: HistoryItem }
  | { type: 'activity'; key: string; items: HistoryItem[] }

export function toolActivityKind(name: string): ActivityKind {
  switch (name.toLowerCase()) {
    case 'read':
      return 'read'
    case 'grep':
    case 'find':
    case 'ls':
      return 'search'
    case 'write':
      return 'write'
    case 'edit':
      return 'edit'
    case 'bash':
      return 'command'
    default:
      return 'tool'
  }
}

export function toolActivityTarget(block: ToolCallContent): string {
  const input = block.input
  for (const key of ['command', 'path', 'file_path', 'filePath', 'pattern', 'query', 'url']) {
    if (typeof input[key] === 'string' && input[key].trim()) {
      return input[key].replace(/\s+/g, ' ').trim()
    }
  }
  return ''
}

function isActivityBlock(block: AssistantContentBlock): boolean {
  return (block.type === 'toolCall' && block.toolName !== ASK_USER) || (block.type === 'thinking' && hasRenderableThinking(block))
}

export function isActivityOnly(item: HistoryItem): boolean {
  const message = item.message
  if (message.role !== 'assistant') {
    return (message.role === 'toolResult' && message.toolName !== ASK_USER) || message.role === 'bashExecution'
  }
  return (
    !item.fileChanges &&
    !message.errorMessage &&
    message.content.some(isActivityBlock) &&
    message.content.every(
      (block) =>
        block.type === 'thinking' ||
        (block.type === 'toolCall' && block.toolName !== ASK_USER) ||
        (block.type === 'text' && !block.text.trim())
    )
  )
}

function splitAssistantItem(item: HistoryItem): HistoryItem[] {
  const message = item.message
  if (message.role !== 'assistant' || isActivityOnly(item)) return [item]
  if (!message.content.some(isActivityBlock)) return [item]

  const segments: Array<{ activity: boolean; start: number; content: AssistantContentBlock[] }> = []
  message.content.forEach((block, index) => {
    if (block.type === 'text' && !block.text.trim()) return
    if (block.type === 'thinking' && !hasRenderableThinking(block)) return
    const activity = isActivityBlock(block)
    const previous = segments.at(-1)
    if (previous?.activity === activity) previous.content.push(block)
    else segments.push({ activity, start: index, content: [block] })
  })
  // Errors and file-change evidence remain visible even after a tool-only response.
  if ((message.errorMessage || item.fileChanges) && segments.at(-1)?.activity !== false) {
    segments.push({ activity: false, start: message.content.length, content: [] })
  }
  let narrativeSeen = false
  return segments.map((segment, index) => {
    const last = index === segments.length - 1
    const key = segment.activity
      ? `${item.key}:activity-${segment.start}`
      : narrativeSeen
        ? `${item.key}:text-${segment.start}`
        : item.key
    if (!segment.activity) narrativeSeen = true
    return {
      key,
      entryId: last ? item.entryId : undefined,
      fileChanges: last ? item.fileChanges : undefined,
      streaming: item.streaming,
      message: {
        ...message,
        content: segment.content,
        errorMessage: last ? message.errorMessage : undefined
      }
    }
  })
}

/** Presentation only: keep Native messages intact and pair calls within their user turn. */
export function buildMessagePresentation(items: readonly HistoryItem[]) {
  const segments = items.flatMap(splitAssistantItem)
  const results = new Map<string, Map<string, ToolResultEntry>>()
  const pending = new Map<string, string>()
  const pairedResults = new Set<string>()
  for (const item of segments) {
    const message = item.message
    if (message.role === 'user') pending.clear()
    if (message.role === 'assistant') {
      for (const block of message.content) {
        if (block.type === 'toolCall' && block.toolCallId) {
          pending.set(block.toolCallId, item.key)
        }
      }
    } else if (message.role === 'toolResult') {
      const owner = pending.get(message.toolCallId)
      if (!owner) continue
      const ownerResults = results.get(owner) ?? new Map<string, ToolResultEntry>()
      ownerResults.set(message.toolCallId, { message, entryId: item.entryId })
      results.set(owner, ownerResults)
      pairedResults.add(item.key)
      pending.delete(message.toolCallId)
    }
  }

  const presentation: PresentationItem[] = []
  for (const item of segments) {
    if (pairedResults.has(item.key)) continue
    if (!isActivityOnly(item)) {
      presentation.push({ type: 'message', key: item.key, item })
      continue
    }
    const previous = presentation.at(-1)
    if (previous?.type === 'activity') previous.items.push(item)
    else
      presentation.push({
        type: 'activity',
        key: `activity:${previous?.key ?? 'initial'}`,
        items: [item]
      })
  }
  return { items: presentation, results, pending }
}

/** Fold live activity into its existing row without rebuilding persisted history on every delta. */
export function withLiveMessage(
  history: ReturnType<typeof buildMessagePresentation>,
  message: AssistantMessage | null | undefined
): ReturnType<typeof buildMessagePresentation> {
  if (!message) return history
  const live = buildMessagePresentation([{ key: 'live-message', message, streaming: true }])
  const items = [...history.items]
  for (const item of live.items) {
    const previous = items.at(-1)
    if (item.type === 'activity') {
      if (previous?.type === 'activity') {
        items[items.length - 1] = { ...previous, items: [...previous.items, ...item.items] }
      } else {
        items.push({ ...item, key: `activity:${previous?.key ?? 'initial'}` })
      }
    } else items.push(item)
  }
  return {
    items,
    results: history.results,
    pending: new Map([...history.pending, ...live.pending])
  }
}

export type ConversationItem =
  | { type: 'message'; key: string; item: HistoryItem }
  | { type: 'turn'; key: string; items: PresentationItem[]; text: string }

// The same reply goes from live to completed to a JSONL entry. Its Pi timestamp
// survives those key changes. Disambiguate split segments with their position,
// keeping entry IDs for navigation and activity keys for disclosure state.
export function historyRenderKey(item: ConversationItem | PresentationItem, index: number): string {
  if (item.type === 'activity') return item.key
  const first = item.type === 'turn' ? item.items[0] : item
  const message = first.type === 'activity' ? first.items[0].message : first.item.message
  return message.role === 'assistant' && message.timestamp != null
    ? `${item.type}:${index}:${message.timestamp}`
    : item.key
}

/** One visible assistant response per user turn, retaining the order of all parts. */
export function groupConversationTurns(
  items: readonly PresentationItem[],
  initialUserKey = 'initial'
): ConversationItem[] {
  const conversation: ConversationItem[] = []
  let turn: Extract<ConversationItem, { type: 'turn' }> | null = null
  let userKey = initialUserKey
  for (const item of items) {
    if (item.type === 'message' && item.item.message.role === 'user') {
      conversation.push(item)
      turn = null
      userKey = item.key
      continue
    }
    if (
      !turn &&
      item.type === 'message' &&
      item.item.message.role === 'custom' &&
      item.item.message.customType === 'compaction'
    ) {
      conversation.push(item)
      continue
    }
    if (!turn) {
      turn = { type: 'turn', key: `turn:${userKey}`, items: [], text: '' }
      conversation.push(turn)
    }
    turn.items.push(item)
    if (item.type === 'message' && item.item.message.role === 'assistant') {
      const text = item.item.message.content
        .filter((block) => block.type === 'text')
        .map((block) => block.text)
        .join('\n\n')
        .trim()
      if (text) turn.text += `${turn.text ? '\n\n' : ''}${text}`
    }
  }
  return conversation
}

/** Rebuild only the unfinished tail; completed turns retain their identity on token updates. */
export function withLiveConversation(
  conversation: readonly ConversationItem[],
  history: ReturnType<typeof buildMessagePresentation>,
  message: AssistantMessage | null | undefined
): readonly ConversationItem[] {
  if (!message) return conversation
  const last = conversation.at(-1)
  const tail = last?.type === 'turn' ? last.items : []
  const live = withLiveMessage({ ...history, items: tail }, message)
  if (!tail.length && last && live.items[0]?.type === 'activity') {
    live.items[0] = { ...live.items[0], key: `activity:${last.key}` }
  }
  let anchor = last?.type === 'turn' ? last.key.slice('turn:'.length) : 'initial'
  if (last?.type !== 'turn') {
    for (let index = conversation.length - 1; index >= 0; index--) {
      const item = conversation[index]
      if (item.type === 'message' && item.item.message.role === 'user') {
        anchor = item.key
        break
      }
    }
  }
  const grouped = groupConversationTurns(live.items, anchor)
  return [...(last?.type === 'turn' ? conversation.slice(0, -1) : conversation), ...grouped]
}
