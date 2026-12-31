import { describe, expect, it, vi } from 'vitest'
import { IPC_INVOKE } from '@shared/ipc/channels'
import {
  builtinSkillMutationTargetSchema,
  pathSegmentSchema,
  piPackageRegistryDetailSchema,
  piPackageRegistrySearchSchema,
  piPackageTargetSchema,
  piPackageTargetsSchema,
  skillFormSchema,
  skillImportSchema
} from '@shared/schemas/domain'
import type { AppErrorPayload } from '@shared/types/errors'
import type { SkillsService } from '../services/skills-service'
import { toErrorPayload } from '../services/errors'
import type { IpcHandleRegistrar } from './trusted-ipc'
import { registerSkillsIpc } from './register-skills'

/**
 * All validation-failure assertions here use the production-shaped standard
 * error envelope ({ ok: false, error }) that registerValidatedIpc introduces:
 * this is the disclosed B1 behaviour change (invalid arguments now resolve to
 * an envelope instead of rejecting the invoke). They are not claims that the
 * old synchronous throws are preserved.
 */
type Envelope = { ok: true; data: unknown } | { ok: false; error: AppErrorPayload }

const envelopeWrap = async <T>(run: () => Promise<T>): Promise<Envelope> => {
  try {
    return { ok: true, data: await run() }
  } catch (err) {
    return { ok: false, error: toErrorPayload(err) }
  }
}

function setup() {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => Promise<unknown>>()
  const ipc = {
    handle: (channel: string, handler: unknown) =>
      handlers.set(channel, handler as (event: unknown, ...args: unknown[]) => Promise<unknown>)
  } as IpcHandleRegistrar
  const onConfigChanged = vi.fn()
  const skills = {
    list: vi.fn(async () => []),
    listPackages: vi.fn(async () => []),
    listMarket: vi.fn(async () => []),
    searchRegistry: vi.fn(async () => ({ results: [] })),
    getRegistryPackageDetail: vi.fn(async () => ({ name: 'fixture' })),
    checkPackageUpdates: vi.fn(async () => []),
    cleanupPlan: vi.fn(async () => ({ plan: [] })),
    read: vi.fn(async () => ({ content: 'body', mtime: null })),
    create: vi.fn(async () => ({ name: 'fixture' })),
    update: vi.fn(async () => ({ name: 'fixture' })),
    import: vi.fn(async () => ({ name: 'fixture' })),
    validate: vi.fn(() => ({ valid: true, issues: [] })),
    delete: vi.fn(async () => undefined),
    installBuiltinSkills: vi.fn(async () => ({ installed: 1 })),
    updateBuiltinSkills: vi.fn(async () => ({ updated: 1 })),
    uninstallBuiltinSkills: vi.fn(async () => ({ removed: 1 })),
    installPackages: vi.fn(async () => ({ installed: 1 })),
    updatePackage: vi.fn(async () => ({ updated: true })),
    updateAllPackages: vi.fn(async () => ({ updated: 2 })),
    repairPackage: vi.fn(async () => ({ repaired: true })),
    registerPackage: vi.fn(async () => ({ registered: true })),
    removePackages: vi.fn(async () => ({ removed: 1 })),
    removePackage: vi.fn(async () => ({ removed: true })),
    deleteOrphanPackage: vi.fn(async () => ({ deleted: true })),
    cleanupThirdParty: vi.fn(async () => ({ cleaned: 1 })),
    repairPermissions: vi.fn(async () => ({ repaired: 1 }))
  }
  registerSkillsIpc(ipc, envelopeWrap, skills as unknown as SkillsService, onConfigChanged)
  const invoke = async (channel: string, ...args: unknown[]): Promise<Envelope> =>
    handlers.get(channel)!({}, ...args) as Promise<Envelope>
  const invokeError = async (channel: string, ...args: unknown[]) => {
    const result = await invoke(channel, ...args)
    if (result.ok) throw new Error(`expected ${channel} to fail validation`)
    return result.error
  }
  const invokeOk = async (channel: string, ...args: unknown[]) => {
    const result = await invoke(channel, ...args)
    if (!result.ok) throw new Error(`expected ${channel} to succeed`)
    return result.data
  }
  const issuesOf = (error: AppErrorPayload) =>
    (error.details as { issues?: unknown } | undefined)?.issues
  return {
    channels: () => [...handlers.keys()].sort(),
    invoke,
    invokeError,
    invokeOk,
    issuesOf,
    onConfigChanged,
    skills
  }
}

const projectRootChannels = [
  { channel: IPC_INVOKE.skillsList, method: 'list' },
  { channel: IPC_INVOKE.skillsPackages, method: 'listPackages' },
  { channel: IPC_INVOKE.skillsMarket, method: 'listMarket' },
  { channel: IPC_INVOKE.packagesCheckUpdates, method: 'checkPackageUpdates' },
  { channel: IPC_INVOKE.skillsCleanupPlan, method: 'cleanupPlan' },
  { channel: IPC_INVOKE.skillsRefresh, method: 'list' }
] as const

const broadcastRootChannels = [
  { channel: IPC_INVOKE.packagesUpdateAll, method: 'updateAllPackages' },
  { channel: IPC_INVOKE.skillsCleanupThirdParty, method: 'cleanupThirdParty' },
  { channel: IPC_INVOKE.skillsRepairPermissions, method: 'repairPermissions' }
] as const

const skillForm = {
  name: 'fixture-skill',
  description: 'A fixture skill form',
  content: '# fixture',
  targetRoot: 'skills'
} as const

const builtinTarget = { collectionId: 'builtin:starter', skillIds: ['fixture-skill'], scope: 'global' } as const
const packageTarget = { source: 'npm:pi-fixture', scope: 'global' } as const
const packageTargets = [packageTarget] as const

const withIssuesChannels = [
  {
    channel: IPC_INVOKE.packagesRegistrySearch,
    method: 'searchRegistry',
    schema: piPackageRegistrySearchSchema,
    base: 'Invalid package Registry search',
    valid: { query: 'workflow', summaryOnly: true },
    args: [{ query: 'workflow', summaryOnly: true }]
  },
  {
    channel: IPC_INVOKE.packagesRegistryDetail,
    method: 'getRegistryPackageDetail',
    schema: piPackageRegistryDetailSchema,
    base: 'Invalid package Registry detail request',
    valid: { name: 'pi-workflow', refresh: true },
    args: ['pi-workflow', true]
  },
  {
    channel: IPC_INVOKE.skillRead,
    method: 'read',
    schema: pathSegmentSchema,
    base: 'Invalid skill path',
    valid: 'skills/fixture-skill/SKILL.md',
    args: ['skills/fixture-skill/SKILL.md']
  },
  {
    channel: IPC_INVOKE.skillCreate,
    method: 'create',
    schema: skillFormSchema,
    base: 'Invalid skill form',
    valid: { ...skillForm, unexpected: 'stripped' },
    args: [{ ...skillForm }]
  },
  {
    channel: IPC_INVOKE.skillUpdate,
    method: 'update',
    schema: skillFormSchema,
    base: 'Invalid skill form',
    valid: { ...skillForm },
    args: [{ ...skillForm }]
  },
  {
    channel: IPC_INVOKE.skillImport,
    method: 'import',
    schema: skillImportSchema,
    base: 'Invalid import input',
    valid: { source: 'downloads/skill', targetRoot: 'skills', name: 'fixture-skill' },
    args: [{ source: 'downloads/skill', targetRoot: 'skills', name: 'fixture-skill' }]
  },
  {
    channel: IPC_INVOKE.skillDelete,
    method: 'delete',
    schema: pathSegmentSchema,
    base: 'Invalid skill path',
    valid: 'skills/fixture-skill',
    args: ['skills/fixture-skill']
  }
] as const

const broadcastTargetChannels = [
  {
    channel: IPC_INVOKE.skillsInstallBuiltin,
    method: 'installBuiltinSkills',
    schema: builtinSkillMutationTargetSchema,
    base: 'Invalid built-in Skill target',
    valid: { ...builtinTarget },
    args: [{ ...builtinTarget }]
  },
  {
    channel: IPC_INVOKE.skillsUpdateBuiltin,
    method: 'updateBuiltinSkills',
    schema: builtinSkillMutationTargetSchema,
    base: 'Invalid built-in Skill target',
    valid: { ...builtinTarget },
    args: [{ ...builtinTarget }]
  },
  {
    channel: IPC_INVOKE.skillsUninstallBuiltin,
    method: 'uninstallBuiltinSkills',
    schema: builtinSkillMutationTargetSchema,
    base: 'Invalid built-in Skill target',
    valid: { ...builtinTarget },
    args: [{ ...builtinTarget }]
  },
  {
    channel: IPC_INVOKE.skillsInstallPackages,
    method: 'installPackages',
    schema: piPackageTargetsSchema,
    base: 'Invalid package targets',
    valid: packageTargets,
    args: [packageTargets]
  },
  {
    channel: IPC_INVOKE.skillsRemovePackages,
    method: 'removePackages',
    schema: piPackageTargetsSchema,
    base: 'Invalid package targets',
    valid: packageTargets,
    args: [packageTargets]
  },
  {
    channel: IPC_INVOKE.packagesUpdate,
    method: 'updatePackage',
    schema: piPackageTargetSchema,
    base: 'Invalid package target',
    valid: { ...packageTarget },
    args: [{ ...packageTarget }]
  },
  {
    channel: IPC_INVOKE.skillsRepairPackage,
    method: 'repairPackage',
    schema: piPackageTargetSchema,
    base: 'Invalid package target',
    valid: { ...packageTarget },
    args: [{ ...packageTarget }]
  },
  {
    channel: IPC_INVOKE.skillsRegisterPackage,
    method: 'registerPackage',
    schema: piPackageTargetSchema,
    base: 'Invalid package target',
    valid: { ...packageTarget },
    args: [{ ...packageTarget }]
  },
  {
    channel: IPC_INVOKE.skillsRemovePackage,
    method: 'removePackage',
    schema: piPackageTargetSchema,
    base: 'Invalid package target',
    valid: { ...packageTarget },
    args: [{ ...packageTarget }]
  },
  {
    channel: IPC_INVOKE.skillsDeleteOrphanPackage,
    method: 'deleteOrphanPackage',
    schema: piPackageTargetSchema,
    base: 'Invalid package target',
    valid: { ...packageTarget },
    args: [{ ...packageTarget }]
  }
] as const

const expectedChannels = [
  ...projectRootChannels.map((row) => row.channel),
  ...broadcastRootChannels.map((row) => row.channel),
  ...withIssuesChannels.map((row) => row.channel),
  ...broadcastTargetChannels.map((row) => row.channel),
  IPC_INVOKE.skillValidate
].sort()

describe('registerSkillsIpc', () => {
  it('registers exactly the 27 skills channels', () => {
    const { channels } = setup()
    expect(channels()).toEqual(expectedChannels)
  })

  it.each(projectRootChannels)(
    '$channel forwards the project root and rejects invalid input without issues',
    async ({ channel, method }) => {
      const { invoke, invokeError, issuesOf, onConfigChanged, skills } = setup()
      const service = skills[method]
      await invoke(channel, undefined)
      await invoke(channel, null)
      await invoke(channel, 'skills')
      expect(service).toHaveBeenNthCalledWith(1, undefined)
      expect(service).toHaveBeenNthCalledWith(2, null)
      expect(service).toHaveBeenNthCalledWith(3, 'skills')
      for (const input of [42, 'skills\0escape']) {
        const error = await invokeError(channel, input)
        expect(error.code).toBe('VALIDATION_ERROR')
        expect(error.message).toBe('Invalid project root')
        expect(issuesOf(error)).toBeUndefined()
      }
      expect(service).toHaveBeenCalledTimes(3)
      expect(onConfigChanged).not.toHaveBeenCalled()
    }
  )

  it.each(broadcastRootChannels)(
    '$channel forwards the project root, broadcasts once per success, and stays silent on failure',
    async ({ channel, method }) => {
      const { invoke, invokeError, issuesOf, onConfigChanged, skills } = setup()
      const service = skills[method]
      await invoke(channel, undefined)
      await invoke(channel, null)
      await invoke(channel, 'skills')
      expect(service).toHaveBeenNthCalledWith(1, undefined)
      expect(service).toHaveBeenNthCalledWith(2, null)
      expect(service).toHaveBeenNthCalledWith(3, 'skills')
      expect(onConfigChanged).toHaveBeenCalledTimes(3)
      for (const input of [42, 'skills\0escape']) {
        const error = await invokeError(channel, input)
        expect(error.code).toBe('VALIDATION_ERROR')
        expect(error.message).toBe('Invalid project root')
        expect(issuesOf(error)).toBeUndefined()
      }
      expect(onConfigChanged).toHaveBeenCalledTimes(3)
      service.mockRejectedValueOnce(new Error('boom'))
      expect(await invoke(channel, 'skills')).toMatchObject({ ok: false })
      expect(service).toHaveBeenCalledTimes(4)
      expect(onConfigChanged).toHaveBeenCalledTimes(3)
    }
  )

  it.each(withIssuesChannels)(
    '$channel validates its input against the schema and forwards the parsed value',
    async ({ channel, method, schema, base, valid, args }) => {
      const { invoke, invokeError, issuesOf, onConfigChanged, skills } = setup()
      const service = skills[method]
      const invalid = 42
      const error = await invokeError(channel, invalid)
      expect(error.code).toBe('VALIDATION_ERROR')
      expect(error.message.startsWith(base)).toBe(true)
      expect(issuesOf(error)).toEqual(schema.safeParse(invalid).error?.issues)
      expect(service).not.toHaveBeenCalled()
      expect(onConfigChanged).not.toHaveBeenCalled()
      const result = await invoke(channel, valid)
      expect(result.ok).toBe(true)
      expect(service).toHaveBeenCalledTimes(1)
      expect(service).toHaveBeenCalledWith(...args)
      expect(onConfigChanged).not.toHaveBeenCalled()
    }
  )

  it.each(broadcastTargetChannels)(
    '$channel validates its input, broadcasts once on success, and stays silent on failure',
    async ({ channel, method, schema, base, valid, args }) => {
      const { invoke, invokeError, issuesOf, onConfigChanged, skills } = setup()
      const service = skills[method]
      const invalid = 42
      const error = await invokeError(channel, invalid)
      expect(error.code).toBe('VALIDATION_ERROR')
      expect(error.message.startsWith(base)).toBe(true)
      expect(issuesOf(error)).toEqual(schema.safeParse(invalid).error?.issues)
      expect(service).not.toHaveBeenCalled()
      expect(onConfigChanged).not.toHaveBeenCalled()
      const result = await invoke(channel, valid)
      expect(result.ok).toBe(true)
      expect(service).toHaveBeenCalledTimes(1)
      expect(service).toHaveBeenCalledWith(...args)
      expect(onConfigChanged).toHaveBeenCalledTimes(1)
      onConfigChanged.mockClear()
      service.mockClear()
      service.mockRejectedValueOnce(new Error('boom'))
      expect(await invoke(channel, valid)).toMatchObject({ ok: false })
      expect(service).toHaveBeenCalledTimes(1)
      expect(onConfigChanged).not.toHaveBeenCalled()
    }
  )

  it('passes packagesRegistryDetail through with name and an absent refresh flag', async () => {
    const { invoke, onConfigChanged, skills } = setup()
    await invoke(IPC_INVOKE.packagesRegistryDetail, { name: 'pi-detail' })
    expect(skills.getRegistryPackageDetail).toHaveBeenCalledWith('pi-detail', undefined)
    expect(onConfigChanged).not.toHaveBeenCalled()
  })

  it('passes the mutating service result through after broadcasting', async () => {
    const { invokeOk, onConfigChanged } = setup()
    const data = await invokeOk(IPC_INVOKE.packagesUpdate, { ...packageTarget })
    expect(data).toEqual({ updated: true })
    expect(onConfigChanged).toHaveBeenCalledOnce()
  })

  it('ignores surplus positional arguments like the inline handlers did', async () => {
    const { invoke, onConfigChanged, skills } = setup()
    await invoke(IPC_INVOKE.skillsRefresh, 'skills', 'surplus')
    await invoke(IPC_INVOKE.skillRead, 'skills/fixture-skill/SKILL.md', 'surplus')
    expect(skills.list).toHaveBeenCalledWith('skills')
    expect(skills.read).toHaveBeenCalledWith('skills/fixture-skill/SKILL.md')
    expect(onConfigChanged).not.toHaveBeenCalled()
  })

  describe('skillValidate', () => {
    it('resolves invalid forms to { valid: false, issues } without throwing', async () => {
      const { invokeOk, onConfigChanged, skills } = setup()
      const invalid = 42
      const data = await invokeOk(IPC_INVOKE.skillValidate, invalid)
      const parsed = skillFormSchema.safeParse(invalid)
      if (parsed.success) throw new Error('fixture form must be invalid')
      expect(data).toEqual({
        valid: false,
        issues: parsed.error.issues.map((issue) => ({
          level: 'error',
          message: issue.message
        }))
      })
      expect(skills.validate).not.toHaveBeenCalled()
      expect(onConfigChanged).not.toHaveBeenCalled()
    })

    it('forwards a valid form to skills.validate with unknown keys stripped', async () => {
      const { invokeOk, onConfigChanged, skills } = setup()
      const data = await invokeOk(IPC_INVOKE.skillValidate, { ...skillForm, unexpected: true })
      expect(skills.validate).toHaveBeenCalledOnce()
      expect(skills.validate).toHaveBeenCalledWith({ ...skillForm })
      expect(data).toEqual({ valid: true, issues: [] })
      expect(onConfigChanged).not.toHaveBeenCalled()
    })
  })
})
