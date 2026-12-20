import { describe, it, expect } from 'vitest'
import { parseMcpJson, mcpJson, exportMcp } from './mcp-json'
import { httpEndpoint, mcpImportSchema, mcpSaveSchema, type McpEntry } from './schema'

const revision = 'a'.repeat(64)
const remote = {
  url: 'https://example.com/mcp',
  headers: { Authorization: 'Bearer ${MCP_API_KEY}' }
}
const local = {
  command: 'npx',
  args: ['-y', 'example-mcp-server'],
  env: { API_KEY: '${MY_API_KEY}' }
}
describe('MCP JSON', () => {
  it.each(['mcpServers', 'mcp_servers', 'servers', 'mcp'])(
    'reads %s without starting servers',
    (key) => {
      const result = parseMcpJson(JSON.stringify({ [key]: { demo: remote } }))
      expect(result).toEqual([
        { ...remote, id: 'demo', type: 'http', enabled: false, exposure: 'codemode' }
      ])
      expect(exportMcp({ ...result[0], enabled: true } as McpEntry)).not.toContain('Authorization')
    }
  )
  it('round trips a collection with OpenCode and Codex aliases and native optional fields', () => {
    const entries = parseMcpJson(
      JSON.stringify({
        mcp: {
          cli: {
            type: 'local',
            command: ['npx', ...local.args],
            environment: { API_KEY: '{env:MY_API_KEY}' },
            cwd: '~/bin',
            toolExposure: { write: 'hidden' }
          },
          docs: {
            type: 'streamable-http',
            url: remote.url,
            bearer_token_env_var: 'MCP_API_KEY',
            timeout: 5
          },
          lan: { type: 'remote', url: 'http://192.168.1.3/mcp', protocol: 'auto' },
          oauth: {
            url: 'https://example.test/mcp',
            oauth: { clientId: 'app', clientSecret: '${OAUTH_SECRET}' }
          }
        }
      })
    )
    expect(entries[0]).toMatchObject(local)
    expect(entries[1]).toMatchObject(remote)
    expect(parseMcpJson(mcpJson(entries))).toEqual(entries)
    expect(
      mcpImportSchema.safeParse({
        revision,
        entries: entries.map((server) => ({ server, replace: false }))
      }).success
    ).toBe(true)
  })
  it.each([
    '{bad',
    '{}',
    '{"a":{"command":"a"},"a":{"command":"b"}}',
    '{"a":{"url":"https://example.com","type":"sse"}}',
    '{"a":{"command":"node","shell":true}}',
    '{"a":{"url":"http://"}}',
    '{"a":{"url":"https://test","headers":{"Authorization":"Bearer private"}}}',
    '{"a":{"command":"bin","env":{"KEY":"!read-command"}}}',
    '{"a":{"command":"bin","env":{"__proto__":"x"}}}',
    '{"a":{"url":"https://test","args":[]}}'
  ])('rejects invalid or lossy input %#', (raw) => {
    expect(() => parseMcpJson(raw)).toThrow(/invalid|duplicate|fields|unsupported/)
  })
  it('allows LAN HTTP only in custom MCP settings', () => {
    for (const host of ['10.0.0.1', '172.18.0.3', '192.168.3.2', '[fd00::3]', 'dev.local']) {
      const url = 'http://' + host + '/mcp'
      expect(httpEndpoint.safeParse(url).success).toBe(false)
      expect(parseMcpJson(JSON.stringify({ demo: { url } }))[0].url).toBe(url)
    }
    expect(() => parseMcpJson('{"demo":{"url":"http://10.example.test/mcp"}}')).toThrow()
  })
  it('keeps provider authentication global and forbids import-time activation', () => {
    const [server] = parseMcpJson(
      JSON.stringify({ demo: { url: remote.url, auth: { provider: 'test' } } })
    )
    expect(mcpSaveSchema.safeParse({ ...server, revision }).success).toBe(true)
    expect(mcpSaveSchema.safeParse({ ...server, revision, root: '/project' }).success).toBe(false)
    expect(
      mcpImportSchema.safeParse({
        revision,
        entries: [{ server: { ...server, enabled: true }, replace: false }]
      }).success
    ).toBe(false)
  })
})
