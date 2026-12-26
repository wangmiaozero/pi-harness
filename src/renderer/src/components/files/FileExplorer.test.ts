// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'vue-sonner'
import { askConfirm } from '@renderer/composables/useConfirmDialog'
import { i18n } from '@renderer/i18n'
import { useSessionStore } from '@renderer/stores/sessions'
import { useWorkspaceStore } from '@renderer/stores/workspace'
import type { PiSwitchAPI } from '@shared/ipc/api-types'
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
  it.each(failures)('shows $reason', async ({ error, expected }) => {
    search.mockRejectedValueOnce(error)
    const wrapper = mount(FileExplorer, { global: { plugins: [i18n] } })
    const input = wrapper.get('input[placeholder]')
    await input.setValue('index')
    await input.trigger('keydown.enter')
    await flushPromises()

    expect(toast.error).toHaveBeenCalledExactlyOnceWith(expected)
  })
})
