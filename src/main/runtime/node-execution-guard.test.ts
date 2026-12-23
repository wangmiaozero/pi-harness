// @vitest-environment node
import { afterEach, expect, it } from 'vitest'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import type { ResolvedRuntime } from '@shared/runtime/schema'
import type { LoadedMcpConfig } from '@earendil-works/pi-coding-agent'
import { assertMcpNodeExecution } from './node-execution-guard'
const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })))
})
async function fixture(global: unknown, project: unknown = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mcp-node-policy-'))
  roots.push(root)
  const agent = path.join(root, 'agent')
  const cwd = path.join(root, 'project')
  await fs.mkdir(agent)
  await fs.mkdir(path.join(cwd, '.pi'), { recursive: true })
  await fs.writeFile(path.join(agent, 'mcp.json'), JSON.stringify({ mcpServers: global }))
  await fs.writeFile(path.join(cwd, '.pi/mcp.json'), JSON.stringify({ mcpServers: project }))
  const node: ResolvedRuntime = {
    source: 'custom',
    executablePath: '/unavailable/node',
    version: '24.22.0',
    platform: process.platform,
    arch: process.arch,
    valid: false,
    integrity: 'unmanaged',
    diagnosticMessages: []
  }
  return { agent, cwd, provider: { resolve: async () => node } }
}
it.each(['node', 'npm', 'npx', 'NODE.EXE', 'npm.cmd'])(
  'blocks ordinary %s MCP before inherited PATH can be used',
  async (command) => {
    const f = await fixture({ ordinary: { command } })
    await expect(assertMcpNodeExecution(f.provider, f.agent, f.cwd)).rejects.toThrow(
      'security fixes'
    )
  }
)
it('keeps native, remote and disabled Node servers independent of Node', async () => {
  const f = await fixture({
    native: { command: 'native-fixture' },
    remote: { url: 'http://127.0.0.1:1/mcp' },
    disabled: { command: 'node', enabled: false }
  })
  await expect(assertMcpNodeExecution(f.provider, f.agent, f.cwd)).resolves.toBeUndefined()
})
it('checks all enabled servers beyond the diagnostics display limit', async () => {
  const f = await fixture({
    ...Object.fromEntries(
      Array.from({ length: 201 }, (_, i) => [`native${i}`, { command: 'native-fixture' }])
    ),
    last: { command: 'node' }
  })
  await expect(assertMcpNodeExecution(f.provider, f.agent, f.cwd)).rejects.toThrow('security fixes')
})
it('honors a disabled global server in a trusted project and checks both states before RPC trust resolves', async () => {
  const f = await fixture({ ordinary: { command: 'node' } }, { ordinary: { enabled: false } })
  await expect(assertMcpNodeExecution(f.provider, f.agent, f.cwd, true)).resolves.toBeUndefined()
  await expect(assertMcpNodeExecution(f.provider, f.agent, f.cwd, false)).rejects.toThrow()
  await expect(assertMcpNodeExecution(f.provider, f.agent, f.cwd)).rejects.toThrow()
})
it('checks project-only Node servers for trusted and unresolved RPC trust states', async () => {
  const f = await fixture({}, { ordinary: { command: 'node' } })
  await expect(assertMcpNodeExecution(f.provider, f.agent, f.cwd, false)).resolves.toBeUndefined()
  await expect(assertMcpNodeExecution(f.provider, f.agent, f.cwd, true)).rejects.toThrow()
  await expect(assertMcpNodeExecution(f.provider, f.agent, f.cwd)).rejects.toThrow('security fixes')
})
it('checks the actual inherited SDK Node as well as a safe selected Node', async () => {
  const f = await fixture({ ordinary: { command: 'node' } })
  const unsafe = await f.provider.resolve()
  f.provider.resolve = async () => ({ ...unsafe, version: '24.22.1', valid: true })
  await expect(
    assertMcpNodeExecution(f.provider, f.agent, f.cwd, true, async () => unsafe)
  ).rejects.toThrow('security fixes')
})
it.each(['npm', 'npx'])(
  'does not fall through to inherited %s without the selected tool',
  async (command) => {
    const f = await fixture({ ordinary: { command } })
    const runtime = await f.provider.resolve()
    f.provider.resolve = async () => ({ ...runtime, version: '24.22.1', valid: true })
    await expect(assertMcpNodeExecution(f.provider, f.agent, f.cwd)).rejects.toThrow(
      `own ${command}`
    )
  }
)
it('does not require an inherited SDK Node for remote and native MCP', async () => {
  const f = await fixture({
    remote: { url: 'http://127.0.0.1:1/mcp' },
    native: { command: 'native' }
  })
  await expect(
    assertMcpNodeExecution(f.provider, f.agent, f.cwd, true, async () => {
      throw new Error('must not probe')
    })
  ).resolves.toBeUndefined()
})

it.each([
  { project: { type: 'stdio' }, expected: 'node', enabled: true, global: true },
  {
    project: { type: 'local', command: ['native'] },
    expected: 'node',
    enabled: true,
    global: true
  },
  { project: { command: '' }, expected: '', enabled: true, global: false },
  { project: { url: 42 }, expected: 'node', enabled: true, global: true },
  {
    project: { enabled: false, exposure: 'invalid' },
    expected: 'node',
    enabled: true,
    global: true
  },
  { project: { exposure: 'direct' }, expected: 'node', enabled: true, global: true },
  { project: { toolExposure: { echo: 'direct' } }, expected: 'node', enabled: true, global: true },
  { project: { command: 'native' }, expected: 'native', enabled: true, global: false },
  { project: { url: 'http://127.0.0.1:1/mcp' }, expected: undefined, enabled: true, global: false },
  { project: { enabled: false }, expected: 'node', enabled: false, global: true }
])(
  'matches Pi’s trusted project merge for $project',
  async ({ project, expected, enabled, global }) => {
    const f = await fixture(
      {
        ordinary: {
          command: 'node',
          args: ['fixture-argument'],
          env: { PRIVATE: 'fixture-secret' }
        }
      },
      { ordinary: project }
    )
    const { loadMcpConfig } = (await import(
      new URL('./extensions/mcp/config.js', import.meta.resolve('@earendil-works/pi-coding-agent'))
        .href
    )) as {
      loadMcpConfig(options: {
        agentDir: string
        cwd: string
        projectTrusted: boolean
      }): LoadedMcpConfig
    }
    const native = loadMcpConfig({ agentDir: f.agent, cwd: f.cwd, projectTrusted: true })
    expect(native.servers).toHaveLength(1)
    const [entry] = native.servers
    expect(entry.name).toBe('ordinary')
    expect(entry.scope).toBe(global ? 'global' : 'project')
    expect('command' in entry.config ? entry.config.command : undefined).toBe(expected)
    expect(entry.config.enabled !== false).toBe(enabled)

    const preflight = () => assertMcpNodeExecution(f.provider, f.agent, f.cwd, true)
    if (expected === 'node' && enabled) {
      const error = await preflight().catch((error: Error) => error)
      expect(error).toMatchObject({ code: 'NODE_VERSION_TOO_LOW' })
      expect(String(error)).not.toContain('fixture-argument')
      expect(String(error)).not.toContain('fixture-secret')
      const runtime = await f.provider.resolve()
      f.provider.resolve = async () => ({ ...runtime, version: '24.22.1', valid: true })
    }
    await expect(preflight()).resolves.toBeUndefined()
  }
)
