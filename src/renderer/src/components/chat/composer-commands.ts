import type { NativeSlashCommand } from '@shared/workspace/slash-command'

export const desktopChatCommands = [
  {
    name: 'compact',
    aliases: [],
    descriptionKey: 'workspace.compactContext',
    argumentHintKey: 'workspace.slashArgumentHint'
  },
  {
    name: 'name',
    aliases: ['rename'],
    descriptionKey: 'workspace.slashRenameHint',
    argumentHintKey: 'workspace.slashRenameHint'
  },
  { name: 'session', aliases: ['history'], descriptionKey: 'workspace.fullHistory' }
] as const

export type ChatCommandOption = Omit<NativeSlashCommand, 'source'> & {
  source: NativeSlashCommand['source'] | 'desktop'
  aliases?: readonly string[]
  /** i18n key for the hint shown while the command still needs arguments. */
  argumentHintKey?: string
  disabled?: boolean
}

export function findChatCommand(commands: readonly ChatCommandOption[], name: string) {
  return commands.find((command) => command.name === name || command.aliases?.includes(name))
}

/** The rest of the selected command's name, for a query that is a prefix of it. */
export function commandCompletionSuffix(
  command: ChatCommandOption | undefined,
  query: string
): string {
  if (!command || !query) return ''
  const typed = query.toLowerCase()
  const name = command.name.toLowerCase()
  if (!name.startsWith(typed)) return ''
  return command.name.slice(typed.length)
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
