import type { AgentMessage } from '../types/workspace'
import { stripImageMetadataSuffix } from './image-attachments'

export function stripDeliveryMarker(text: string): string {
  return text.replace(/\n?<!--pi-delivery:[a-f0-9-]{36}-->/gu, '')
}

export function userInputText(message: AgentMessage): string {
  if (message.role !== 'user') return ''
  const clean = (text: string) => stripDeliveryMarker(text).trim()
  if (typeof message.content === 'string') return clean(message.content)

  const text = message.content.flatMap((block) => (block.type === 'text' ? [block.text] : []))
  return clean(stripImageMetadataSuffix(
    text.join('\n'),
    message.content.some((block) => block.type === 'image')
  ))
}
