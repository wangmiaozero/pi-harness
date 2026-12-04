export interface NativeSlashCommand {
  name: string
  description?: string
  source: 'extension' | 'prompt' | 'skill'
}

export function isChatSlashCommandName(name: string): boolean {
  return /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(name) && !/^desktop-/i.test(name)
}

export function normalizeNativeSlashCommands(value: unknown): NativeSlashCommand[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((entry): NativeSlashCommand[] => {
    if (!entry || typeof entry !== 'object') return []
    const { name, description, source } = entry
    if (typeof name !== 'string' || !isChatSlashCommandName(name)) return []
    if (source !== 'extension' && source !== 'prompt' && source !== 'skill') return []
    return [
      {
        name,
        source,
        ...(typeof description === 'string' ? { description: description.slice(0, 500) } : {})
      }
    ]
  })
}

/** Paths and URLs can start with a slash but contain delimiters outside a command name. */
export function parseChatSlashInput(text: string): { name: string; args: string } | null {
  const match = /^\/([a-zA-Z0-9][a-zA-Z0-9._:-]{0,127})(?:\s+([\s\S]*))?$/.exec(text.trim())
  return match ? { name: match[1], args: match[2] ?? '' } : null
}
