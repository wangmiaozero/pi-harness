/**
 * A conversation the composer points the agent at. The reference travels in the
 * prompt as the chat title plus the path of Pi's JSONL session log, so the agent
 * can read that log itself instead of loading the whole transcript up front.
 */
export interface ChatReference {
  id: string
  title: string
  path: string
}

export function chatReferencePrompt(reference: ChatReference): string {
  return [`Referenced chat: ${reference.title}`, `Session log: ${reference.path}`].join('\n')
}

export function chatReferenceLabel(reference: ChatReference): string {
  return `@${reference.title}`
}
