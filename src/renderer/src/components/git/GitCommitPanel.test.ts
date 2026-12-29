// @vitest-environment jsdom
import { createPinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { askConfirm } from '@renderer/composables/useConfirmDialog'
import { i18n } from '@renderer/i18n'
import { useWorkspaceStore } from '@renderer/stores/workspace'
import { classifyGitStatus } from '@shared/workspace/git-status'
import type { GitFileStatus } from '@shared/types/workspace'
import GitCommitPanel from './GitCommitPanel.vue'

const git = vi.hoisted(() => ({
  action: vi.fn(),
  commitDetails: vi.fn(),
  generateCommitMessage: vi.fn(),
  stage: vi.fn(),
  statusMany: vi.fn()
}))

vi.mock('@renderer/composables/useApi', () => ({
  callApi: (call: () => unknown) => call(),
  getApi: () => ({ git, files: { list: async () => [] } }),
  getErrorPayload: (error: unknown) => error,
  getErrorMessage: String
}))
vi.mock('@renderer/composables/useConfirmDialog', () => ({ askConfirm: vi.fn() }))

const originalLocale = i18n.global.locale.value
const cwd = '/projects/repo'
const target = cwd + '/src/a b.ts'
const confirm = vi.mocked(askConfirm)
let panel: VueWrapper | undefined
let workspace: ReturnType<typeof useWorkspaceStore>

function file(pair: string, filePath = target): GitFileStatus {
  const [indexStatus, worktreeStatus] = pair
  const entry = { path: filePath, indexStatus, worktreeStatus }
  return { filePath, ...classifyGitStatus(entry), indexStatus, worktreeStatus }
}

function status(files: GitFileStatus[], repositoryRoot = cwd) {
  return { isGitRepository: true, repositoryRoot, files, additions: 0, deletions: 0 }
}

beforeEach(() => {
  i18n.global.locale.value = 'en-US'
  const pinia = createPinia()
  workspace = useWorkspaceStore(pinia)
  workspace.pickedCwd = cwd
  workspace.importedProjectRoots = [cwd]
  workspace.gitStatus = status([file(' M')])
  git.statusMany.mockResolvedValue([workspace.gitStatus])
  confirm.mockResolvedValue(false)
  panel = mount(GitCommitPanel, { global: { plugins: [pinia, i18n] } })
})

afterEach(() => {
  panel?.unmount()
  panel = undefined
  i18n.global.locale.value = originalLocale
  confirm.mockReset()
  git.stage.mockReset()
  git.action.mockReset()
  git.commitDetails.mockReset()
  git.generateCommitMessage.mockReset()
  git.statusMany.mockReset()
})

describe('GitCommitPanel amend', () => {
  const hash = 'a'.repeat(40)
  const message = 'First\nsecond\n\nLong body\n\nFooter: yes'
  function pendingDetails() {
    let resolve!: (details: { hash: string; message: string }) => void
    git.commitDetails.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done
      })
    )
    return resolve
  }

  const toggle = () => panel!.get<HTMLInputElement>('input[type="checkbox"]')
  const box = () => panel!.get('textarea')
  const submit = () => panel!.get('[data-testid="git-create-commit"]')

  beforeEach(async () => {
    workspace.gitStatus = status([file('M ')])
    git.commitDetails.mockResolvedValue({ hash, message })
    await flushPromises()
  })

  it('protects edits even if cleared during loading and blocks failed or pending reads', async () => {
    const resolve = pendingDetails()
    await box().setValue('draft')
    await toggle().setValue(true)
    expect(submit().attributes('disabled')).toBeDefined()
    await box().setValue('')
    resolve({ hash, message })
    await flushPromises()
    expect(box().element.value).toBe('')
    await box().setValue('edited')
    await toggle().setValue(false)
    expect(box().element.value).toBe('edited')
    git.commitDetails.mockRejectedValueOnce(new Error('no HEAD'))
    await toggle().setValue(true)
    await flushPromises()
    expect(submit().attributes('disabled')).toBeDefined()
    expect(box().element.value).toBe('edited')
    await toggle().setValue(false)
    await toggle().setValue(true)
    await flushPromises()
    expect(submit().attributes('disabled')).toBeUndefined()
    expect(box().element.value).toBe('edited')
  })

  it('warns on oversized messages and retains a rejected amend for review', async () => {
    await toggle().setValue(true)
    await flushPromises()
    await box().setValue('x'.repeat(20_001))
    expect(submit().attributes('disabled')).toBeDefined()
    expect(panel!.text()).toContain('20,000')
    await box().setValue('my draft')
    git.action.mockRejectedValueOnce(new Error('HEAD changed'))
    await submit().trigger('click')
    await flushPromises()
    expect(box().element.value).toBe('my draft')
    expect(toggle().element.checked).toBe(true)
    expect(submit().attributes('disabled')).toBeDefined()
  })

  it('ignores a cancelled read after reselecting and keeps generated text on cancellation', async () => {
    const resolve = pendingDetails()
    await toggle().setValue(true)
    await toggle().setValue(false)
    await toggle().setValue(true)
    await flushPromises()
    expect(box().element.value).toBe(message)
    git.generateCommitMessage.mockResolvedValue({ message: 'generated' })
    await panel!.get('[data-testid="git-generate-message"]').trigger('click')
    await flushPromises()
    resolve({ hash: 'b'.repeat(40), message: 'late' })
    await flushPromises()
    await toggle().setValue(false)
    expect(box().element.value).toBe('generated')
  })

  it('drops generation results after a mode change and ignores late reads after unmount', async () => {
    let finish!: (result: { message: string }) => void
    git.generateCommitMessage.mockReturnValueOnce(
      new Promise((done) => {
        finish = done
      })
    )
    await box().setValue('draft')
    await panel!.get('[data-testid="git-generate-message"]').trigger('click')
    const resolve = pendingDetails()
    await toggle().setValue(true)
    finish({ message: 'stale' })
    await flushPromises()
    expect(box().element.value).toBe('draft')
    const textarea = box().element
    panel!.unmount()
    panel = undefined
    resolve({ hash, message })
    await flushPromises()
    expect(textarea.value).toBe('draft')
  })

  it('prefills HEAD, cancels untouched text and sends only one bound amend on click', async () => {
    await toggle().setValue(true)
    await flushPromises()
    expect(git.commitDetails).toHaveBeenCalledWith(cwd, 'HEAD')
    expect(box().element.value).toBe(message)
    await toggle().setValue(false)
    expect(box().element.value).toBe('')
    await toggle().setValue(true)
    await flushPromises()
    expect(git.action).not.toHaveBeenCalled()
    git.action.mockResolvedValue({ hash: 'b'.repeat(40) })
    vi.spyOn(workspace, 'refreshContent').mockResolvedValue()
    await Promise.all([submit().trigger('click'), submit().trigger('click')])
    await flushPromises()
    expect(git.action).toHaveBeenCalledTimes(1)
    expect(git.action).toHaveBeenCalledWith({
      cwd,
      action: 'amend-commit',
      expectedHead: hash,
      message
    })
    expect(toggle().element.checked).toBe(false)
    expect(box().element.value).toBe('')
  })

  it('prefills HEAD while an earlier ordinary commit generation is still pending', async () => {
    let finish!: (result: { message: string }) => void
    git.generateCommitMessage.mockReturnValueOnce(
      new Promise((done) => {
        finish = done
      })
    )
    await panel!.get('[data-testid="git-generate-message"]').trigger('click')
    await toggle().setValue(true)
    await flushPromises()
    expect(box().element.value).toBe(message)

    finish({ message: 'stale' })
    await flushPromises()
    expect(box().element.value).toBe(message)
  })
})

function row(path = target) {
  const list = panel!
  return list.get(`button[title="${workspace.gitDisplayFilePath(path)}"]`).element.parentElement!
}

function discardButton() {
  return row().querySelector<HTMLButtonElement>('button[aria-label="Discard"]')!
}

async function openMenu(path = target, label = 'Discard') {
  row(path)
    .querySelector('button')!
    .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
  await flushPromises()
  const menu = document.body.querySelector('[role="menu"]')
  expect(menu?.getAttribute('aria-label')).toBe(workspace.gitDisplayFilePath(path))
  return Array.from(menu!.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')).find(
    (item) => item.textContent?.trim() === label
  )
}

describe('GitCommitPanel single-file stash', () => {
  it.each(['M ', ' M', 'MM', ' D', '??'])(
    'stashes only the selected %s file and refreshes',
    async (pair) => {
      workspace.gitStatus = status([file(pair), file('??', cwd + '/other')])
      await flushPromises()
      const stash = await openMenu(target, 'Stash file')
      stash!.click()
      await flushPromises()
      expect(git.action.mock.calls).toEqual([[{ cwd, action: 'stash-file', filePath: target }]])
      expect(git.statusMany.mock.calls).toEqual([[[cwd]]])
    }
  )

  it('ignores a stash menu after the selection is replaced', async () => {
    const stash = await openMenu(target, 'Stash file')
    workspace.gitStatus = status([file('??')])
    await flushPromises()
    stash!.click()
    await flushPromises()
    expect(git.action).not.toHaveBeenCalled()
  })
})

describe('GitCommitPanel single-file discard', () => {
  it('keeps staging for every row and offers discard only for tracked files', async () => {
    const files = ['??', ' M', 'AM', 'MM', ' D', 'UU'].map((pair, i) => file(pair, cwd + '/' + i))
    files.push({ ...file(' M', cwd + '/new'), status: 'untracked' })
    workspace.gitStatus = status(files)
    await flushPromises()
    for (const item of files) {
      const current = row(item.filePath)
      expect(current.querySelector('button[aria-label="Stage file"]:enabled')).toBeTruthy()
      const tracked = item.status !== 'untracked'
      expect(Boolean(current.querySelector('button[aria-label="Discard"]'))).toBe(tracked)
      expect(Boolean(await openMenu(item.filePath))).toBe(tracked)
    }
  })

  it('respects cancellation and writes only the original path once', async () => {
    discardButton().click()
    await flushPromises()
    expect(confirm.mock.calls[0][0].description).toContain('repo/src/a b.ts')
    expect(git.action).not.toHaveBeenCalled()
    expect(git.statusMany).not.toHaveBeenCalled()

    confirm.mockResolvedValueOnce(true)
    const discard = await openMenu()
    discard!.click()
    await flushPromises()
    expect(git.action.mock.calls).toEqual([[{ cwd, action: 'discard-file', target }]])
    expect(git.statusMany.mock.calls).toEqual([[[cwd]]])
    expect(workspace.gitStatus?.repositoryRoot).toBe(cwd)
  })

  it('rejects a stale menu before asking for confirmation', async () => {
    const discard = await openMenu()
    git.statusMany.mockResolvedValueOnce([status([file('??')])])
    await workspace.loadGit()
    expect(workspace.gitStatus?.files[0].status).toBe('untracked')
    discard!.click()
    await flushPromises()
    expect(confirm).not.toHaveBeenCalled()
    expect(git.action).not.toHaveBeenCalled()
  })

  it.each(['untracked', 'removed', 'repository', 'unmount', 'mutating'])(
    'abandons a pending confirmation after %s',
    async (change) => {
      let resolve!: (answer: boolean) => void
      const pending = new Promise<boolean>((done) => {
        resolve = done
      })
      let finishStage: (() => void) | undefined
      if (change === 'mutating') {
        git.stage.mockReturnValueOnce(
          new Promise<void>((done) => {
            finishStage = done
          })
        )
      }
      confirm.mockReturnValueOnce(pending)
      discardButton().click()
      expect(confirm).toHaveBeenCalledTimes(1)
      if (change === 'untracked') workspace.gitStatus = status([file('??')])
      if (change === 'removed') workspace.gitStatus = status([])
      if (change === 'repository') workspace.gitStatus = status([file(' M')], '/other')
      if (change === 'unmount') {
        panel!.unmount()
        panel = undefined
      }
      if (change === 'mutating') {
        row().querySelector<HTMLButtonElement>('button[aria-label="Stage file"]')!.click()
      }
      resolve(true)
      await flushPromises()
      expect(git.action).not.toHaveBeenCalled()
      if (finishStage) {
        finishStage()
        await flushPromises()
      }
    }
  )

  it('blocks menu discard while staging is in flight', async () => {
    let finish!: () => void
    const pending = new Promise<void>((done) => {
      finish = done
    })
    git.stage.mockReturnValueOnce(pending)
    row().querySelector<HTMLButtonElement>('button[aria-label="Stage file"]')!.click()
    const discard = await openMenu()
    expect(discardButton().disabled).toBe(true)
    discard!.click()
    await flushPromises()
    expect(confirm).not.toHaveBeenCalled()
    expect(git.action).not.toHaveBeenCalled()
    expect(git.stage).toHaveBeenCalledTimes(1)
    finish()
    await flushPromises()
    expect(git.statusMany).toHaveBeenCalledTimes(1)
  })
})
