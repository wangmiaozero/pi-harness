import type { McpDefinition } from '@shared/agent-settings/schema'
import { askConfirm } from '@renderer/composables/useConfirmDialog'

export function confirmMcp(server: McpDefinition, title: string, risk: string) {
  const target =
    server.type === 'http' ? server.url : JSON.stringify([server.command, ...(server.args ?? [])])
  const references = Object.values(
    server.type === 'http' ? (server.headers ?? {}) : (server.env ?? {})
  )
  if (server.oauth?.clientSecret) references.push(server.oauth.clientSecret)
  return askConfirm({
    title,
    description: [risk, server.id, target, server.auth?.provider, ...references]
      .filter(Boolean)
      .join(' · '),
    confirmLabel: title
  })
}
