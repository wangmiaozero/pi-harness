// @vitest-environment jsdom
import { createPinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { askConfirm } from '@renderer/composables/useConfirmDialog'
import { i18n } from '@renderer/i18n'
import { useSettingsStore } from '@renderer/stores/settings'
import { useWorkspaceStore } from '@renderer/stores/workspace'
import { projectIdentityKey } from '@shared/workspace/project-identity'
import type { AppSettings } from '@shared/ipc/api-types'
import type {
  GitBranchContextAction,
  GitBranchInfo,
  GitContextMenuSelection,
  GitRepositoryOverview,
  GitRepositoryStatus,
  WorktreeInfo
} from '@shared/types/workspace'
import GitSidebar from './GitSidebar.vue'

const api = vi.hoisted(() => ({
  git: {
    overview: vi.fn(),
    action: vi.fn(),
    branchContextMenu: vi.fn(),
    statusMany: vi.fn()
  },
  worktrees: {
    list: vi.fn(),
    remove: vi.fn()
  },
  files: {
    list: vi.fn()
  },
  system: {
    openExternal: vi.fn()
  }
}))

const toastMock = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn()
}))

vi.mock('@renderer/composables/useApi', () => ({
  callApi: (call: () => unknown) => call(),
  getApi: () => api,
  getErrorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error))
}))
vi.mock('@renderer/composables/useConfirmDialog', () => ({ askConfirm: vi.fn() }))
vi.mock('vue-sonner', () => ({ toast: toastMock }))
vi.mock('@renderer/utils/echarts', () => ({
  echarts: { init: vi.fn(() => ({ setOption: vi.fn(), resize: vi.fn(), dispose: vi.fn() })) },
  chartTooltip: () => ({}),
  resolveThemeColor: (_name: string, fallback: string) => fallback,
  observeThemeChanges: vi.fn(() => vi.fn())
}))

interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason?: unknown) => void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const originalLocale = i18n.global.locale.value
const originalClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
const confirm = vi.mocked(askConfirm)
const clipboardWriteText = vi.fn<(_text: string) => Promise<void>>()

const repoA = '/projects/repo-a'
const repoB = '/projects/repo-b'
const subRoot = '/projects/monorepo/apps/web'
const monorepoRoot = '/projects/monorepo'
const wtA = '/projects/repo-a-wt'
const wtB = '/projects/repo-b-wt'
const wtSub = '/projects/monorepo-wt'

let wrapper: VueWrapper | undefined
let pinia: ReturnType<typeof createPinia>
let workspace: ReturnType<typeof useWorkspaceStore>
let settings: ReturnType<typeof useSettingsStore>

function makeStatus(
  folderPath: string,
  repositoryRoot: string | null = folderPath,
  branch = 'main'
): GitRepositoryStatus {
  return {
    folderId: projectIdentityKey(folderPath),
    folderName: folderPath.split('/').pop() ?? folderPath,
    isGitRepository: repositoryRoot !== null,
    repositoryRoot,
    files: [],
    additions: 0,
    deletions: 0,
    branch: repositoryRoot ? branch : null
  }
}

function makeBranch(
  name: string,
  overrides: Partial<GitBranchInfo> = {}
): GitBranchInfo {
  const type = overrides.type ?? 'local'
  return {
    name,
    fullName: type === 'local' ? `refs/heads/${name}` : `refs/remotes/${name}`,
    type,
    tipHash: `${name}-hash`,
    upstream: null,
    ahead: 0,
    behind: 0,
    current: false,
    ...overrides
  }
}

function makeOverview(tagName: string, stashMessage: string, branchName = 'feature'): GitRepositoryOverview {
  return {
    currentBranch: 'main',
    detached: false,
    branches: [
      makeBranch('main', { current: true, tipHash: 'main-hash' }),
      makeBranch(branchName, { upstream: 'origin/main', tipHash: `${branchName}-hash` }),
      makeBranch('origin/main', { type: 'remote', tipHash: 'origin-main-hash' })
    ],
    remotes: [{ name: 'origin', url: 'https://example.com/repo.git' }],
    stashCount: 1,
    stashes: [
      {
        ref: 'stash@{0}',
        message: stashMessage,
        timestamp: Math.floor(Date.parse('2026-12-27T00:00:00Z') / 1000),
        baseHash: 'base-hash'
      }
    ],
    tags: [{ name: tagName, hash: '1234567890abcdef' }],
    activity: [
      {
        date: '2026-12-27',
        commits: 2,
        authors: [{ name: 'Ada', email: 'ada@example.com', commits: 2 }]
      }
    ],
    pullRequests: {
      provider: null,
      available: false,
      authenticated: false,
      message: null,
      items: []
    },
    submodules: []
  }
}

function makeWorktrees(mainPath: string, extraPath: string, branch: string): WorktreeInfo[] {
  return [
    { path: mainPath, branch: 'main', isMain: true },
    { path: extraPath, branch, isMain: false }
  ]
}

const overviewA = makeOverview('v1.0.0-a', 'stash-in-a', 'feature-a')
const overviewB = makeOverview('v1.0.0-b', 'stash-in-b', 'feature-b')
const overviewSub = makeOverview('v1.0.0-sub', 'stash-in-sub', 'feature-sub')

function setupStores(options?: {
  roots?: string[]
  statuses?: GitRepositoryStatus[]
  mingSkin?: boolean
}) {
  const roots = options?.roots ?? [repoA, repoB]
  const statuses = options?.statuses ?? [makeStatus(repoA), makeStatus(repoB)]
  pinia = createPinia()
  workspace = useWorkspaceStore(pinia)
  settings = useSettingsStore(pinia)
  workspace.pickedCwd = roots[0] ?? null
  workspace.importedProjectRoots = roots
  workspace.gitStatuses = statuses
  workspace.gitStatus = statuses[0] ?? null
  workspace.selectedGitFolderId = statuses[0]?.folderId ?? null
  if (options?.mingSkin) {
    settings.settings = {
      mascotUnlocked: true,
      mascotStyle: 'mingSnow'
    } as unknown as AppSettings
  }
  api.git.statusMany.mockImplementation(async (cwds: string[]) =>
    cwds.map((cwd) => statuses.find((item) => item.folderId === projectIdentityKey(cwd)) ?? makeStatus(cwd))
  )
}

function mountSidebar() {
  wrapper = mount(GitSidebar, { global: { plugins: [pinia, i18n] } })
  return wrapper
}

function projectButton(folderName: string) {
  const button = wrapper!
    .findAll('[data-testid="git-project-list"] button')
    .find((node) => node.text().includes(folderName))
  expect(button).toBeTruthy()
  return button!
}

async function switchTo(folderName: string) {
  await projectButton(folderName).trigger('click')
}

async function openContextMenu(selector: string) {
  await wrapper!.get(selector).trigger('contextmenu', { clientX: 20, clientY: 20 })
  await flushPromises()
}

function findMenuItem(testId: string, label: string): HTMLButtonElement | undefined {
  const menu = document.body.querySelector(`[data-testid="${testId}"]`)
  if (!menu) return undefined
  return Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')).find(
    (item) => item.textContent?.trim() === label
  )
}

async function clickMenuItem(testId: string, label: string) {
  const item = findMenuItem(testId, label)
  expect(item).toBeTruthy()
  item!.click()
  await flushPromises()
}

async function openPromptFromBranchCreate() {
  await wrapper!.get('[data-testid="git-create-branch-sidebar"]').trigger('click')
  await flushPromises()
  const input = document.body.querySelector<HTMLInputElement>('[role="dialog"] input')
  expect(input).toBeTruthy()
  input!.value = 'new-branch'
  input!.dispatchEvent(new Event('input', { bubbles: true }))
  await flushPromises()
}

async function submitOpenPrompt() {
  const confirmBtn = Array.from(
    document.body.querySelectorAll<HTMLButtonElement>('[role="dialog"] footer button')
  ).find((btn) => btn.textContent?.trim() === i18n.global.t('common.confirm'))
  expect(confirmBtn).toBeTruthy()
  confirmBtn!.click()
  await flushPromises()
}

beforeEach(() => {
  i18n.global.locale.value = 'en-US'
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-28T00:00:00Z'))
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: clipboardWriteText }
  })
  clipboardWriteText.mockResolvedValue(undefined)
  api.git.action.mockResolvedValue(undefined)
  api.git.branchContextMenu.mockResolvedValue(null)
  api.files.list.mockResolvedValue([])
  api.system.openExternal.mockResolvedValue(undefined)
  api.worktrees.remove.mockResolvedValue(undefined)
  api.worktrees.list.mockImplementation(async (cwd: string) => {
    if (cwd === repoA) return makeWorktrees(repoA, wtA, 'wt-branch-a')
    if (cwd === repoB) return makeWorktrees(repoB, wtB, 'wt-branch-b')
    if (cwd === subRoot) return makeWorktrees(monorepoRoot, wtSub, 'wt-branch-sub')
    return []
  })
  api.git.overview.mockImplementation(async (cwd: string) => {
    if (cwd === repoA) return overviewA
    if (cwd === repoB) return overviewB
    if (cwd === subRoot) return overviewSub
    return overviewA
  })
  confirm.mockResolvedValue(false)
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  document.body.innerHTML = ''
  i18n.global.locale.value = originalLocale
  confirm.mockReset()
  api.git.overview.mockReset()
  api.git.action.mockReset()
  api.git.branchContextMenu.mockReset()
  api.git.statusMany.mockReset()
  api.worktrees.list.mockReset()
  api.worktrees.remove.mockReset()
  api.files.list.mockReset()
  api.system.openExternal.mockReset()
  clipboardWriteText.mockReset()
  toastMock.success.mockReset()
  toastMock.error.mockReset()
  if (originalClipboardDescriptor) {
    Object.defineProperty(navigator, 'clipboard', originalClipboardDescriptor)
  } else {
    delete (navigator as { clipboard?: Clipboard }).clipboard
  }
  vi.restoreAllMocks()
})

describe('GitSidebar repository isolation and cross-repository guards', () => {
  it('clears stale lists, shows loading, and closes context menus, prompt dialog, and activity dialog immediately when switching repositories', async () => {
    setupStores({ mingSkin: true })
    mountSidebar()
    await flushPromises()

    expect(wrapper!.text()).toContain('feature-a')
    expect(wrapper!.text()).toContain('v1.0.0-a')
    expect(wrapper!.text()).toContain('stash-in-a')

    // Keep repository B refresh pending so we observe the immediate switch state.
    const pendingB = deferred<GitRepositoryOverview>()
    api.git.overview.mockImplementation((cwd: string) =>
      cwd === repoB ? pendingB.promise : Promise.resolve(overviewA)
    )

    // 1. Custom branch menu + expanded worktrees section
    await wrapper!.get('[data-testid="git-section-worktrees"]').trigger('click')
    expect(wrapper!.text()).toContain('wt-branch-a')
    await openContextMenu('[data-git-branch="feature-a"]')
    expect(document.body.querySelector('[data-testid="git-branch-context-menu"]')).toBeTruthy()

    await switchTo('repo-b')
    await flushPromises()

    expect(wrapper!.text()).not.toContain('feature-a')
    expect(wrapper!.text()).not.toContain('v1.0.0-a')
    expect(wrapper!.text()).not.toContain('stash-in-a')
    expect(wrapper!.text()).not.toContain('wt-branch-a')
    expect(wrapper!.text()).not.toContain(String(i18n.global.t('workspace.gitDetachedHead')))
    expect(wrapper!.text()).toContain(String(i18n.global.t('common.loading')))
    expect(document.body.querySelector('[data-testid="git-branch-context-menu"]')).toBeNull()

    // Finish B, then switch back to A for remaining overlays.
    pendingB.resolve(overviewB)
    await flushPromises()
    expect(wrapper!.text()).toContain('feature-b')

    const pendingA = deferred<GitRepositoryOverview>()
    api.git.overview.mockImplementation((cwd: string) =>
      cwd === repoA ? pendingA.promise : Promise.resolve(overviewB)
    )

    // 2. Tag context menu
    await openContextMenu('button[title^="v1.0.0-b"]')
    expect(document.body.querySelector('[data-testid="git-tag-context-menu"]')).toBeTruthy()
    await switchTo('repo-a')
    await flushPromises()
    expect(document.body.querySelector('[data-testid="git-tag-context-menu"]')).toBeNull()
    pendingA.resolve(overviewA)
    await flushPromises()

    // 3. Stash context menu
    const pendingB2 = deferred<GitRepositoryOverview>()
    api.git.overview.mockImplementation((cwd: string) =>
      cwd === repoB ? pendingB2.promise : Promise.resolve(overviewA)
    )
    await openContextMenu('button[title="stash-in-a"]')
    expect(document.body.querySelector('[data-testid="git-stash-context-menu"]')).toBeTruthy()
    await switchTo('repo-b')
    await flushPromises()
    expect(document.body.querySelector('[data-testid="git-stash-context-menu"]')).toBeNull()
    pendingB2.resolve(overviewB)
    await flushPromises()

    // 4. Create/rename prompt dialog
    const pendingA2 = deferred<GitRepositoryOverview>()
    api.git.overview.mockImplementation((cwd: string) =>
      cwd === repoA ? pendingA2.promise : Promise.resolve(overviewB)
    )
    await openPromptFromBranchCreate()
    expect(document.body.querySelector('[role="dialog"]')).toBeTruthy()
    await switchTo('repo-a')
    await flushPromises()
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
    pendingA2.resolve(overviewA)
    await flushPromises()

    // 5. Activity details dialog
    const pendingB3 = deferred<GitRepositoryOverview>()
    api.git.overview.mockImplementation((cwd: string) =>
      cwd === repoB ? pendingB3.promise : Promise.resolve(overviewA)
    )
    await wrapper!.get('[data-testid="git-activity-open"]').trigger('click')
    await flushPromises()
    expect(document.body.querySelector('[data-testid="git-activity-details"]')).toBeTruthy()
    await switchTo('repo-b')
    await flushPromises()
    expect(document.body.querySelector('[data-testid="git-activity-details"]')).toBeNull()
    pendingB3.resolve(overviewB)
    await flushPromises()
  })

  it('clears stale state even when workspace.selectGitRepository returns early for an unloaded root', async () => {
    setupStores({ roots: [repoA, repoB], statuses: [makeStatus(repoA), makeStatus(repoB)] })
    mountSidebar()
    await flushPromises()
    expect(wrapper!.text()).toContain('feature-a')

    // Simulate early return from selectGitRepository before gitStatus updates.
    const pendingB = deferred<GitRepositoryOverview>()
    api.git.overview.mockImplementation((cwd: string) =>
      cwd === repoB ? pendingB.promise : Promise.resolve(overviewA)
    )
    const origSelect = workspace.selectGitRepository
    workspace.selectGitRepository = () => {
      // Simulate early return before gitStatus updates.
    }
    await switchTo('repo-b')
    await flushPromises()
    workspace.selectGitRepository = origSelect

    expect(wrapper!.text()).not.toContain('feature-a')
    expect(wrapper!.text()).not.toContain(String(i18n.global.t('workspace.gitDetachedHead')))
    expect(wrapper!.text()).toContain(String(i18n.global.t('common.loading')))
    pendingB.resolve(overviewB)
    await flushPromises()
  })

  it('preserves the existing list during an in-place refresh and allows operations on a subdirectory root', async () => {
    setupStores({
      roots: [subRoot],
      statuses: [makeStatus(subRoot, monorepoRoot)]
    })
    mountSidebar()
    await flushPromises()

    expect(wrapper!.text()).toContain('feature-sub')

    const pendingRefresh = deferred<GitRepositoryOverview>()
    api.git.overview.mockImplementation(() => pendingRefresh.promise)

    // In-place refresh via gitRevision bump + re-selecting the same folder.
    workspace.gitRevision += 1
    await switchTo('web')
    await flushPromises()

    expect(wrapper!.text()).toContain('feature-sub')
    expect(wrapper!.text()).not.toContain(String(i18n.global.t('common.loading')))

    pendingRefresh.resolve(overviewSub)
    await flushPromises()

    // Quick stash sends repositoryRoot (monorepoRoot), not subdirectory root.
    await wrapper!.get(`button[aria-label="${i18n.global.t('workspace.gitStash')}"]`).trigger('click')
    await flushPromises()
    expect(api.git.action).toHaveBeenCalledWith({ cwd: monorepoRoot, action: 'stash' })

    // Worktree removal uses selected subdirectory root (subRoot).
    await wrapper!.get('[data-testid="git-section-worktrees"]').trigger('click')
    confirm.mockResolvedValueOnce(true)
    const wtDeleteBtn = wrapper!
      .findAll('button')
      .find((node) => node.text().trim() === String(i18n.global.t('common.delete')))
    expect(wtDeleteBtn).toBeTruthy()
    await wtDeleteBtn!.trigger('click')
    await flushPromises()
    expect(api.worktrees.remove).toHaveBeenCalledWith(subRoot, wtSub, false)
  })

  it('ignores stale refresh resolutions and rejections from repository A after switching to repository B', async () => {
    setupStores()
    const pendingOverviewA = deferred<GitRepositoryOverview>()
    const pendingOverviewB = deferred<GitRepositoryOverview>()
    api.git.overview.mockImplementation((cwd: string) =>
      cwd === repoA ? pendingOverviewA.promise : pendingOverviewB.promise
    )

    mountSidebar()
    await flushPromises()
    await switchTo('repo-b')
    await flushPromises()

    // Stale resolution from A must not populate B or clear loading.
    pendingOverviewA.resolve(overviewA)
    await flushPromises()
    expect(wrapper!.text()).not.toContain('feature-a')
    expect(wrapper!.text()).toContain(String(i18n.global.t('common.loading')))

    // Stale rejection from A (via a second switch A -> B) must not toast or clear loading.
    pendingOverviewB.resolve(overviewB)
    await flushPromises()
    expect(wrapper!.text()).toContain('feature-b')

    const failingOverviewB = deferred<GitRepositoryOverview>()
    const nextOverviewA = deferred<GitRepositoryOverview>()
    api.git.overview.mockImplementation((cwd: string) =>
      cwd === repoB ? failingOverviewB.promise : nextOverviewA.promise
    )
    workspace.gitRevision += 1
    await flushPromises()
    await switchTo('repo-a')
    await flushPromises()

    failingOverviewB.reject(new Error('stale repo-b failure'))
    await flushPromises()
    expect(toastMock.error).not.toHaveBeenCalled()
    expect(wrapper!.text()).toContain(String(i18n.global.t('common.loading')))

    nextOverviewA.resolve(overviewA)
    await flushPromises()
    expect(wrapper!.text()).toContain('feature-a')
  })

  it('aborts stash, tag, and worktree confirmations after repository switch or unmount', async () => {
    setupStores()
    mountSidebar()
    await flushPromises()

    // Stash drop confirmation -> switch to B -> confirm => 0 writes.
    const dropConfirm = deferred<boolean>()
    confirm.mockReturnValueOnce(dropConfirm.promise)
    await openContextMenu('button[title="stash-in-a"]')
    await clickMenuItem('git-stash-context-menu', 'Drop…')
    await switchTo('repo-b')
    await flushPromises()
    dropConfirm.resolve(true)
    await flushPromises()
    expect(api.git.action).not.toHaveBeenCalled()

    // Tag delete confirmation -> switch back to A -> confirm => 0 writes.
    const tagConfirm = deferred<boolean>()
    confirm.mockReturnValueOnce(tagConfirm.promise)
    await openContextMenu('button[title^="v1.0.0-b"]')
    await clickMenuItem('git-tag-context-menu', 'Delete tag…')
    await switchTo('repo-a')
    await flushPromises()
    tagConfirm.resolve(true)
    await flushPromises()
    expect(api.git.action).not.toHaveBeenCalled()

    // Worktree delete confirmation -> switch to B -> confirm => 0 removes.
    await wrapper!.get('[data-testid="git-section-worktrees"]').trigger('click')
    const wtConfirm = deferred<boolean>()
    confirm.mockReturnValueOnce(wtConfirm.promise)
    const wtDeleteBtn = wrapper!
      .findAll('button')
      .find((node) => node.text().trim() === String(i18n.global.t('common.delete')))
    await wtDeleteBtn!.trigger('click')
    await switchTo('repo-b')
    await flushPromises()
    wtConfirm.resolve(true)
    await flushPromises()
    expect(api.worktrees.remove).not.toHaveBeenCalled()

    // Worktree delete confirmation -> unmount -> confirm => 0 removes.
    const unmountConfirm = deferred<boolean>()
    confirm.mockReturnValueOnce(unmountConfirm.promise)
    const wtDeleteBtnB = wrapper!
      .findAll('button')
      .find((node) => node.text().trim() === String(i18n.global.t('common.delete')))
    await wtDeleteBtnB!.trigger('click')
    wrapper!.unmount()
    wrapper = undefined
    unmountConfirm.resolve(true)
    await flushPromises()
    expect(api.worktrees.remove).not.toHaveBeenCalled()
  })

  it.each<GitContextMenuSelection<GitBranchContextAction>>([
    { action: 'checkout' },
    { action: 'push' },
    { action: 'delete' },
    { action: 'merge' },
    { action: 'rebase' },
    { action: 'set-upstream', value: 'origin/main' },
    { action: 'unset-upstream' },
    { action: 'copy-name' },
    { action: 'create-branch' },
    { action: 'rename' }
  ])('aborts native branch context menu action %o after switching repositories', async (selection) => {
    setupStores()
    mountSidebar()
    await flushPromises()

    const pendingMenu = deferred<GitContextMenuSelection<GitBranchContextAction> | null>()
    api.git.branchContextMenu.mockReturnValueOnce(pendingMenu.promise)

    await wrapper!.get('[data-git-branch="feature-a"]').trigger('contextmenu')
    expect(api.git.branchContextMenu).toHaveBeenCalledTimes(1)

    await switchTo('repo-b')
    await flushPromises()

    pendingMenu.resolve(selection)
    await flushPromises()

    expect(api.git.action).not.toHaveBeenCalled()
    expect(confirm).not.toHaveBeenCalled()
    expect(clipboardWriteText).not.toHaveBeenCalled()
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
  })

  it('aborts native branch delete confirmation after switching repositories', async () => {
    setupStores()
    mountSidebar()
    await flushPromises()

    const pendingMenu = deferred<GitContextMenuSelection<GitBranchContextAction> | null>()
    const deleteConfirm = deferred<boolean>()
    api.git.branchContextMenu.mockReturnValueOnce(pendingMenu.promise)
    confirm.mockReturnValueOnce(deleteConfirm.promise)

    await wrapper!.get('[data-git-branch="feature-a"]').trigger('contextmenu')
    pendingMenu.resolve({ action: 'delete' })
    await flushPromises()
    expect(confirm).toHaveBeenCalledTimes(1)

    await switchTo('repo-b')
    await flushPromises()
    deleteConfirm.resolve(true)
    await flushPromises()

    expect(api.git.action).not.toHaveBeenCalled()
  })

  it('aborts custom branch menu confirmations on repository switch or unmount', async () => {
    setupStores({ mingSkin: true })
    mountSidebar()
    await flushPromises()

    // Branch delete confirmation opened via custom menu -> switch to B -> confirm => 0 writes.
    const branchConfirm = deferred<boolean>()
    confirm.mockReturnValueOnce(branchConfirm.promise)
    await openContextMenu('[data-git-branch="feature-a"]')
    await clickMenuItem('git-branch-context-menu', 'Delete branch…')
    await switchTo('repo-b')
    await flushPromises()
    branchConfirm.resolve(true)
    await flushPromises()
    expect(api.git.action).not.toHaveBeenCalled()

    // Unmount during branch merge confirm => 0 writes.
    const mergeConfirm = deferred<boolean>()
    confirm.mockReturnValueOnce(mergeConfirm.promise)
    await openContextMenu('[data-git-branch="feature-b"]')
    await clickMenuItem('git-branch-context-menu', 'Merge into current branch')
    wrapper!.unmount()
    wrapper = undefined
    mergeConfirm.resolve(true)
    await flushPromises()
    expect(api.git.action).not.toHaveBeenCalled()
  })

  it('closes prompt dialog and blocks submission after switching repositories', async () => {
    setupStores()
    mountSidebar()
    await flushPromises()

    await openPromptFromBranchCreate()
    await switchTo('repo-b')
    await flushPromises()

    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
    expect(api.git.action).not.toHaveBeenCalled()
  })

  it('guards submitPrompt when repository ownership changes while prompt stays open', async () => {
    setupStores()
    mountSidebar()
    await flushPromises()

    await openPromptFromBranchCreate()
    expect(document.body.querySelector('[role="dialog"]')).toBeTruthy()

    // Change folderId while keeping repositoryRoot unchanged so the dialog remains open.
    workspace.gitStatus = { ...makeStatus(repoA), folderId: projectIdentityKey(repoB) }
    await submitOpenPrompt()

    expect(api.git.action).not.toHaveBeenCalled()
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
  })

  it('isolates busy state per repository and suppresses stale write completion toast and refresh', async () => {
    setupStores()
    mountSidebar()
    await flushPromises()

    const pendingActionA = deferred<void>()
    api.git.action.mockImplementation((req: { cwd: string }) =>
      req.cwd === repoA ? pendingActionA.promise : Promise.resolve()
    )

    // Start quick stash on A.
    await wrapper!.get(`button[aria-label="${i18n.global.t('workspace.gitStash')}"]`).trigger('click')
    await flushPromises()
    expect(api.git.action).toHaveBeenCalledTimes(1)
    expect(api.git.action).toHaveBeenLastCalledWith({ cwd: repoA, action: 'stash' })

    // Switch to B while A is still in flight; B must not be blocked.
    await switchTo('repo-b')
    await flushPromises()
    const stashBtnB = wrapper!.get(`button[aria-label="${i18n.global.t('workspace.gitStash')}"]`)
    expect((stashBtnB.element as HTMLButtonElement).disabled).toBe(false)
    await stashBtnB.trigger('click')
    await flushPromises()
    expect(api.git.action).toHaveBeenCalledTimes(2)
    expect(api.git.action).toHaveBeenLastCalledWith({ cwd: repoB, action: 'stash' })

    // Switching back to A while pendingActionA is still unresolved keeps A's button disabled.
    await switchTo('repo-a')
    await flushPromises()
    const stashBtnA = wrapper!.get(`button[aria-label="${i18n.global.t('workspace.gitStash')}"]`)
    expect((stashBtnA.element as HTMLButtonElement).disabled).toBe(true)

    await switchTo('repo-b')
    await flushPromises()
    toastMock.success.mockClear()
    toastMock.error.mockClear()
    api.git.overview.mockClear()
    api.git.statusMany.mockClear()

    // Now finish A while viewing B: must not toast or refresh A.
    pendingActionA.resolve()
    await flushPromises()
    expect(toastMock.success).not.toHaveBeenCalled()
    expect(toastMock.error).not.toHaveBeenCalled()
    expect(api.git.overview).not.toHaveBeenCalled()
    expect(api.git.statusMany).not.toHaveBeenCalled()
  })

  it('suppresses stale write rejection toast after switching repositories', async () => {
    setupStores()
    mountSidebar()
    await flushPromises()

    const pendingActionA = deferred<void>()
    api.git.action.mockReturnValueOnce(pendingActionA.promise)

    await wrapper!.get(`button[aria-label="${i18n.global.t('workspace.gitStash')}"]`).trigger('click')
    await flushPromises()
    await switchTo('repo-b')
    await flushPromises()

    pendingActionA.reject(new Error('late repo-a write error'))
    await flushPromises()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('suppresses runAction late resolve and rejection toasts and refreshes after unmount', async () => {
    setupStores()
    mountSidebar()
    await flushPromises()

    const lateResolve = deferred<void>()
    api.git.action.mockReturnValueOnce(lateResolve.promise)
    await wrapper!.get(`button[aria-label="${i18n.global.t('workspace.gitStash')}"]`).trigger('click')
    await flushPromises()
    api.git.overview.mockClear()
    api.git.statusMany.mockClear()
    wrapper!.unmount()
    wrapper = undefined

    lateResolve.resolve()
    await flushPromises()
    expect(toastMock.success).not.toHaveBeenCalled()
    expect(toastMock.error).not.toHaveBeenCalled()
    expect(api.git.overview).not.toHaveBeenCalled()
    expect(api.git.statusMany).not.toHaveBeenCalled()

    mountSidebar()
    await flushPromises()
    const lateReject = deferred<void>()
    api.git.action.mockReturnValueOnce(lateReject.promise)
    await wrapper!.get(`button[aria-label="${i18n.global.t('workspace.gitStash')}"]`).trigger('click')
    await flushPromises()
    api.git.overview.mockClear()
    api.git.statusMany.mockClear()
    wrapper!.unmount()
    wrapper = undefined

    lateReject.reject(new Error('late action error after unmount'))
    await flushPromises()
    expect(toastMock.success).not.toHaveBeenCalled()
    expect(toastMock.error).not.toHaveBeenCalled()
    expect(api.git.overview).not.toHaveBeenCalled()
    expect(api.git.statusMany).not.toHaveBeenCalled()
  })

  it('suppresses refresh() late rejection toast after unmount', async () => {
    setupStores()
    const pendingOverview = deferred<GitRepositoryOverview>()
    api.git.overview.mockImplementation(() => pendingOverview.promise)
    mountSidebar()
    await flushPromises()
    wrapper!.unmount()
    wrapper = undefined

    pendingOverview.reject(new Error('late refresh error after unmount'))
    await flushPromises()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('aborts native branchContextMenu resolving after unmount', async () => {
    setupStores()
    mountSidebar()
    await flushPromises()

    const pendingMenu = deferred<GitContextMenuSelection<GitBranchContextAction> | null>()
    api.git.branchContextMenu.mockReturnValueOnce(pendingMenu.promise)
    await wrapper!.get('[data-git-branch="feature-a"]').trigger('contextmenu')
    expect(api.git.branchContextMenu).toHaveBeenCalledTimes(1)

    wrapper!.unmount()
    wrapper = undefined
    pendingMenu.resolve({ action: 'delete' })
    await flushPromises()

    expect(api.git.action).not.toHaveBeenCalled()
    expect(confirm).not.toHaveBeenCalled()
    expect(clipboardWriteText).not.toHaveBeenCalled()
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
  })

  it('suppresses worktrees.remove late resolve and reject after repository switch or unmount', async () => {
    setupStores()
    mountSidebar()
    await flushPromises()

    const clickWorktreeDelete = async () => {
      const btn = wrapper!
        .findAll('button')
        .find((node) => node.text().trim() === String(i18n.global.t('common.delete')))
      expect(btn).toBeTruthy()
      await btn!.trigger('click')
      await flushPromises()
    }

    await wrapper!.get('[data-testid="git-section-worktrees"]').trigger('click')

    // Late resolve after switch
    const lateResolveSwitch = deferred<void>()
    api.worktrees.remove.mockReturnValueOnce(lateResolveSwitch.promise)
    confirm.mockResolvedValueOnce(true)
    await clickWorktreeDelete()
    await switchTo('repo-b')
    await flushPromises()
    api.git.overview.mockClear()
    api.git.statusMany.mockClear()
    lateResolveSwitch.resolve()
    await flushPromises()
    expect(toastMock.error).not.toHaveBeenCalled()
    expect(api.git.overview).not.toHaveBeenCalled()
    expect(api.git.statusMany).not.toHaveBeenCalled()

    // Late reject after switch
    const lateRejectSwitch = deferred<void>()
    api.worktrees.remove.mockReturnValueOnce(lateRejectSwitch.promise)
    confirm.mockResolvedValueOnce(true)
    await clickWorktreeDelete()
    await switchTo('repo-a')
    await flushPromises()
    lateRejectSwitch.reject(new Error('late remove error after switch'))
    await flushPromises()
    expect(toastMock.error).not.toHaveBeenCalled()

    // Late resolve after unmount
    const lateResolveUnmount = deferred<void>()
    api.worktrees.remove.mockReturnValueOnce(lateResolveUnmount.promise)
    confirm.mockResolvedValueOnce(true)
    await clickWorktreeDelete()
    api.git.overview.mockClear()
    api.git.statusMany.mockClear()
    wrapper!.unmount()
    wrapper = undefined
    lateResolveUnmount.resolve()
    await flushPromises()
    expect(toastMock.error).not.toHaveBeenCalled()
    expect(api.git.overview).not.toHaveBeenCalled()
    expect(api.git.statusMany).not.toHaveBeenCalled()

    // Late reject after unmount
    mountSidebar()
    await flushPromises()
    await wrapper!.get('[data-testid="git-section-worktrees"]').trigger('click')
    const lateRejectUnmount = deferred<void>()
    api.worktrees.remove.mockReturnValueOnce(lateRejectUnmount.promise)
    confirm.mockResolvedValueOnce(true)
    await clickWorktreeDelete()
    wrapper!.unmount()
    wrapper = undefined
    lateRejectUnmount.reject(new Error('late remove error after unmount'))
    await flushPromises()
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('executes single normal actions against repository A and refreshes when staying in repository A', async () => {
    setupStores({ mingSkin: true })
    mountSidebar()
    await flushPromises()

    const resetActionMocks = () => {
      api.git.action.mockClear()
      api.git.overview.mockClear()
      toastMock.success.mockClear()
    }
    const expectSingleAction = (expected: Record<string, unknown>) => {
      expect(api.git.action).toHaveBeenCalledTimes(1)
      expect(api.git.action).toHaveBeenCalledWith(expected)
      expect(api.git.overview).toHaveBeenCalledWith(repoA)
      expect(toastMock.success).toHaveBeenCalledTimes(1)
    }

    // Quick stash
    resetActionMocks()
    await wrapper!.get(`button[aria-label="${i18n.global.t('workspace.gitStash')}"]`).trigger('click')
    await flushPromises()
    expectSingleAction({ cwd: repoA, action: 'stash' })

    // Stash apply / pop / drop
    resetActionMocks()
    await openContextMenu('button[title="stash-in-a"]')
    await clickMenuItem('git-stash-context-menu', 'Apply (keep stash)')
    expectSingleAction({ cwd: repoA, action: 'stash-apply', target: 'stash@{0}' })

    resetActionMocks()
    await openContextMenu('button[title="stash-in-a"]')
    await clickMenuItem('git-stash-context-menu', 'Pop (apply and remove)')
    expectSingleAction({ cwd: repoA, action: 'stash-pop', target: 'stash@{0}' })

    resetActionMocks()
    confirm.mockResolvedValueOnce(true)
    await openContextMenu('button[title="stash-in-a"]')
    await clickMenuItem('git-stash-context-menu', 'Drop…')
    expectSingleAction({ cwd: repoA, action: 'stash-drop', target: 'stash@{0}' })

    // Branch double-click checkout
    resetActionMocks()
    await wrapper!.get('[data-git-branch="feature-a"]').trigger('dblclick')
    await flushPromises()
    expectSingleAction({ cwd: repoA, action: 'checkout-branch', target: 'feature-a' })

    // Tag checkout / push / copy / delete
    resetActionMocks()
    await openContextMenu('button[title^="v1.0.0-a"]')
    await clickMenuItem('git-tag-context-menu', 'Checkout (detached)')
    expectSingleAction({ cwd: repoA, action: 'checkout-tag', target: 'v1.0.0-a' })

    resetActionMocks()
    await openContextMenu('button[title^="v1.0.0-a"]')
    await clickMenuItem('git-tag-context-menu', 'Push tag')
    expectSingleAction({ cwd: repoA, action: 'push-tag', target: 'v1.0.0-a' })

    resetActionMocks()
    await openContextMenu('button[title^="v1.0.0-a"]')
    await clickMenuItem('git-tag-context-menu', 'Copy tag name')
    expect(clipboardWriteText).toHaveBeenCalledTimes(1)
    expect(clipboardWriteText).toHaveBeenCalledWith('v1.0.0-a')
    expect(api.git.action).not.toHaveBeenCalled()

    resetActionMocks()
    confirm.mockResolvedValueOnce(true)
    await openContextMenu('button[title^="v1.0.0-a"]')
    await clickMenuItem('git-tag-context-menu', 'Delete tag…')
    expectSingleAction({ cwd: repoA, action: 'delete-tag', target: 'v1.0.0-a' })

    // Prompt dialogs: create branch, rename branch, create tag
    resetActionMocks()
    await openPromptFromBranchCreate()
    await submitOpenPrompt()
    expectSingleAction({ cwd: repoA, action: 'create-branch', name: 'new-branch' })

    resetActionMocks()
    await openContextMenu('[data-git-branch="feature-a"]')
    await clickMenuItem('git-branch-context-menu', 'Rename…')
    const renameInput = document.body.querySelector<HTMLInputElement>('[role="dialog"] input')
    expect(renameInput).toBeTruthy()
    renameInput!.value = 'feature-a-renamed'
    renameInput!.dispatchEvent(new Event('input', { bubbles: true }))
    await flushPromises()
    await submitOpenPrompt()
    expectSingleAction({
      cwd: repoA,
      action: 'rename-branch',
      target: 'feature-a',
      name: 'feature-a-renamed'
    })

    resetActionMocks()
    await wrapper!
      .get(`button[aria-label="${i18n.global.t('workspace.gitCreateTag')}"]`)
      .trigger('click')
    await flushPromises()
    const tagInput = document.body.querySelector<HTMLInputElement>('[role="dialog"] input')
    expect(tagInput).toBeTruthy()
    tagInput!.value = 'v2.0.0-a'
    tagInput!.dispatchEvent(new Event('input', { bubbles: true }))
    await flushPromises()
    await submitOpenPrompt()
    expectSingleAction({ cwd: repoA, action: 'create-tag', name: 'v2.0.0-a' })

    // Worktree delete
    await wrapper!.get('[data-testid="git-section-worktrees"]').trigger('click')
    api.worktrees.remove.mockClear()
    api.git.overview.mockClear()
    confirm.mockResolvedValueOnce(true)
    const wtDeleteBtn = wrapper!
      .findAll('button')
      .find((node) => node.text().trim() === String(i18n.global.t('common.delete')))
    await wtDeleteBtn!.trigger('click')
    await flushPromises()
    expect(api.worktrees.remove).toHaveBeenCalledTimes(1)
    expect(api.worktrees.remove).toHaveBeenCalledWith(repoA, wtA, false)
    expect(api.git.overview).toHaveBeenCalledWith(repoA)
  })
})
