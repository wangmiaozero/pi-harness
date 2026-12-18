/**
 * Shared provider helpers used by ProviderService flows (CRUD, discovery,
 * connection testing, runtime proxy and image generation). Depends only on
 * security, logging and shared types — never on ProviderService itself.
 */

import type { ProviderProfile } from '@shared/types/domain'
import { managedProviderSecretId, secretStore } from '../security/secret-store'
import { redactSecretText } from './logger'

export function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

export function setHeaderIfMissing(headers: Record<string, string>, name: string, value: string): void {
  if (!Object.keys(headers).some((key) => key.toLowerCase() === name.toLowerCase())) {
    headers[name] = value
  }
}

export function summarizeErrorBody(text: string): string {
  const trimmed = text.trim()
  if (!trimmed) return ''
  try {
    const json = JSON.parse(trimmed) as {
      error?: { message?: string; type?: string; code?: string | number }
      message?: string
    }
    const msg = json.error?.message ?? json.message
    if (msg) return redactSecretText(String(msg).slice(0, 240))
  } catch {
    // not JSON
  }
  return redactSecretText(trimmed.replace(/\s+/g, ' ').slice(0, 240))
}

/**
 * Resolve a credential for connection tests only (Main process).
 * Never returns values to the renderer. Supports stored / env / command kinds.
 */
export async function resolveCredentialForTest(
  provider: ProviderProfile,
  literal?: string,
  signal?: AbortSignal
): Promise<string | null> {
  if (provider.apiKeyRef) {
    const secret = await secretStore.getProviderSecret(
      provider.apiKeyRef,
      provider.baseUrl,
      !!managedProviderSecretId(literal)
    )
    if (secret) return secret
  }
  const spec = provider.apiKey
  if (!spec) return null
  if (spec.kind === 'literal' && literal && !literal.startsWith('$') && !literal.startsWith('!'))
    return literal
  if (spec.kind === 'env' && spec.envRef) {
    const name = spec.envRef.replace(/^\$\{?/, '').replace(/\}$/, '')
    return process.env[name] ?? null
  }
  if (spec.kind === 'command' && spec.command) {
    const cmd = spec.command.startsWith('!') ? spec.command.slice(1) : spec.command
    // Prefer execFile with argv split for keychain; otherwise use shell:false + token split.
    const { execFile } = await import('node:child_process')
    const { promisify } = await import('node:util')
    const execFileP = promisify(execFile)
    const parts = cmd.match(/(?:[^\s"]+|"[^"]*")+/g)?.map((p) => p.replace(/^"|"$/g, '')) ?? []
    if (parts.length === 0) return null
    const [bin, ...args] = parts
    const { stdout } = await execFileP(bin!, args, {
      timeout: 8000,
      signal,
      env: process.env,
      maxBuffer: 64 * 1024
    })
    return String(stdout).trim() || null
  }
  return null
}
