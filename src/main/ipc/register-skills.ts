import { z } from 'zod'
import { IPC_INVOKE } from '@shared/ipc/channels'
import {
  optionalProjectRootSchema,
  pathSegmentSchema,
  piPackageRegistryDetailSchema,
  piPackageRegistrySearchSchema,
  skillFormSchema,
  skillImportSchema
} from '@shared/schemas/domain'
import type { SkillsService } from '../services/skills-service'
import { ValidationError } from '../services/errors'
import type { IpcHandleRegistrar } from './trusted-ipc'
import { registerValidatedIpc } from './validated-ipc'

/**
 * Validate the first positional argument and attach the zod issues to the
 * thrown ValidationError's details. Kept local (not exported): the
 * broadcast-channel half of this registrar reuses it in this same file.
 */
function withIssues<T>(schema: z.ZodType<T>, message: string) {
  return (input: unknown): T => {
    const parsed = schema.safeParse(input)
    if (!parsed.success) throw new ValidationError(message, { issues: parsed.error.issues })
    return parsed.data
  }
}

/**
 * Registers the skills/packages IPC channels that never broadcast
 * configChanged; the mutating channels still register inline in register.ts
 * until they move here with their onConfigChanged callback.
 */
export function registerSkillsIpc(
  ipc: IpcHandleRegistrar,
  wrap: <T>(run: () => Promise<T>) => Promise<unknown>,
  skills: Pick<
    SkillsService,
    | 'list'
    | 'listPackages'
    | 'listMarket'
    | 'searchRegistry'
    | 'getRegistryPackageDetail'
    | 'checkPackageUpdates'
    | 'cleanupPlan'
    | 'read'
    | 'create'
    | 'update'
    | 'import'
    | 'validate'
    | 'delete'
  >
): void {
  // projectRoot channels: invalid input throws ValidationError('Invalid project root') without details.issues.
  registerValidatedIpc(
    ipc,
    wrap,
    IPC_INVOKE.skillsList,
    [{ schema: optionalProjectRootSchema, message: 'Invalid project root' }],
    (_event, projectRoot) => skills.list(projectRoot)
  )
  registerValidatedIpc(
    ipc,
    wrap,
    IPC_INVOKE.skillsPackages,
    [{ schema: optionalProjectRootSchema, message: 'Invalid project root' }],
    (_event, projectRoot) => skills.listPackages(projectRoot)
  )
  registerValidatedIpc(
    ipc,
    wrap,
    IPC_INVOKE.skillsMarket,
    [{ schema: optionalProjectRootSchema, message: 'Invalid project root' }],
    (_event, projectRoot) => skills.listMarket(projectRoot)
  )
  registerValidatedIpc(
    ipc,
    wrap,
    IPC_INVOKE.packagesCheckUpdates,
    [{ schema: optionalProjectRootSchema, message: 'Invalid project root' }],
    (_event, projectRoot) => skills.checkPackageUpdates(projectRoot)
  )
  registerValidatedIpc(
    ipc,
    wrap,
    IPC_INVOKE.skillsCleanupPlan,
    [{ schema: optionalProjectRootSchema, message: 'Invalid project root' }],
    (_event, projectRoot) => skills.cleanupPlan(projectRoot)
  )
  registerValidatedIpc(
    ipc,
    wrap,
    IPC_INVOKE.skillsRefresh,
    [{ schema: optionalProjectRootSchema, message: 'Invalid project root' }],
    (_event, projectRoot) => skills.list(projectRoot)
  )
  // Single-input channels whose ValidationError carries the zod issues in details.
  registerValidatedIpc(
    ipc,
    wrap,
    IPC_INVOKE.packagesRegistrySearch,
    [{ preprocess: withIssues(piPackageRegistrySearchSchema, 'Invalid package Registry search') }],
    (_event, input) => skills.searchRegistry(input)
  )
  registerValidatedIpc(
    ipc,
    wrap,
    IPC_INVOKE.packagesRegistryDetail,
    [
      {
        preprocess: withIssues(
          piPackageRegistryDetailSchema,
          'Invalid package Registry detail request'
        )
      }
    ],
    (_event, { name, refresh }) => skills.getRegistryPackageDetail(name, refresh)
  )
  registerValidatedIpc(
    ipc,
    wrap,
    IPC_INVOKE.skillRead,
    [{ preprocess: withIssues(pathSegmentSchema, 'Invalid skill path') }],
    (_event, skillPath) => skills.read(skillPath)
  )
  registerValidatedIpc(
    ipc,
    wrap,
    IPC_INVOKE.skillCreate,
    [{ preprocess: withIssues(skillFormSchema, 'Invalid skill form') }],
    (_event, form) => skills.create(form)
  )
  registerValidatedIpc(
    ipc,
    wrap,
    IPC_INVOKE.skillUpdate,
    [{ preprocess: withIssues(skillFormSchema, 'Invalid skill form') }],
    (_event, form) => skills.update(form)
  )
  registerValidatedIpc(
    ipc,
    wrap,
    IPC_INVOKE.skillImport,
    [{ preprocess: withIssues(skillImportSchema, 'Invalid import input') }],
    (_event, input) => skills.import(input)
  )
  registerValidatedIpc(
    ipc,
    wrap,
    IPC_INVOKE.skillDelete,
    [{ preprocess: withIssues(pathSegmentSchema, 'Invalid skill path') }],
    (_event, skillPath) => skills.delete(skillPath)
  )
  // skillValidate reports invalid forms as a payload instead of throwing.
  registerValidatedIpc(
    ipc,
    wrap,
    IPC_INVOKE.skillValidate,
    [{ preprocess: (form) => form }],
    async (_event, form) => {
      const r = skillFormSchema.safeParse(form)
      if (!r.success) {
        return {
          valid: false,
          issues: r.error.issues.map((i) => ({ level: 'error' as const, message: i.message }))
        }
      }
      return skills.validate(r.data)
    }
  )
}
