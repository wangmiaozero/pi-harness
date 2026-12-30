// @vitest-environment jsdom
import { createPinia } from 'pinia'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'vue-sonner'
import { i18n } from '@renderer/i18n'
import { useSessionStore } from '@renderer/stores/sessions'
import { useWorkspaceStore } from '@renderer/stores/workspace'
import GitView from '@renderer/views/GitView.vue'

const git = vi.hoisted(() => ({ history: vi.fn(), overview: vi.fn(), statusMany: vi.fn() }))
vi.mock('@renderer/composables/useApi', () => ({
  callApi: (call: () => unknown) => call(),
  getApi: () => ({ git, worktrees: { list: async () => [] }, on: () => vi.fn() }),
  getErrorMessage: (error: Error) => error.message
}))
vi.mock('vue-sonner', () => ({ toast: { error: vi.fn() } }))

function commit(hash: string, refs: string[] = [], parents: string[] = []) {
  return { hash, refs, parents, subject: hash, author: 'Ada', email: '', authoredAt: '' }
}

function branch(name: string, tipHash: string, type: 'local' | 'remote' = 'local') {
  const fullName = `refs/${type === 'remote' ? 'remotes' : 'heads'}/${name}`
  return { name, fullName, type, tipHash, current: name === 'main', ahead: 0, behind: 0 }
}

const main = commit('main-only', ['HEAD -> main'], ['base'])
const old = commit('old', ['topic'], ['base'])
const base = commit('base')
const next = commit('new', ['topic'], ['old'])

function snapshot(commits: ReturnType<typeof commit>[], ...branches: ReturnType<typeof branch>[]) {
  git.history.mockResolvedValue(commits)
  git.overview.mockResolvedValue({
    branches: [branch('main', main.hash), ...branches],
    remotes: [],
    tags: [],
    stashes: [],
    submodules: [],
    activity: [],
    pullRequests: { items: [] }
  })
}

let view: VueWrapper
let workspace: ReturnType<typeof useWorkspaceStore>
const badge = () => view.find('[data-testid="git-active-ref-filter"]')
const rows = () =>
  view.findAll('[data-commit-hash]').map((row) => row.attributes('data-commit-hash'))

async function refresh() {
  await view
    .get(`[data-testid="git-workspace-view"] [aria-label="${i18n.global.t('common.refresh')}"]`)
    .trigger('click')
  await flushPromises()
}

function delayHistory() {
  let resolve!: (value: ReturnType<typeof commit>[]) => void
  let reject!: (error: Error) => void
  git.history.mockReturnValueOnce(
    new Promise((done, fail) => {
      resolve = done
      reject = fail
    })
  )
  return { resolve, reject }
}

beforeEach(async () => {
  const pinia = createPinia()
  workspace = useWorkspaceStore(pinia)
  workspace.importedProjectRoots = ['/projects/a', '/projects/b']
  workspace.pickedCwd = '/projects/a'
  vi.spyOn(useSessionStore(pinia), 'refresh').mockResolvedValue()
  vi.spyOn(workspace, 'restore').mockResolvedValue()
  git.statusMany.mockResolvedValue(
    workspace.importedProjectRoots.map((repositoryRoot) => ({
      isGitRepository: true,
      repositoryRoot,
      files: [],
      branch: 'main'
    }))
  )
  snapshot([main, old, base], branch('topic', 'old'))
  view = mount(GitView, {
    global: { plugins: [pinia, i18n], stubs: { GitCommitPanel: true, GitActivityGraph: true } }
  })
  await flushPromises()
})

afterEach(() => {
  view.unmount()
  vi.restoreAllMocks()
  vi.resetAllMocks()
})

describe('Git history filters', () => {
  it('follows a sidebar branch on refresh even when its previous tip is still visible', async () => {
    await view.get('[data-git-branch="topic"]').trigger('click')
    expect(rows()).toEqual(['old', 'base'])
    snapshot([next, main, commit('old', [], ['base']), base], branch('topic', 'new'))
    await refresh()
    expect(rows()).toEqual(['new', 'old', 'base'])
    expect(badge().text()).toContain('topic')
  })

  it('keeps a HEAD branch distinct from a tag at the same commit even after checkout', async () => {
    const topic = { ...branch('topic', 'old'), name: 'heads/topic', current: true }
    snapshot([commit('old', ['HEAD -> topic', 'tag: topic'], ['base']), base], topic)
    await refresh()
    const refs = () => view.findAll('[data-git-ref="topic"]')
    await refs()[0].trigger('click')
    await refs()[1].trigger('click')
    expect(badge().exists()).toBe(true)
    expect(refs().map((ref) => ref.attributes('aria-pressed'))).toEqual(['false', 'true'])
    await refs()[0].trigger('click')
    expect(refs().map((ref) => ref.attributes('aria-pressed'))).toEqual(['true', 'false'])
    snapshot([next, main, commit('old', ['tag: topic'], ['base']), base], {
      ...topic,
      tipHash: 'new',
      current: false
    })
    await workspace.loadGit()
    await flushPromises()
    expect(rows()).toEqual(['new', 'old', 'base'])
    expect(refs().map((ref) => ref.attributes('aria-pressed'))).toEqual(['true', 'false'])
  })

  it('rejects ambiguous graph labels but follows the exact remote selected in the sidebar', async () => {
    const local = { ...branch('origin/demo', 'old'), name: 'heads/origin/demo' }
    const remote = { ...branch('origin/demo', 'old', 'remote'), name: 'remotes/origin/demo' }
    snapshot([main, commit('old', ['origin/demo', 'origin/demo']), base], local, remote)
    await workspace.loadGit()
    await flushPromises()
    await view.get('[data-git-ref="origin/demo"]').trigger('click')
    expect(badge().exists()).toBe(false)
    await view.get('[data-git-branch="remotes/origin/demo"]').trigger('click')
    expect(rows()).toEqual(['old'])
    expect(view.findAll('[aria-pressed="true"][data-git-ref]')).toHaveLength(0)
    snapshot(
      [commit('new', ['origin/demo'], ['base']), main, commit('old', ['origin/demo']), base],
      local,
      { ...remote, tipHash: 'new' }
    )
    await workspace.loadGit()
    await flushPromises()
    expect(rows()).toEqual(['new', 'base'])
    expect(badge().exists()).toBe(true)
  })

  it('follows a remote graph label after a move to a different history', async () => {
    snapshot(
      [main, commit('old', ['origin/demo'], ['base']), base],
      branch('origin/demo', 'old', 'remote')
    )
    await refresh()
    await view.get('[data-git-ref="origin/demo"]').trigger('click')
    snapshot(
      [commit('new', ['origin/demo'], ['other']), main, old, commit('other'), base],
      branch('origin/demo', 'new', 'remote')
    )
    await refresh()
    expect(rows()).toEqual(['new', 'other'])
    expect(badge().text()).toContain('origin/demo')
    expect(view.text()).toContain(i18n.global.t('workspace.gitGraph') + '2 / 5')
  })

  it('follows a real branch even when its name looks like a non-branch ref', async () => {
    const name = 'refs/stash'
    snapshot([main, commit('old', [name]), base], branch(name, 'old'))
    await refresh()
    await view.get(`[data-git-ref="${name}"]`).trigger('click')
    snapshot([main, commit('new', [name]), commit('old'), base], branch(name, 'new'))
    await refresh()
    expect(rows()).toEqual(['new'])
  })

  it.each(['tag: topic', 'HEAD', 'origin/HEAD', 'refs/stash', 'refs/pull/7/head'])(
    'keeps %s pinned to its commit',
    async (decoration) => {
      snapshot([main, commit('old', [decoration], ['base']), base])
      await refresh()
      await view.get('[data-commit-hash="old"] [data-git-ref]').trigger('click')
      snapshot([main, next, commit('old', [], ['base']), base], branch('topic', 'new'))
      await refresh()
      expect(badge().exists()).toBe(true)
      expect(rows()).toEqual(['old', 'base'])
    }
  )

  it('clears on switch before the next history arrives and ignores late A and B replies', async () => {
    await view.get('[data-git-ref="topic"]').trigger('click')
    const first = delayHistory()
    await refresh()
    const second = delayHistory()
    await view.get('[data-testid="git-project-list"] [title="b"]').trigger('click')
    expect(badge().exists()).toBe(false)
    await view.get('[data-testid="git-project-list"] [title="a"]').trigger('click')
    await flushPromises()
    await view.get('[data-git-branch="main"]').trigger('click')
    second.reject(new Error('late B'))
    first.resolve([commit('late A')])
    await flushPromises()
    expect(rows()).toEqual(['main-only', 'base'])
    expect(badge().text()).toContain('main')
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('honors clearing and changing branches during overlapping refreshes', async () => {
    await view.get('[data-git-ref="topic"]').trigger('click')
    const first = delayHistory()
    await refresh()
    await badge().trigger('click')
    await workspace.loadGit()
    await flushPromises()
    first.reject(new Error('stale refresh'))
    await flushPromises()
    expect(toast.error).not.toHaveBeenCalled()
    expect(badge().exists()).toBe(false)
    expect(rows()).toEqual(['main-only', 'old', 'base'])

    await view.get('[data-git-ref="main"]').trigger('click')
    const second = delayHistory()
    snapshot([], branch('topic', 'new'))
    await refresh()
    await view.get('[data-git-branch="topic"]').trigger('click')
    second.resolve([next, main, commit('old', [], ['base']), base])
    await flushPromises()
    expect(badge().text()).toContain('topic')
    expect(rows()).toEqual(['new', 'old', 'base'])
  })

  it('reports current errors, removes stale rows and recovers the branch on retry', async () => {
    await view.get('[data-git-ref="topic"]').trigger('click')
    git.history.mockRejectedValueOnce(new Error('current refresh'))
    await refresh()
    expect(toast.error).toHaveBeenCalledExactlyOnceWith('current refresh')
    expect(rows()).toEqual([])
    snapshot([next, main, commit('old', [], ['base']), base], branch('topic', 'new'))
    await refresh()
    expect(rows()).toEqual(['new', 'old', 'base'])
    expect(badge().text()).toContain('topic')
  })

  it('ignores failure after leaving Git', async () => {
    const pending = delayHistory()
    await refresh()
    view.unmount()
    pending.reject(new Error('after leave'))
    await flushPromises()
    expect(toast.error).not.toHaveBeenCalled()
  })

  it.each([
    ['deleted', [next, main, old, base], []],
    ['outside the window', [main, commit('old'), base], [branch('topic', 'outside')]],
    ['older overview', [next, main, commit('old'), base], [branch('topic', 'old')]],
    ['older history', [commit('new'), main, old, base], [branch('topic', 'new')]],
    ['contradictory decorations', [next, main, old, base], [branch('topic', 'old')]],
    ['conflicting tips', [next, main, old, base], [branch('topic', 'new'), branch('topic', 'old')]]
  ] as const)(
    'drops the filter for %s and retains search and count',
    async (_, commits, branches) => {
      await view.get('[data-git-branch="topic"]').trigger('click')
      const search = view.get<HTMLInputElement>('[data-testid="git-search"]')
      await search.setValue('main-only')
      expect(rows()).toEqual([])
      snapshot([...commits], ...branches)
      await refresh()
      expect(badge().exists()).toBe(false)
      expect(search.element.value).toBe('main-only')
      expect(rows()).toEqual(['main-only'])
      expect(view.text()).toContain(i18n.global.t('workspace.gitGraph') + '1')
      await view.get('[data-git-branch="topic"]').trigger('click')
      expect(badge().exists()).toBe(false)
    }
  )
})
