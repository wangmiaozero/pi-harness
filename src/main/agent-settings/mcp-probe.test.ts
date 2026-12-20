// @vitest-environment node
import { createServer, type RequestListener } from 'node:http'
import { randomUUID } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { McpEntry, McpProbe } from '@shared/agent-settings/schema'
import { McpProbeService, probeFailure } from './mcp-probe'

const target: McpProbe = {
  requestId: randomUUID(),
  id: 'demo',
  revision: 'a'.repeat(64),
  locale: 'en-US'
}
const close: Array<() => void> = []
afterEach(() => {
  for (const fn of close.splice(0)) fn()
  vi.unstubAllEnvs()
})
async function serve(handler: RequestListener) {
  const server = createServer(handler)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  close.push(() => {
    server.closeAllConnections()
    server.close()
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error()
  return 'http://127.0.0.1:' + address.port + '/mcp'
}
function fixture(fields: Partial<McpEntry>, accept = true) {
  const entry = {
    id: 'demo',
    enabled: false,
    exposure: 'codemode',
    type: fields.url ? 'http' : 'stdio',
    ...fields
  } as McpEntry
  const mcp = vi.fn(async () => ({ revision: target.revision, entries: [entry], path: 'fixture' }))
  const confirm = vi.fn(async () => accept)
  const probes = new McpProbeService({ mcp }, confirm)
  close.push(() => probes.dispose())
  return { probes, mcp, confirm }
}
describe('native Pi MCP diagnostics', () => {
  it('only initializes and lists tools on one selected endpoint', async () => {
    vi.stubEnv('MCP_FIXTURE_KEY', 'private-value')
    const methods: string[] = []
    const auth: string[] = []
    const url = await serve(async (req, res) => {
      let body = ''
      for await (const part of req) body += part
      const msg = JSON.parse(body)
      methods.push(msg.method)
      auth.push(req.headers.authorization ?? '')
      if (msg.id === undefined) {
        res.writeHead(202).end()
        return
      }
      const result =
        msg.method === 'initialize'
          ? {
              protocolVersion: msg.params.protocolVersion,
              serverInfo: { name: 'fixture', version: '1' },
              capabilities: { tools: {} }
            }
          : {
              tools: ['inspect', 'private-value'].map((name) => ({
                name,
                inputSchema: { type: 'object' }
              }))
            }
      res
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }))
    })
    const { probes } = fixture({ url, headers: { Authorization: 'Bearer ${MCP_FIXTURE_KEY}' } })
    const result = await probes.probe(target)
    expect(result).toMatchObject({
      ok: true,
      count: 2,
      tools: ['inspect', '…'],
      authenticated: true
    })
    expect(methods).toEqual(['initialize', 'notifications/initialized', 'tools/list'])
    expect(auth.every((v) => v === 'Bearer private-value')).toBe(true)
    expect(JSON.stringify(result)).not.toContain('private-value')
  })
  it.each([
    [401, 'auth'],
    [407, 'proxy'],
    [500, 'server']
  ] as const)('redacts HTTP %s', async (status, reason) => {
    const url = await serve((_, res) => res.writeHead(status).end('Bearer private-fixture'))
    const result = await fixture({ url }).probes.probe(target)
    expect(result).toMatchObject({ ok: false, reason })
    expect(JSON.stringify(result)).not.toContain('private-fixture')
  })
  it('cancels a pending handshake and rejects a concurrent initialization', async () => {
    let ready!: () => void
    const started = new Promise<void>((resolve) => {
      ready = resolve
    })
    const url = await serve(() => ready())
    const { probes } = fixture({ url })
    const pending = probes.probe(target)
    await started
    await expect(probes.probe(target)).rejects.toThrow('already')
    probes.cancel(target.requestId)
    expect(await pending).toMatchObject({ ok: false, reason: 'cancelled' })
  })
  it('bounds a non-responding server and checks missing variables', async () => {
    const url = await serve(() => {})
    expect(await fixture({ url, timeout: 0.05 }).probes.probe(target)).toMatchObject({
      ok: false,
      reason: 'timeout'
    })
    expect(
      await fixture({ url, headers: { Authorization: '${MISSING_MCP_FIXTURE_KEY}' } }).probes.probe(
        target
      )
    ).toMatchObject({ ok: false, reason: 'environment' })
  })
  it('shows expanded paths and refuses changes made while awaiting confirmation', async () => {
    const { probes, mcp, confirm } = fixture({ command: '~/bin/demo', args: ['~/docs', 'a b'] })
    const original = await mcp()
    confirm.mockImplementationOnce(async () => {
      mcp.mockResolvedValue({ ...original, revision: 'b'.repeat(64) })
      return true
    })
    await expect(probes.probe(target)).rejects.toThrow('Reload')
    expect(confirm).toHaveBeenCalledWith(
      target,
      expect.objectContaining({
        command: path.join(os.homedir(), 'bin/demo'),
        args: [path.join(os.homedir(), 'docs'), 'a b']
      })
    )
    expect(original.entries[0].command).toBe('~/bin/demo')
  })
  it('requires confirmation for the saved command and rejects stale versions before launch', async () => {
    const fields = { command: 'missing-mcp-' + randomUUID(), args: ['--read-only'] }
    const denied = fixture(fields, false)
    expect(await denied.probes.probe(target)).toMatchObject({ reason: 'cancelled' })
    expect(denied.confirm).toHaveBeenCalledWith(target, expect.objectContaining(fields))
    const approved = fixture(fields)
    await expect(approved.probes.probe({ ...target, revision: 'b'.repeat(64) })).rejects.toThrow(
      'Reload'
    )
    expect(approved.confirm).not.toHaveBeenCalled()
    expect(await approved.probes.probe(target)).toMatchObject({ reason: 'command' })
    expect(await fixture({ ...fields, protectedFields: true }).probes.probe(target)).toMatchObject({
      reason: 'protected'
    })
  })
  it.each([
    ['ECONNREFUSED', 'network'],
    ['CERT_HAS_EXPIRED', 'tls'],
    ['unsupported protocol version', 'protocol']
  ])('classifies %s', (message, reason) => {
    expect(probeFailure(new Error(message))).toBe(reason)
  })
})
