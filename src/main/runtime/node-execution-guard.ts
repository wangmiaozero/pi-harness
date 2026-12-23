import fs from 'node:fs/promises'
import path from 'node:path'
import type { RuntimeProvider } from './active'
import type { ResolvedRuntime } from '@shared/runtime/schema'
import type { LoadedMcpConfig } from '@earendil-works/pi-coding-agent'
import { assessNodeSecurity } from '@shared/runtime/node-security-policy.mjs'
import { EnvironmentError } from '../services/errors'
import { inspectMcpCompatibility } from './mcp-compatibility'

async function assertConfigReadable(file: string): Promise<void> {
  try {
    await fs.readFile(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    throw new EnvironmentError(
      'COMMAND_FAILED',
      'MCP configuration could not be checked before starting Node-dependent work'
    )
  }
}
export function assertNodeExecution(runtime: ResolvedRuntime): void {
  const security = assessNodeSecurity(runtime.version)
  if (!runtime.valid || !security.executionAllowed)
    throw new EnvironmentError(
      'NODE_VERSION_TOO_LOW',
      `${!runtime.valid && security.executionAllowed ? runtime.diagnosticMessages.join('; ') || 'The Node runtime could not be verified.' : security.reason} ${security.remediation}`
    )
}

/** Read-only preflight. Native Pi still owns parsing, project trust and connections. */
export async function assertMcpNodeExecution(
  provider: Pick<RuntimeProvider, 'resolve'>,
  agentDir: string,
  cwd: string,
  projectTrusted?: boolean,
  executionNode?: () => Promise<ResolvedRuntime>
): Promise<void> {
  const node = await provider.resolve('node')
  await assertConfigReadable(path.join(agentDir, 'mcp.json'))
  if (projectTrusted !== false) await assertConfigReadable(path.join(cwd, '.pi/mcp.json'))

  // Pi 1.10.0 exposes the config types, but its read-only loader is not a package export.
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
  // RPC resolves project trust in the child. Check both possible configurations until then.
  for (const trusted of projectTrusted === undefined ? [false, true] : [projectTrusted]) {
    const { servers } = loadMcpConfig({ agentDir, cwd, projectTrusted: trusted })
    const candidate = Object.fromEntries(servers.map(({ name, config }) => [name, config]))
    const requirements = inspectMcpCompatibility({ mcpServers: candidate }, node, Infinity).filter(
      (entry) => ['node', 'npm', 'npx'].includes(entry.type) && entry.status !== 'external'
    )
    if (requirements.length) {
      assertNodeExecution(node)
      for (const requirement of requirements) {
        if (requirement.type !== 'npm' && requirement.type !== 'npx') continue
        const tool = requirement.type
        const shim = path.join(
          path.dirname(node.executablePath!),
          process.platform === 'win32' ? `${tool}.cmd` : tool
        )
        if (!node[tool] || !(await fs.stat(shim).catch(() => null))?.isFile())
          throw new EnvironmentError(
            'NPM_NOT_FOUND',
            `The selected Node runtime needs its own ${tool} executable for this MCP server; repair or choose the bundled runtime.`
          )
      }
      if (executionNode) assertNodeExecution(await executionNode())
    }
  }
}
