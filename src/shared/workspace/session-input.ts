import type { AgentMessage } from '../types/workspace'
import { stripImageMetadataSuffix } from './image-attachments'

export function userInputText(message: AgentMessage): string {
  if (message.role !== 'user') return ''
  if (typeof message.content === 'string') return message.content.trim()

  const text = message.content.flatMap((block) => (block.type === 'text' ? [block.text] : []))
  return stripImageMetadataSuffix(
    text.join('\n'),
    message.content.some((block) => block.type === 'image')
  ).trim()
}
