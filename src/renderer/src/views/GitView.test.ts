// @vitest-environment jsdom
import { createPinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'vue-sonner'
import { i18n } from '@renderer/i18n'
import { useSessionStore } from '@renderer/stores/sessions'
import { useWorkspaceStore } from '@renderer/stores/workspace'
import { classifyGitStatus } from '@shared/workspace/git-status'
import GitView from './GitView.vue'

const git = vi.hoisted(() => ({
  stage: vi.fn(),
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

vi.mock('vue-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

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
    const oldStash = Array.from(
      document.body.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
    ).find((item) => item.textContent?.trim() === i18n.global.t('workspace.gitStashFile'))!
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

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

async function switchTo(root: string) {
  workspace.gitStatus = status(root)
  await flushPromises()
}

describe('GitView pending actions', () => {
  it('keeps staging tied to its worktree even after returning to the first panel', async () => {
    const first = deferred<void>()
    const second = deferred<void>()
    git.stage.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const stage = () => view.get('[data-testid="git-stage-all"]')
    await stage().trigger('click')
    await switchTo(b)
    await stage().trigger('click')
    expect(git.stage.mock.calls).toEqual([
      [a, [a + '/readme.md']],
      [b, [b + '/readme.md']]
    ])
    await switchTo(a)
    expect(stage().attributes('disabled')).toBeDefined()
    first.resolve()
    await flushPromises()
    expect(stage().attributes('disabled')).toBeUndefined()
    expect(workspace.refreshContent).not.toHaveBeenCalled()
    await switchTo(b)
    expect(stage().attributes('disabled')).toBeDefined()
    await switchTo(a)
    second.reject(new Error('B failed'))
    await flushPromises()
    expect(toast.error).not.toHaveBeenCalled()
    await switchTo(b)
    expect(stage().attributes('disabled')).toBeUndefined()
  })

  it('discards a late generation after returning to the same worktree', async () => {
    const pending = deferred<{ message: string }>()
    git.generateCommitMessage.mockReturnValueOnce(pending.promise)
    await box().setValue('draft')
    await view.get('[data-testid="git-generate-message"]').trigger('click')
    await switchTo(b)
    await switchTo(a)
    await box().setValue('later edit')
    pending.resolve({ message: 'stale' })
    await flushPromises()
    expect(box().element.value).toBe('later edit')
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('retains a failed draft without unlocking or notifying another committing worktree', async () => {
    const first = deferred<{ hash: string }>()
    const second = deferred<{ hash: string }>()
    git.commit.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    await box().setValue('draft A')
    await submit().trigger('click')
    await switchTo(b)
    await box().setValue('draft B')
    await submit().trigger('click')
    first.reject(new Error('A failed'))
    await flushPromises()
    expect(submit().attributes('disabled')).toBeDefined()
    expect(toast.error).not.toHaveBeenCalled()
    second.reject(new Error('B failed'))
    await flushPromises()
    expect(git.commit.mock.calls).toEqual([
      [a, 'draft A'],
      [b, 'draft B']
    ])
    expect(toast.error).toHaveBeenCalledExactlyOnceWith('Error: B failed')
    expect(box().element.value).toBe('draft B')
    await switchTo(a)
    expect(box().element.value).toBe('draft A')
    expect(submit().attributes('disabled')).toBeUndefined()
  })

  it.each(['success', 'failure'])(
    'ignores an old generator %s while B generates',
    async (outcome) => {
      const first = deferred<{ message: string }>()
      const second = deferred<{ message: string }>()
      git.generateCommitMessage
        .mockReturnValueOnce(first.promise)
        .mockReturnValueOnce(second.promise)
      const generate = () => view.get('[data-testid="git-generate-message"]')
      await box().setValue('draft A')
      await generate().trigger('click')
      await switchTo(b)
      expect(box().element.disabled).toBe(false)
      await box().setValue('draft B')
      await generate().trigger('click')
      expect(git.generateCommitMessage.mock.calls).toEqual([
        [a, 'draft A', null],
        [b, 'draft B', null]
      ])
      expect(box().element.disabled).toBe(true)
      if (outcome === 'success') first.resolve({ message: 'stale' })
      else first.reject(new Error('AccountQuotaExceeded'))
      await flushPromises()
      expect(box().element.value).toBe('draft B')
      expect(box().element.disabled).toBe(true)
      await switchTo(a)
      await box().setValue('edited')
      second.reject(new Error('AccountQuotaExceeded'))
      await flushPromises()
      expect(box().element.value).toBe('edited')
      expect(toast.error).not.toHaveBeenCalled()
      expect(toast.success).not.toHaveBeenCalled()
    }
  )

  it('preserves a new edit even if it returns to the same submitted text', async () => {
    const pending = deferred<{ hash: string }>()
    git.commit.mockReturnValueOnce(pending.promise)
    await box().setValue('draft A')
    await submit().trigger('click')
    await switchTo(b)
    await switchTo(a)
    expect(box().element.disabled).toBe(false)
    await box().setValue('new A')
    await box().setValue('draft A')
    pending.resolve({ hash: 'abcdef0' })
    await flushPromises()
    expect(box().element.value).toBe('draft A')
    expect(submit().attributes('disabled')).toBeUndefined()
    expect(toast.success).not.toHaveBeenCalled()
    expect(workspace.refreshContent).not.toHaveBeenCalled()
  })

  it('prevents duplicate commits across mounts and clears only the submitted worktree draft', async () => {
    const pending = deferred<{ hash: string }>()
    git.commit.mockReturnValueOnce(pending.promise)
    await box().setValue('draft A')
    await submit().trigger('click')
    await switchTo(b)
    expect(box().element.disabled).toBe(false)
    await box().setValue('draft B')
    expect(submit().attributes('disabled')).toBeUndefined()
    await switchTo(a)
    expect(submit().attributes('disabled')).toBeDefined()
    await submit().trigger('click')
    expect(git.commit.mock.calls).toEqual([[a, 'draft A']])
    await switchTo(b)
    pending.resolve({ hash: '1234567' })
    await flushPromises()
    expect(box().element.value).toBe('draft B')
    expect(toast.success).not.toHaveBeenCalled()
    expect(workspace.refreshContent).not.toHaveBeenCalled()
    await switchTo(a)
    expect(box().element.value).toBe('')
  })
})
