import { describe, expect, it } from 'vitest'
import { normalizeNativeSlashCommands, parseChatSlashInput } from '@shared/workspace/slash-command'
import {
  commandCompletionSuffix,
  findChatCommand,
  matchChatCommands,
  mcpToolLabel,
  type ChatCommandOption
} from './composer-commands'

describe('composer slash commands', () => {
  it('keeps the arguments and does not treat paths, URLs or code as commands', () => {
    expect(parseChatSlashInput('/fixture one two\nthree')).toEqual({
      name: 'fixture',
      args: 'one two\nthree'
    })
    for (const text of [
      '/Users/me',
      'https://example.test/fixture',
      '```\n/fixture\n```',
      'write /fixture'
    ]) {
      expect(parseChatSlashInput(text)).toBeNull()
    }
  })

  it('searches aliases and descriptions and ranks command prefixes first', () => {
    const commands: ChatCommandOption[] = [
      { name: 'session', source: 'desktop', description: 'Conversation history' },
      { name: 'name', source: 'desktop', aliases: ['rename'], description: '会话名称' },
      { name: 'conversation-report', source: 'extension' }
    ]
    expect(matchChatCommands(commands, 'conversation').map(({ name }) => name)).toEqual([
      'conversation-report',
      'session'
    ])
    expect(matchChatCommands(commands, '名称')).toEqual([commands[1]])
    expect(findChatCommand(commands, 'rename')).toBe(commands[1])
  })

  it('reads an MCP tool name as server:tool', () => {
    expect(mcpToolLabel('mcp__github__search_issues')).toBe('github:search_issues')
    expect(mcpToolLabel('mcp__chrome_devtools')).toBe('mcp__chrome_devtools')
    expect(mcpToolLabel('bash')).toBe('bash')
  })

  it('omits private bridge commands and source metadata from the native catalog', () => {
    expect(
      normalizeNativeSlashCommands([
        { name: 'desktop-secret', source: 'extension' },
        { name: 'fictional', source: 'builtin' },
        {
          name: 'fixture',
          source: 'prompt',
          description: 'A template',
          sourceInfo: { path: '/fixture' }
        }
      ])
    ).toEqual([{ name: 'fixture', source: 'prompt', description: 'A template' }])
  })

  it('completes only the part of the command name the query has not typed yet', () => {
    const name: ChatCommandOption = { name: 'name', source: 'desktop', aliases: ['rename'] }
    expect(commandCompletionSuffix(name, 'na')).toBe('me')
    expect(commandCompletionSuffix(name, 'NA')).toBe('me')
    expect(commandCompletionSuffix(name, '')).toBe('')
    expect(commandCompletionSuffix(name, 'name')).toBe('')
    expect(commandCompletionSuffix(name, 'rename')).toBe('')
    expect(commandCompletionSuffix(name, 'nope')).toBe('')
    expect(commandCompletionSuffix(undefined, 'na')).toBe('')
  })
})
