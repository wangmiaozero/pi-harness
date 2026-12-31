// @vitest-environment jsdom
import {
  enableAutoUnmount,
  flushPromises,
  mount,
  type DOMWrapper,
  type VueWrapper
} from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'vue-sonner'
import { askConfirm } from '@renderer/composables/useConfirmDialog'
import { i18n } from '@renderer/i18n'
import { useSessionStore } from '@renderer/stores/sessions'
import { useWorkspaceStore } from '@renderer/stores/workspace'
import type { PiSwitchAPI } from '@shared/ipc/api-types'
import type { FileSearchHit } from '@shared/types/workspace'
import FileExplorer from './FileExplorer.vue'

vi.mock('vue-sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('@renderer/composables/useConfirmDialog', () => ({ askConfirm: vi.fn() }))

enableAutoUnmount(afterEach)

const initialLocale = i18n.global.locale.value
const root = '/code/project'
const upload = vi.fn<PiSwitchAPI['files']['upload']>()
const list = vi.fn<PiSwitchAPI['files']['list']>()
const search = vi.fn<PiSwitchAPI['workspace']['search']>()

beforeEach(() => {
  setActivePinia(createPinia())
  i18n.global.locale.value = 'zh-CN'
  upload.mockImplementation(async (dir, name) => ({ path: `${dir}/${name}` }))
  list.mockResolvedValue([])
  window.piSwitch = { files: { upload, list }, workspace: { search } } as unknown as PiSwitchAPI
  const sessions = useSessionStore()
  const workspace = useWorkspaceStore()
  sessions.items = [
    {
      id: 'chat',
      path: '/sessions/chat.jsonl',
      cwd: root,
      created: '2026-08-30T00:00:00.000Z',
      modified: '2026-08-30T00:00:00.000Z',
      messageCount: 1,
      firstMessage: 'chat'
    }
  ]
  sessions.selectSession('chat')
  workspace.projectRoots = [root]
  workspace.activeSessionWorkspaceId = 'chat'
  workspace.ensureChatTab('chat', 'chat')
})

afterEach(() => {
  delete window.piSwitch
  i18n.global.locale.value = initialLocale
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

const failures = [
  {
    reason: 'the user message',
    error: { code: 'FILE_SYSTEM_ERROR', message: 'Access denied', userMessage: '请检查文件权限' },
    expected: '请检查文件权限'
  },
  {
    reason: 'the raw message when the user message is missing',
    error: { code: 'FILE_SYSTEM_ERROR', message: 'Access denied' },
    expected: 'Access denied'
  },
  {
    reason: 'the raw message when the user message is blank',
    error: { code: 'FILE_SYSTEM_ERROR', message: 'Access denied', userMessage: '   ' },
    expected: 'Access denied'
  },
  {
    reason: 'the localized missing path before the user message',
    error: {
      code: 'PATH_DENIED',
      message: 'Cannot resolve path',
      userMessage: '请检查文件权限',
      details: { reason: 'not-found', target: '/code/missing' }
    },
    expected: '文件夹或文件已不存在：/code/missing。它可能已被移动或删除。'
  }
]

it('refreshes only the changed expanded directory and falls back to all branches for root events', async () => {
  const workspace = useWorkspaceStore()
  const children = ['docs', 'lib', 'src', 'tests', 'examples', 'packages'].map((name) => ({
    name,
    path: root + '/' + name,
    isDirectory: true
  }))
  list.mockImplementation(async (directory) => (directory === root ? children : []))
  await workspace.loadFiles(root)
  const wrapper = mount(FileExplorer, { global: { plugins: [i18n] } })
  for (const { path } of children) await wrapper.get(`[data-file-path="${path}"]`).trigger('click')
  await flushPromises()
  list.mockClear()
  await workspace.refreshContent(root, { includeGit: false, paths: [root + '/src/new.ts'] })
  await flushPromises()
  expect(list).toHaveBeenCalledExactlyOnceWith(root + '/src')
  list.mockClear()
  await workspace.refreshContent(root, { includeGit: false, paths: [root] })
  await flushPromises()
  expect(list.mock.calls.map(([path]) => path)).toEqual([
    root,
    ...children.map((entry) => entry.path)
  ])
})

it('matches Windows changes by path segment regardless of drive case or slash style', () => {
  const workspace = useWorkspaceStore()
  const directory = 'C:\\Project\\Src'
  const changed = ['c:/project/src/main.ts']
  expect(workspace.directoryAffected(directory, changed)).toBe(true)
  expect(workspace.directoryAffected(directory + '-old', changed)).toBe(false)
  expect(workspace.directoryAffected(directory, ['c:/PROJECT'])).toBe(true)
  expect(workspace.directoryAffected(directory, ['C:/project/src/new-folder/file.ts'])).toBe(true)
})

describe('FileExplorer uploads', () => {
  async function selectFiles(
    readEvent: 'load' | 'error' = 'load',
    names: string[] = ['first.txt', 'next.txt']
  ) {
    vi.stubGlobal(
      'FileReader',
      class extends FileReader {
        readAsDataURL() {
          Object.defineProperty(this, 'result', { value: 'data:text/plain;base64,eA==' })
          this.dispatchEvent(new ProgressEvent(readEvent))
        }
      }
    )
    const wrapper = mount(FileExplorer, { global: { plugins: [i18n] } })
    const input = wrapper.get('[data-testid="file-upload-input"]')
    Object.defineProperty(input.element, 'files', {
      value: names.map((name) => new File(['x'], name))
    })
    await input.trigger('change')
    await flushPromises()
  }

  it.each(failures)(
    'stops the batch and shows the filename and $reason',
    async ({ error, expected }) => {
      upload.mockRejectedValueOnce(error)
      await selectFiles()

      expect(upload.mock.calls).toEqual([[root, 'first.txt', 'eA==', false]])
      expect(askConfirm).not.toHaveBeenCalled()
      expect(toast.error).toHaveBeenCalledExactlyOnceWith(`无法上传 first.txt：${expected}`)
    }
  )

  it('stops before uploading any files if reading the first file fails', async () => {
    await selectFiles('error')

    expect(upload).not.toHaveBeenCalled()
    expect(askConfirm).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledExactlyOnceWith('无法上传 first.txt：Unable to read file')
  })

  it('reports the failing mid-batch filename, stops later files, and refreshes earlier uploads', async () => {
    upload
      .mockResolvedValueOnce({ path: `${root}/first.txt` })
      .mockRejectedValueOnce(failures[0].error)
    await selectFiles('load', ['first.txt', 'second.txt', 'third.txt'])

    expect(upload.mock.calls).toEqual([
      [root, 'first.txt', 'eA==', false],
      [root, 'second.txt', 'eA==', false]
    ])
    expect(askConfirm).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      `无法上传 second.txt：${failures[0].expected}`
    )
    expect(list).toHaveBeenCalledExactlyOnceWith(root)
    expect(toast.success).toHaveBeenCalledExactlyOnceWith('已上传 1 个文件')
  })

  const conflict = {
    code: 'FILE_SYSTEM_ERROR',
    message: 'Upload failed: File already exists: first.txt',
    userMessage: '请检查目标文件'
  }

  it('skips only the conflicting file when replacement is cancelled', async () => {
    upload.mockRejectedValueOnce(conflict)
    vi.mocked(askConfirm).mockResolvedValueOnce(false)
    await selectFiles()

    expect(askConfirm).toHaveBeenCalledTimes(1)
    expect(upload.mock.calls).toEqual([
      [root, 'first.txt', 'eA==', false],
      [root, 'next.txt', 'eA==', false]
    ])
    expect(list).toHaveBeenCalledExactlyOnceWith(root)
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('retries only the conflicting file with overwrite after confirmation', async () => {
    upload.mockRejectedValueOnce(conflict)
    vi.mocked(askConfirm).mockResolvedValueOnce(true)
    await selectFiles()

    expect(askConfirm).toHaveBeenCalledTimes(1)
    expect(upload.mock.calls).toEqual([
      [root, 'first.txt', 'eA==', false],
      [root, 'first.txt', 'eA==', true],
      [root, 'next.txt', 'eA==', false]
    ])
    expect(list).toHaveBeenCalledExactlyOnceWith(root)
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('stops and reports a failed overwrite once without asking again', async () => {
    upload.mockRejectedValueOnce(conflict).mockRejectedValueOnce({
      ...conflict,
      userMessage: '无法替换目标文件'
    })
    vi.mocked(askConfirm).mockResolvedValueOnce(true)
    await selectFiles()

    expect(askConfirm).toHaveBeenCalledTimes(1)
    expect(upload.mock.calls).toEqual([
      [root, 'first.txt', 'eA==', false],
      [root, 'first.txt', 'eA==', true]
    ])
    expect(toast.error).toHaveBeenCalledExactlyOnceWith('无法上传 first.txt：无法替换目标文件')
  })

  it('does not offer overwrite when only the user message mentions a conflict', async () => {
    upload.mockRejectedValueOnce({
      code: 'FILE_SYSTEM_ERROR',
      message: 'Upload failed',
      userMessage: 'File already exists'
    })
    await selectFiles()

    expect(askConfirm).not.toHaveBeenCalled()
    expect(upload.mock.calls).toEqual([[root, 'first.txt', 'eA==', false]])
    expect(toast.error).toHaveBeenCalledExactlyOnceWith('无法上传 first.txt：File already exists')
  })
})

describe('FileExplorer search', () => {
  const otherRoot = '/code/other'

  function hit(relativePath: string): FileSearchHit {
    return {
      workspaceFolderId: 'project',
      workspaceFolderName: 'project',
      relativePath,
      absolutePath: `${root}/${relativePath}`
    }
  }

  function hitButton(wrapper: VueWrapper, relativePath: string) {
    return wrapper.findAll('button').find((button) => button.text().includes(relativePath))!
  }

  // A folder row shows only its name. A hit row stacks the folder name above a path.
  function showsFolder(wrapper: VueWrapper, name: string) {
    return wrapper.findAll('button').some((button) => button.text() === name)
  }

  function expectBusy(button: DOMWrapper<Element>, busy: boolean) {
    expect(button.attributes('disabled')).toBe(busy ? '' : undefined)
    expect(button.text()).toBe(busy ? '…' : '搜索')
  }

  function mountExplorer() {
    const wrapper = mount(FileExplorer, { global: { plugins: [i18n] } })
    const input = wrapper.get('input[placeholder]')
    const button = wrapper.find('input[placeholder] + button')
    const submit = async (query: string, entry: 'enter' | 'button' = 'enter') => {
      await input.setValue(query)
      if (entry === 'button') await button.trigger('click')
      else await input.trigger('keydown.enter')
    }
    return { wrapper, button, input, submit }
  }

  // Queue pending requests that the test settles in a chosen order.
  function pendingSearch() {
    let resolve!: (hits: FileSearchHit[]) => void
    let reject!: (error: unknown) => void
    search.mockReturnValueOnce(
      new Promise<FileSearchHit[]>((res, rej) => {
        resolve = res
        reject = rej
      })
    )
    return { resolve, reject }
  }

  it.each(failures)('shows $reason', async ({ error, expected }) => {
    search.mockRejectedValueOnce(error)
    const { submit } = mountExplorer()
    await submit('index')
    await flushPromises()

    expect(toast.error).toHaveBeenCalledExactlyOnceWith(expected)
  })

  it('does not search while the input changes', async () => {
    const { input } = mountExplorer()
    await input.setValue('alpha')

    expect(search).not.toHaveBeenCalled()
  })

  it.each([
    ['Enter', 'enter'],
    ['the button', 'button']
  ] as const)('lists the hits of a search submitted with %s', async (_, entry) => {
    search.mockResolvedValueOnce([hit('src/alpha.ts'), hit('docs/alpha.md')])
    const { wrapper, button, submit } = mountExplorer()
    await submit('alpha', entry)
    await flushPromises()

    expect(search).toHaveBeenCalledExactlyOnceWith('alpha', 'workspace', undefined)
    expect(wrapper.text()).toContain('src/alpha.ts')
    expect(wrapper.text()).toContain('docs/alpha.md')
    expectBusy(button, false)
  })

  it('clears the earlier hits as soon as a new search starts', async () => {
    search.mockResolvedValueOnce([hit('src/alpha.ts')])
    pendingSearch()
    const { wrapper, button, submit } = mountExplorer()
    await submit('alpha')
    await flushPromises()
    expect(wrapper.text()).toContain('src/alpha.ts')

    await submit('beta')

    expect(wrapper.text()).not.toContain('src/alpha.ts')
    expect(showsFolder(wrapper, 'project')).toBe(true)
    expectBusy(button, true)
  })

  it.each([
    ['', 'succeeds'],
    ['', 'fails'],
    ['   ', 'succeeds'],
    ['   ', 'fails']
  ] as const)(
    'clears a pending search when the box is set to %j and stays cleared if it later %s',
    async (blank, outcome) => {
      const request = pendingSearch()
      const { wrapper, button, submit } = mountExplorer()
      await submit('alpha', 'button')
      expectBusy(button, true)

      await submit(blank)

      expect(showsFolder(wrapper, 'project')).toBe(true)
      expectBusy(button, false)
      if (outcome === 'succeeds') request.resolve([hit('src/alpha.ts')])
      else request.reject(failures[0].error)
      await flushPromises()

      expect(showsFolder(wrapper, 'project')).toBe(true)
      expect(wrapper.text()).not.toContain('src/alpha.ts')
      expectBusy(button, false)
      expect(toast.error).not.toHaveBeenCalled()
      expect(search).toHaveBeenCalledTimes(1)
    }
  )

  it('keeps the latest hits when an earlier search finishes later', async () => {
    const earlier = pendingSearch()
    const latest = pendingSearch()
    const { wrapper, submit } = mountExplorer()
    await submit('alpha')
    await submit('beta')
    latest.resolve([hit('src/beta.ts')])
    await flushPromises()
    earlier.resolve([hit('src/alpha.ts')])
    await flushPromises()

    expect(wrapper.text()).not.toContain('src/alpha.ts')
    await hitButton(wrapper, 'src/beta.ts').trigger('click')
    expect(useWorkspaceStore().activeFileTab?.filePath).toBe(`${root}/src/beta.ts`)
  })

  it.each(
    [
      ['alpha', 'beta'],
      ['alpha', 'alpha'],
      ['alpha', 'beta', 'alpha']
    ].map((queries) => ({ queries }))
  )('keeps only the final search for $queries', async ({ queries }) => {
    const requests = queries.map(() => pendingSearch())
    const { wrapper, button, submit } = mountExplorer()
    for (const query of queries) await submit(query)
    const latest = requests.pop()!
    for (const earlier of requests) earlier.resolve([hit('src/old.ts')])
    await flushPromises()
    expect(showsFolder(wrapper, 'project')).toBe(true)
    expectBusy(button, true)

    latest.resolve([hit('docs/latest.md')])
    await flushPromises()
    expect(wrapper.text()).toContain('docs/latest.md')
    expectBusy(button, false)
  })

  it('does not report the failure of an earlier search', async () => {
    const earlier = pendingSearch()
    const latest = pendingSearch()
    const { wrapper, button, submit } = mountExplorer()
    await submit('alpha')
    await submit('beta')
    earlier.reject(failures[0].error)
    await flushPromises()

    expect(toast.error).not.toHaveBeenCalled()
    expectBusy(button, true)

    latest.resolve([hit('src/beta.ts')])
    await flushPromises()
    expect(wrapper.text()).toContain('src/beta.ts')
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('reports the current failure once and allows a retry', async () => {
    const earlier = pendingSearch()
    const latest = pendingSearch()
    const { wrapper, button, submit } = mountExplorer()
    await submit('alpha')
    await submit('beta')
    earlier.reject(failures[0].error)
    await flushPromises()
    latest.reject(failures[0].error)
    await flushPromises()

    expect(toast.error).toHaveBeenCalledExactlyOnceWith(failures[0].expected)
    expect(showsFolder(wrapper, 'project')).toBe(true)
    expectBusy(button, false)

    search.mockResolvedValueOnce([hit('src/beta.ts')])
    await submit('beta')
    await flushPromises()
    expect(wrapper.text()).toContain('src/beta.ts')
    expect(toast.error).toHaveBeenCalledTimes(1)
  })

  function selectSession(id: string, cwd: string) {
    const sessions = useSessionStore()
    sessions.items = [
      ...sessions.items.filter((item) => item.id !== id),
      {
        id,
        path: `/sessions/${id}.jsonl`,
        cwd,
        created: '2026-08-30T00:00:00.000Z',
        modified: '2026-08-30T00:00:00.000Z',
        messageCount: 1,
        firstMessage: id
      }
    ]
    sessions.selectSession(id)
    const workspace = useWorkspaceStore()
    workspace.projectRoots = [cwd]
    workspace.activeSessionWorkspaceId = id
  }

  const scopeChanges: Array<[string, () => void, string]> = [
    [
      'the workspace roots change and revert synchronously',
      () => {
        const workspace = useWorkspaceStore()
        workspace.projectRoots = [otherRoot]
        workspace.projectRoots = [root]
      },
      'project'
    ],
    ['the working session changes', () => selectSession('other', root), 'project'],
    [
      'the workspace roots change',
      () => {
        useWorkspaceStore().projectRoots = [root, otherRoot]
      },
      'project'
    ],
    ['the session moves to another directory', () => selectSession('other', otherRoot), 'other']
  ]

  it.each(scopeChanges)('clears the hits when %s', async (_, change, folder) => {
    search.mockResolvedValueOnce([hit('src/alpha.ts')])
    const { wrapper, submit } = mountExplorer()
    await submit('alpha')
    await flushPromises()
    expect(wrapper.text()).toContain('src/alpha.ts')

    change()
    await flushPromises()

    expect(wrapper.text()).not.toContain('src/alpha.ts')
    expect(showsFolder(wrapper, folder)).toBe(true)
  })

  it.each(scopeChanges)('drops the pending searches when %s', async (_, change, folder) => {
    const earlier = pendingSearch()
    const latest = pendingSearch()
    const { wrapper, button, submit } = mountExplorer()
    await submit('alpha')
    await submit('beta')

    change()
    await flushPromises()
    expect(showsFolder(wrapper, folder)).toBe(true)
    expectBusy(button, false)

    earlier.resolve([hit('src/alpha.ts')])
    latest.reject(failures[0].error)
    await flushPromises()
    expect(wrapper.text()).not.toContain('src/alpha.ts')
    expect(toast.error).not.toHaveBeenCalled()
    expectBusy(button, false)
  })

  it('does not report a failure that arrives after unmount', async () => {
    const request = pendingSearch()
    const { wrapper, submit } = mountExplorer()
    await submit('alpha')

    wrapper.unmount()
    request.reject(failures[0].error)
    await flushPromises()

    expect(toast.error).not.toHaveBeenCalled()
  })

  it('keeps a workspace search running when a tree node is expanded', async () => {
    const src = `${root}/src`
    list.mockImplementation(async (directory) =>
      directory === root ? [{ name: 'src', path: src, isDirectory: true }] : []
    )
    await useWorkspaceStore().loadDirectory(root)
    const request = pendingSearch()
    const { wrapper, button, submit } = mountExplorer()
    await submit('alpha')

    await wrapper.get(`[data-file-path="${src}"]`).trigger('click')
    await flushPromises()
    expectBusy(button, true)

    request.resolve([hit('src/alpha.ts')])
    await flushPromises()
    expect(wrapper.text()).toContain('src/alpha.ts')
    expectBusy(button, false)
  })
})
