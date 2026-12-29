// @vitest-environment jsdom
import { createPinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { i18n } from '@renderer/i18n'
import { useSessionStore } from '@renderer/stores/sessions'
import { useWorkspaceStore } from '@renderer/stores/workspace'
import { classifyGitStatus } from '@shared/workspace/git-status'
import GitView from './GitView.vue'

const git = vi.hoisted(() => ({
  action: vi.fn(),
  commit: vi.fn(),
  generateCommitMessage: vi.fn(),
  history: vi.fn(),
  commitDetails: vi.fn()
}))

vi.mock('@renderer/composables/useApi', () => ({
  callApi: (call: () => unknown) => call(),
  getApi: () => ({ git, on: () => vi.fn() }),
  getErrorMessage: String
}))

const a = '/projects/a'
const b = '/projects/b'
let view: VueWrapper
let workspace: ReturnType<typeof useWorkspaceStore>

function status(repositoryRoot: string) {
  const entry = { path: repositoryRoot + '/readme.md', indexStatus: 'M', worktreeStatus: 'M' }
  const file = {
    filePath: entry.path,
    ...classifyGitStatus(entry),
    indexStatus: entry.indexStatus,
    worktreeStatus: entry.worktreeStatus
  }
  return { isGitRepository: true, repositoryRoot, files: [file], additions: 0, deletions: 0 }
}

beforeEach(async () => {
  const pinia = createPinia()
  workspace = useWorkspaceStore(pinia)
  workspace.importedProjectRoots = [a, b]
  workspace.pickedCwd = a
  workspace.gitStatus = status(a)
  vi.spyOn(useSessionStore(pinia), 'refresh').mockImplementation(async () => {})
  vi.spyOn(workspace, 'restore').mockImplementation(async () => {})
  vi.spyOn(workspace, 'loadGit').mockImplementation(async () => {})
  vi.spyOn(workspace, 'refreshContent').mockImplementation(async () => {})
  view = mount(GitView, {
    global: {
      plugins: [pinia, i18n],
      stubs: { GitSidebar: true, GitWorkspaceView: true }
    }
  })
  await flushPromises()
})

afterEach(() => {
  view.unmount()
  vi.restoreAllMocks()
  vi.resetAllMocks()
})

const box = () => view.get<HTMLTextAreaElement>('textarea')
const amend = () => view.get<HTMLInputElement>('input[type="checkbox"]')
const submit = () => view.get('[data-testid="git-create-commit"]')

describe('GitView commit drafts', () => {
  it('drops amend and the file menu on switch and commits only the active worktree input', async () => {
    await box().setValue('draft A')
    await amend().setValue(true)
    await view.get('section button[title]').trigger('contextmenu')
    await flushPromises()
    const oldStash = document.body.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')[1]
    expect(oldStash).toBeTruthy()

    workspace.gitStatus = status(b)
    await flushPromises()
    expect(box().element.value).toBe('')
    expect(amend().element.checked).toBe(false)
    expect(document.body.querySelector('[role="menu"]')).toBeNull()
    oldStash.click()
    expect(git.action).not.toHaveBeenCalled()
    expect(git.commit).not.toHaveBeenCalled()

    git.commit.mockResolvedValueOnce({ hash: '1234567' })
    await box().setValue('draft B')
    await submit().trigger('click')
    await flushPromises()
    expect(git.commit.mock.calls).toEqual([[b, 'draft B']])
    workspace.gitStatus = status(a)
    await flushPromises()
    expect(box().element.value).toBe('draft A')
    expect(amend().element.checked).toBe(false)
  })

  it('drops untouched amend text but restores edited text after a non-Git folder or failed scan', async () => {
    git.history.mockResolvedValue([{ subject: 'HEAD message' }])
    git.commitDetails.mockResolvedValue({ hash: 'a'.repeat(40), message: 'HEAD message' })
    await amend().setValue(true)
    await flushPromises()
    expect(box().element.value).toBe('HEAD message')
    workspace.gitStatus = status(b)
    await flushPromises()
    workspace.gitStatus = status(a)
    await flushPromises()
    expect(box().element.value).toBe('')

    await amend().setValue(true)
    await flushPromises()
    await box().setValue('edited HEAD')
    workspace.gitStatus = { ...status('/plain'), isGitRepository: false, repositoryRoot: null }
    await flushPromises()
    expect(view.find('textarea').exists()).toBe(false)
    workspace.gitStatus = status(a)
    await flushPromises()
    expect(box().element.value).toBe('edited HEAD')
    expect(amend().element.checked).toBe(false)
    workspace.gitStatus = null
    await flushPromises()
    expect(view.find('[data-testid="git-create-commit"]').exists()).toBe(false)
    workspace.gitStatus = status(a)
    await flushPromises()
    expect(box().element.value).toBe('edited HEAD')
  })

  it('preserves amend on same-root refresh and restores generated drafts in ordinary mode', async () => {
    await box().setValue('typed')
    await amend().setValue(true)
    workspace.gitStatus = { ...status(a), files: [] }
    await flushPromises()
    expect(box().element.value).toBe('typed')
    expect(amend().element.checked).toBe(true)
    workspace.gitStatus = status(a)
    await flushPromises()
    git.generateCommitMessage.mockResolvedValueOnce({ message: 'generated' })
    await view.get('[data-testid="git-generate-message"]').trigger('click')
    await flushPromises()
    expect(box().element.value).toBe('generated')
    workspace.gitStatus = status(b)
    await flushPromises()
    await box().setValue('in B')
    workspace.gitStatus = status(a)
    await flushPromises()
    expect(box().element.value).toBe('generated')
    expect(amend().element.checked).toBe(false)
    workspace.gitStatus = status(b)
    await flushPromises()
    expect(box().element.value).toBe('in B')
  })
})
