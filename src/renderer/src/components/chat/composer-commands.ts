import type { NativeSlashCommand } from '@shared/workspace/slash-command'

export const desktopChatCommands = [
  { name: 'compact', aliases: [], descriptionKey: 'workspace.compactContext' },
  { name: 'name', aliases: ['rename'], descriptionKey: 'workspace.slashRenameHint' },
  { name: 'session', aliases: ['history'], descriptionKey: 'workspace.fullHistory' }
] as const

export type ChatCommandOption = Omit<NativeSlashCommand, 'source'> & {
  source: NativeSlashCommand['source'] | 'desktop'
  aliases?: readonly string[]
  disabled?: boolean
}

export function findChatCommand(commands: readonly ChatCommandOption[], name: string) {
  return commands.find((command) => command.name === name || command.aliases?.includes(name))
}

export function matchChatCommands(commands: readonly ChatCommandOption[], query: string) {
  const needle = query.toLowerCase()
  if (!needle) return commands
  return commands
    .filter(({ name, aliases, description }) =>
      [name, ...(aliases ?? []), description ?? ''].some((word) =>
        word.toLowerCase().includes(needle)
      )
    )
    .sort(
      (a, b) =>
        Number(b.name.toLowerCase().startsWith(needle)) -
        Number(a.name.toLowerCase().startsWith(needle))
    )
}
