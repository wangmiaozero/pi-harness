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
  source: NativeSlashCommand['source'] | 'desktop' | 'mcp'
  /** Shown after the slash when it differs from the name sent to Pi, e.g. `skill:name`. */
  label?: string
  aliases?: readonly string[]
  /** i18n key for the hint shown while the command still needs arguments. */
  argumentHintKey?: string
  disabled?: boolean
}

/** `mcp__server__tool` reads as `server:tool` in the slash menu. */
export function mcpToolLabel(name: string): string {
  const parts = name.split('__')
  if (parts.length < 3 || parts[0] !== 'mcp') return name
  return `${parts[1]}:${parts.slice(2).join('__')}`
}

export function findChatCommand(commands: readonly ChatCommandOption[], name: string) {
  return commands.find((command) => command.name === name || command.aliases?.includes(name))
}

function searchableWords(command: ChatCommandOption): string[] {
  return [
    command.label ?? command.name,
    command.name,
    ...(command.aliases ?? []),
    command.description ?? ''
  ]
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
    .filter((command) =>
      searchableWords(command).some((word) => word.toLowerCase().includes(needle))
    )
    .sort(
      (a, b) =>
        Number((b.label ?? b.name).toLowerCase().startsWith(needle)) -
        Number((a.label ?? a.name).toLowerCase().startsWith(needle))
    )
}
