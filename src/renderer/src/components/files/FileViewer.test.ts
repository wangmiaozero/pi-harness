// @vitest-environment jsdom
import { EditorView } from 'codemirror'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'vue-sonner'
import { askConfirm } from '@renderer/composables/useConfirmDialog'
import { i18n } from '@renderer/i18n'
import { useSessionStore } from '@renderer/stores/sessions'
import { useWorkspaceStore } from '@renderer/stores/workspace'
import type { PiSwitchAPI } from '@shared/ipc/api-types'
import type { FilePreview, FileWriteResult } from '@shared/types/workspace'
import FileViewer from './FileViewer.vue'

vi.mock('vue-sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('@renderer/composables/useConfirmDialog', () => ({ askConfirm: vi.fn() }))

enableAutoUnmount(afterEach)

interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason?: unknown) => void
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const initialLocale = i18n.global.locale.value
const root = '/code/project'
const fileA = `${root}/a.txt`
const fileB = `${root}/b.txt`

const readFile = vi.fn<PiSwitchAPI['files']['read']>()
const writeFile = vi.fn<PiSwitchAPI['files']['write']>()
const statusMany = vi.fn<PiSwitchAPI['git']['statusMany']>()

const fileFixtures: Record<string, FilePreview> = {
  [fileA]: {
    kind: 'text',
    path: fileA,
    name: 'a.txt',
    size: 9,
    text: 'A initial',
    truncated: false,
    revision: 'rev-a-1'
  },
  [fileB]: {
    kind: 'text',
    path: fileB,
    name: 'b.txt',
    size: 9,
    text: 'B initial',
    truncated: false,
    revision: 'rev-b-1'
  }
}

beforeEach(() => {
  setActivePinia(createPinia())
  i18n.global.locale.value = 'zh-CN'
  readFile.mockImplementation(async (target) => ({ ...fileFixtures[target] }))
  writeFile.mockResolvedValue({ path: fileA, size: 10, revision: 'rev-a-2' })
  statusMany.mockResolvedValue([])
  window.piSwitch = {
    files: { read: readFile, write: writeFile },
    git: { statusMany }
  } as unknown as PiSwitchAPI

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
  vi.resetAllMocks()
})

async function openFilesAndMount(initial: 'a' | 'b' = 'a') {
  const workspace = useWorkspaceStore()
  workspace.openFileTab(fileA, 'a.txt')
  workspace.openFileTab(fileB, 'b.txt')
  workspace.ensureFileEditBuffer(fileA, 'A initial', 'rev-a-1')
  workspace.ensureFileEditBuffer(fileB, 'B initial', 'rev-b-1')
  workspace.activateTab(`file:${initial === 'a' ? fileA : fileB}`)
  const wrapper = mount(FileViewer, { global: { plugins: [i18n] } })
  await flushPromises()
  return { wrapper, workspace }
}

function editInCodeMirror(wrapper: ReturnType<typeof mount>, text: string) {
  const editorEl = wrapper.get('.cm-editor').element as HTMLElement
  const editor = EditorView.findFromDOM(editorEl)
  if (!editor) throw new Error('Expected CodeMirror EditorView to be mounted')
  editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: text } })
  return { editorEl, editor }
}

describe('FileViewer save target guard and per-path save lock', () => {
  it('skips an unrelated watcher event and checks the open file on parent notifications', async () => {
    const { wrapper, workspace } = await openFilesAndMount()
    const { editorEl } = editInCodeMirror(wrapper, 'draft')
    readFile.mockClear()
    workspace.changedPaths = [fileB]
    workspace.contentRevision++
    await flushPromises()
    expect(readFile).not.toHaveBeenCalled()
    workspace.changedPaths = [root]
    workspace.contentRevision++
    await flushPromises()
    expect(readFile).toHaveBeenCalledExactlyOnceWith(fileA)
    expect(wrapper.get('.cm-editor').element).toBe(editorEl)
  })

  it('keeps the same editor and selection across unchanged reads, then reloads a clean external edit', async () => {
    const { wrapper, workspace } = await openFilesAndMount()
    const element = wrapper.get('.cm-editor').element as HTMLElement
    const editor = EditorView.findFromDOM(element)!
    editor.dispatch({ selection: { anchor: 3 } })
    const pending = createDeferred<FilePreview>()
    readFile.mockReturnValueOnce(pending.promise)
    workspace.contentRevision++
    await flushPromises()
    expect(wrapper.get('.cm-editor').element).toBe(element)
    pending.resolve({ ...fileFixtures[fileA] })
    await flushPromises()
    expect(wrapper.get('.cm-editor').element).toBe(element)
    expect(editor.state.selection.main.anchor).toBe(3)

    readFile.mockResolvedValueOnce({ ...fileFixtures[fileA], text: 'updated', revision: 'rev-a-2' })
    workspace.contentRevision++
    await flushPromises()
    expect(wrapper.get('.cm-content').text()).toBe('updated')
    expect(workspace.isFileDirty(fileA)).toBe(false)
  })

  it('accepts a confirmed conflict when the watcher reports the same disk revision during confirmation', async () => {
    const { wrapper, workspace } = await openFilesAndMount()
    const { editorEl } = editInCodeMirror(wrapper, 'my draft')
    const confirm = createDeferred<boolean>()
    vi.mocked(askConfirm).mockReturnValueOnce(confirm.promise)
    writeFile.mockRejectedValueOnce({
      code: 'FILE_CONFLICT',
      message: 'A changed on disk',
      details: { currentRevision: 'external' }
    })
    readFile.mockResolvedValue({
      ...fileFixtures[fileA],
      text: 'external change',
      revision: 'external'
    })
    await flushPromises()
    await wrapper.get('[data-testid="file-save"]').trigger('click')
    await flushPromises()
    expect(askConfirm).toHaveBeenCalledOnce()
    workspace.contentRevision++
    await flushPromises()
    confirm.resolve(true)
    await flushPromises()
    expect(writeFile).toHaveBeenLastCalledWith(fileA, 'my draft', 'external', false)
    expect(wrapper.get('.cm-editor').element).toBe(editorEl)
    expect(workspace.isFileDirty(fileA)).toBe(false)
  })

  it('keeps the draft if the disk changes between verification and the confirmed write', async () => {
    const { wrapper, workspace } = await openFilesAndMount()
    editInCodeMirror(wrapper, 'draft')
    await wrapper.vm.$nextTick()
    vi.mocked(askConfirm).mockResolvedValueOnce(true)
    const conflict = { code: 'FILE_CONFLICT', message: 'Disk changed' }
    writeFile
      .mockRejectedValueOnce({ ...conflict, details: { currentRevision: 'external' } })
      .mockRejectedValueOnce({ ...conflict, details: { currentRevision: 'newer' } })
    readFile.mockResolvedValueOnce({ ...fileFixtures[fileA], revision: 'external' })
    await wrapper.get('[data-testid="file-save"]').trigger('click')
    await flushPromises()
    expect(writeFile).toHaveBeenCalledTimes(2)
    expect(writeFile).toHaveBeenLastCalledWith(fileA, 'draft', 'external', false)
    expect(askConfirm).toHaveBeenCalledOnce()
    expect(workspace.isFileDirty(fileA)).toBe(true)
    expect(toast.error).toHaveBeenCalledWith('Disk changed')
  })

  it('shows a conflict error toast without confirm or writing B after switching to dirty B', async () => {
    const { wrapper, workspace } = await openFilesAndMount('a')
    const pendingA = createDeferred<FileWriteResult>()
    writeFile.mockReturnValueOnce(pendingA.promise)

    workspace.updateFileEditBuffer(fileA, 'A modified')
    workspace.updateFileEditBuffer(fileB, 'B modified')
    await flushPromises()

    await wrapper.get('[data-testid="file-save"]').trigger('click')
    expect(writeFile.mock.calls).toEqual([[fileA, 'A modified', 'rev-a-1', false]])

    workspace.activateTab(`file:${fileB}`)
    await flushPromises()

    pendingA.reject({ code: 'FILE_CONFLICT', message: 'A changed on disk' })
    await flushPromises()

    expect(askConfirm).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledExactlyOnceWith('A changed on disk')
    expect(workspace.isFileDirty(fileA)).toBe(true)
    expect(workspace.fileEditBuffers[fileB]?.content).toBe('B modified')
    expect(workspace.isFileDirty(fileB)).toBe(true)
    expect(writeFile.mock.calls).toEqual([[fileA, 'A modified', 'rev-a-1', false]])
  })

  it('falls back to the save-failed toast and keeps A dirty when A tab is closed before conflict', async () => {
    const { wrapper, workspace } = await openFilesAndMount('a')
    const pendingA = createDeferred<FileWriteResult>()
    writeFile.mockReturnValueOnce(pendingA.promise)

    workspace.closeTab(`file:${fileB}`)
    workspace.updateFileEditBuffer(fileA, 'A modified')
    await flushPromises()

    await wrapper.get('[data-testid="file-save"]').trigger('click')
    workspace.closeTab(`file:${fileA}`)
    await flushPromises()

    pendingA.reject({ code: 'FILE_CONFLICT', message: '' })
    await flushPromises()

    expect(askConfirm).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledExactlyOnceWith('文件保存失败')
    expect(workspace.isFileDirty(fileA)).toBe(true)
    expect(writeFile).toHaveBeenCalledTimes(1)
  })

  it('cancels overwrite without sending a second write when staying on A', async () => {
    const { wrapper, workspace } = await openFilesAndMount('a')
    writeFile.mockRejectedValueOnce({ code: 'FILE_CONFLICT', message: 'A changed on disk' })
    vi.mocked(askConfirm).mockResolvedValueOnce(false)

    workspace.updateFileEditBuffer(fileA, 'A modified')
    await flushPromises()

    await wrapper.get('[data-testid="file-save"]').trigger('click')
    await flushPromises()

    expect(askConfirm).toHaveBeenCalledExactlyOnceWith({
      title: '文件已被外部修改',
      description: '该文件打开后磁盘内容发生了变化。是否用当前编辑内容覆盖外部修改？',
      confirmLabel: '覆盖文件',
      tone: 'danger'
    })
    expect(writeFile).toHaveBeenCalledTimes(1)
    expect(workspace.isFileDirty(fileA)).toBe(true)
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('overwrites with the locked A snapshot and advances revision after confirming on A', async () => {
    const { wrapper, workspace } = await openFilesAndMount('a')
    const pendingConfirm = createDeferred<boolean>()
    writeFile
      .mockRejectedValueOnce({ code: 'FILE_CONFLICT', message: 'A changed on disk' })
      .mockResolvedValueOnce({ path: fileA, size: 10, revision: 'rev-a-2' })
    vi.mocked(askConfirm).mockReturnValueOnce(pendingConfirm.promise)

    workspace.updateFileEditBuffer(fileA, 'A modified')
    await flushPromises()

    await wrapper.get('[data-testid="file-save"]').trigger('click')
    await flushPromises()

    // Editing while the confirm dialog is open must not alter the locked overwrite snapshot.
    workspace.updateFileEditBuffer(fileA, 'A edited during confirm')
    pendingConfirm.resolve(true)
    await flushPromises()

    expect(writeFile.mock.calls).toEqual([
      [fileA, 'A modified', 'rev-a-1', false],
      [fileA, 'A modified', 'rev-a-1', false]
    ])
    expect(workspace.fileEditBuffers[fileA]).toEqual({
      content: 'A edited during confirm',
      savedContent: 'A modified',
      revision: 'rev-a-2'
    })
    expect(toast.success).toHaveBeenCalledExactlyOnceWith('文件已保存')
  })

  it('aborts overwrite if user switches to B before confirming conflict dialog', async () => {
    const { wrapper, workspace } = await openFilesAndMount('a')
    const pendingConfirm = createDeferred<boolean>()
    writeFile.mockRejectedValueOnce({ code: 'FILE_CONFLICT', message: 'A changed on disk' })
    vi.mocked(askConfirm).mockReturnValueOnce(pendingConfirm.promise)

    workspace.updateFileEditBuffer(fileA, 'A modified')
    workspace.updateFileEditBuffer(fileB, 'B modified')
    await flushPromises()

    await wrapper.get('[data-testid="file-save"]').trigger('click')
    await flushPromises()
    expect(askConfirm).toHaveBeenCalledTimes(1)

    workspace.activateTab(`file:${fileB}`)
    await flushPromises()
    pendingConfirm.resolve(true)
    await flushPromises()

    expect(writeFile.mock.calls).toEqual([[fileA, 'A modified', 'rev-a-1', false]])
    expect(workspace.isFileDirty(fileA)).toBe(true)
    expect(workspace.fileEditBuffers[fileB]?.content).toBe('B modified')
    expect(workspace.isFileDirty(fileB)).toBe(true)
  })

  it('aborts overwrite if component unmounts before confirming conflict dialog', async () => {
    const { wrapper, workspace } = await openFilesAndMount('a')
    const pendingConfirm = createDeferred<boolean>()
    writeFile.mockRejectedValueOnce({ code: 'FILE_CONFLICT', message: 'A changed on disk' })
    vi.mocked(askConfirm).mockReturnValueOnce(pendingConfirm.promise)

    workspace.updateFileEditBuffer(fileA, 'A modified')
    await flushPromises()

    await wrapper.get('[data-testid="file-save"]').trigger('click')
    await flushPromises()
    expect(askConfirm).toHaveBeenCalledTimes(1)

    wrapper.unmount()
    pendingConfirm.resolve(true)
    await flushPromises()

    expect(writeFile).toHaveBeenCalledTimes(1)
  })

  it('aborts overwrite if A edit buffer is discarded before confirming conflict dialog', async () => {
    const { wrapper, workspace } = await openFilesAndMount('a')
    const pendingConfirm = createDeferred<boolean>()
    writeFile.mockRejectedValueOnce({ code: 'FILE_CONFLICT', message: 'A changed on disk' })
    vi.mocked(askConfirm).mockReturnValueOnce(pendingConfirm.promise)

    workspace.updateFileEditBuffer(fileA, 'A modified')
    await flushPromises()

    await wrapper.get('[data-testid="file-save"]').trigger('click')
    await flushPromises()
    expect(askConfirm).toHaveBeenCalledTimes(1)

    workspace.discardFileEditBuffer(fileA)
    pendingConfirm.resolve(true)
    await flushPromises()

    expect(writeFile).toHaveBeenCalledTimes(1)
    expect(workspace.fileEditBuffers[fileA]).toBeUndefined()
  })

  it('isolates save busy state and locking per file path', async () => {
    const { wrapper, workspace } = await openFilesAndMount('a')
    const pendingA = createDeferred<FileWriteResult>()
    const pendingB = createDeferred<FileWriteResult>()
    writeFile.mockReturnValueOnce(pendingA.promise).mockReturnValueOnce(pendingB.promise)

    workspace.updateFileEditBuffer(fileA, 'A modified')
    workspace.updateFileEditBuffer(fileB, 'B modified')
    await flushPromises()

    await wrapper.get('[data-testid="file-save"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="file-save"]').attributes('aria-busy')).toBe('true')

    workspace.activateTab(`file:${fileB}`)
    await flushPromises()
    expect(wrapper.get('[data-testid="file-save"]').attributes('aria-busy')).toBeUndefined()

    await wrapper.get('[data-testid="file-save"]').trigger('click')
    await flushPromises()
    expect(writeFile.mock.calls).toEqual([
      [fileA, 'A modified', 'rev-a-1', false],
      [fileB, 'B modified', 'rev-b-1', false]
    ])
    expect(wrapper.get('[data-testid="file-save"]').attributes('aria-busy')).toBe('true')

    pendingA.resolve({ path: fileA, size: 10, revision: 'rev-a-2' })
    await flushPromises()
    expect(wrapper.get('[data-testid="file-save"]').attributes('aria-busy')).toBe('true')
    expect(workspace.isFileDirty(fileA)).toBe(false)
    expect(workspace.isFileDirty(fileB)).toBe(true)

    pendingB.resolve({ path: fileB, size: 10, revision: 'rev-b-2' })
    await flushPromises()
    expect(wrapper.get('[data-testid="file-save"]').attributes('aria-busy')).toBeUndefined()
    expect(workspace.isFileDirty(fileB)).toBe(false)
  })

  it('preserves newer edits and keeps the CodeMirror instance when an earlier snapshot save resolves', async () => {
    const { wrapper, workspace } = await openFilesAndMount('a')
    const pendingA = createDeferred<FileWriteResult>()
    writeFile.mockReturnValueOnce(pendingA.promise)

    const { editorEl, editor } = editInCodeMirror(wrapper, 'A modified')
    await flushPromises()

    await wrapper.get('[data-testid="file-save"]').trigger('click')
    await flushPromises()

    editInCodeMirror(wrapper, 'A modified later')
    await flushPromises()

    pendingA.resolve({ path: fileA, size: 10, revision: 'rev-a-2' })
    await flushPromises()

    expect(workspace.fileEditBuffers[fileA]).toEqual({
      content: 'A modified later',
      savedContent: 'A modified',
      revision: 'rev-a-2'
    })
    expect(workspace.isFileDirty(fileA)).toBe(true)
    expect(wrapper.get('.cm-editor').element).toBe(editorEl)
    expect(editor.state.doc.toString()).toBe('A modified later')
  })

  it('does not resurrect a discarded edit buffer when an in-flight save succeeds', async () => {
    const { wrapper, workspace } = await openFilesAndMount('a')
    const pendingA = createDeferred<FileWriteResult>()
    writeFile.mockReturnValueOnce(pendingA.promise)

    workspace.updateFileEditBuffer(fileA, 'A modified')
    await flushPromises()

    await wrapper.get('[data-testid="file-save"]').trigger('click')
    workspace.discardFileEditBuffer(fileA)

    pendingA.resolve({ path: fileA, size: 10, revision: 'rev-a-2' })
    await flushPromises()

    expect(workspace.fileEditBuffers[fileA]).toBeUndefined()
  })

  it('suppresses toast and git refresh when a save completes after unmount', async () => {
    const { wrapper, workspace } = await openFilesAndMount('a')
    const pendingA = createDeferred<FileWriteResult>()
    writeFile.mockReturnValueOnce(pendingA.promise)

    workspace.updateFileEditBuffer(fileA, 'A modified')
    await flushPromises()

    await wrapper.get('[data-testid="file-save"]').trigger('click')
    statusMany.mockClear()
    wrapper.unmount()

    pendingA.resolve({ path: fileA, size: 10, revision: 'rev-a-2' })
    await flushPromises()

    expect(toast.success).not.toHaveBeenCalled()
    expect(statusMany).not.toHaveBeenCalled()
  })

  it('suppresses error toast and conflict confirm when a save fails after unmount', async () => {
    const { wrapper: first, workspace: ws1 } = await openFilesAndMount('a')
    const pendingError = createDeferred<FileWriteResult>()
    writeFile.mockReturnValueOnce(pendingError.promise)

    ws1.updateFileEditBuffer(fileA, 'A modified')
    await flushPromises()
    await first.get('[data-testid="file-save"]').trigger('click')
    first.unmount()

    pendingError.reject({ code: 'FILE_SYSTEM_ERROR', message: 'disk full' })
    await flushPromises()
    expect(toast.error).not.toHaveBeenCalled()

    const { wrapper: second, workspace: ws2 } = await openFilesAndMount('a')
    const pendingConflict = createDeferred<FileWriteResult>()
    writeFile.mockReturnValueOnce(pendingConflict.promise)

    ws2.updateFileEditBuffer(fileA, 'A modified again')
    await flushPromises()
    await second.get('[data-testid="file-save"]').trigger('click')
    second.unmount()

    pendingConflict.reject({ code: 'FILE_CONFLICT', message: 'A changed on disk' })
    await flushPromises()
    expect(askConfirm).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('does not overwrite a reloaded buffer or send a stale overwrite when revision changes mid-save', async () => {
    const { wrapper: saveWrapper, workspace: ws1 } = await openFilesAndMount('a')
    const pendingSave = createDeferred<FileWriteResult>()
    writeFile.mockReturnValueOnce(pendingSave.promise)

    ws1.updateFileEditBuffer(fileA, 'A modified')
    await flushPromises()
    await saveWrapper.get('[data-testid="file-save"]').trigger('click')

    ws1.discardFileEditBuffer(fileA)
    ws1.ensureFileEditBuffer(fileA, 'disk v2', 'rev-a-disk')
    pendingSave.resolve({ path: fileA, size: 10, revision: 'rev-a-2' })
    await flushPromises()

    expect(ws1.fileEditBuffers[fileA]).toEqual({
      content: 'disk v2',
      savedContent: 'disk v2',
      revision: 'rev-a-disk'
    })
    expect(ws1.isFileDirty(fileA)).toBe(false)
    saveWrapper.unmount()

    const { wrapper: confirmWrapper, workspace: ws2 } = await openFilesAndMount('a')
    const pendingConfirm = createDeferred<boolean>()
    writeFile.mockRejectedValueOnce({ code: 'FILE_CONFLICT', message: 'A changed on disk' })
    vi.mocked(askConfirm).mockReturnValueOnce(pendingConfirm.promise)

    ws2.updateFileEditBuffer(fileA, 'A modified again')
    await flushPromises()
    await confirmWrapper.get('[data-testid="file-save"]').trigger('click')
    await flushPromises()
    expect(askConfirm).toHaveBeenCalledTimes(1)

    ws2.discardFileEditBuffer(fileA)
    ws2.ensureFileEditBuffer(fileA, 'disk v2', 'rev-a-disk')
    pendingConfirm.resolve(true)
    await flushPromises()

    expect(writeFile).toHaveBeenCalledTimes(2)
    expect(writeFile.mock.calls).toEqual([
      [fileA, 'A modified', 'rev-a-1', false],
      [fileA, 'A modified again', 'rev-a-1', false]
    ])
    expect(ws2.fileEditBuffers[fileA]).toEqual({
      content: 'disk v2',
      savedContent: 'disk v2',
      revision: 'rev-a-disk'
    })
  })

  it('deduplicates Mod-s pressed on A while save or conflict confirm is pending', async () => {
    const { wrapper } = await openFilesAndMount('a')
    const pendingA = createDeferred<FileWriteResult>()
    const pendingConfirm = createDeferred<boolean>()
    writeFile.mockReturnValueOnce(pendingA.promise)
    vi.mocked(askConfirm).mockReturnValueOnce(pendingConfirm.promise)

    const { editor } = editInCodeMirror(wrapper, 'A modified')
    await flushPromises()

    const dispatchModS = () => {
      editor.contentDOM.dispatchEvent(
        new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true })
      )
    }

    dispatchModS()
    await flushPromises()
    expect(writeFile.mock.calls).toEqual([[fileA, 'A modified', 'rev-a-1', false]])

    dispatchModS()
    await flushPromises()
    expect(writeFile).toHaveBeenCalledTimes(1)

    pendingA.reject({ code: 'FILE_CONFLICT', message: 'A changed on disk' })
    await flushPromises()
    expect(askConfirm).toHaveBeenCalledTimes(1)

    dispatchModS()
    await flushPromises()
    expect(writeFile).toHaveBeenCalledTimes(1)

    pendingConfirm.resolve(false)
    await flushPromises()
    expect(writeFile).toHaveBeenCalledTimes(1)
  })
})

describe('FileViewer non-UTF-8 read-only guard', () => {
  it('renders non-UTF-8 files read-only without save button and ignores Mod-s', async () => {
    readFile.mockResolvedValueOnce({
      kind: 'text',
      path: fileA,
      name: 'a.txt',
      size: 6,
      text: '\uFFFD\uFFFD 1',
      readOnlyReason: 'encoding'
    })

    const workspace = useWorkspaceStore()
    workspace.openFileTab(fileA, 'a.txt')
    workspace.activateTab(`file:${fileA}`)
    const wrapper = mount(FileViewer, { global: { plugins: [i18n] } })
    await flushPromises()

    expect(wrapper.find('[data-testid="file-save"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="file-readonly-encoding"]').text()).toBe('非 UTF-8 编码 · 只读')
    expect(wrapper.find('[data-testid="file-readonly-draft-preserved"]').exists()).toBe(false)

    const editor = EditorView.findFromDOM(wrapper.get('.cm-editor').element as HTMLElement)
    if (!editor) throw new Error('Expected CodeMirror EditorView to be mounted')
    expect(editor.state.readOnly).toBe(true)
    expect(editor.state.doc.toString()).toBe('\uFFFD\uFFFD 1')

    editor.contentDOM.dispatchEvent(
      new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true })
    )
    await flushPromises()

    expect(writeFile).not.toHaveBeenCalled()
    expect(workspace.fileEditBuffers[fileA]).toBeUndefined()
  })

  it('shows current disk preview and preserves an existing dirty draft after non-UTF-8 reload', async () => {
    const { wrapper, workspace } = await openFilesAndMount('a')
    editInCodeMirror(wrapper, 'line 1\nline 2\nline 3\nline 4')
    await flushPromises()
    expect(workspace.isFileDirty(fileA)).toBe(true)

    readFile.mockResolvedValueOnce({
      kind: 'text',
      path: fileA,
      name: 'a.txt',
      size: 6,
      text: '\uFFFD\uFFFD 1',
      readOnlyReason: 'encoding'
    })
    workspace.contentRevision += 1
    await flushPromises()

    const editor = EditorView.findFromDOM(wrapper.get('.cm-editor').element as HTMLElement)
    if (!editor) throw new Error('Expected CodeMirror EditorView to be mounted')
    expect(editor.state.readOnly).toBe(true)
    expect(editor.state.doc.toString()).toBe('\uFFFD\uFFFD 1')

    const headerText = wrapper.get('header').text()
    expect(headerText).toContain('1 行')
    expect(headerText).not.toContain('4 行')
    expect(headerText).toContain('6 B')
    expect(wrapper.find('[data-testid="file-save"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="file-readonly-encoding"]').text()).toBe('非 UTF-8 编码 · 只读')
    expect(wrapper.get('[data-testid="file-readonly-draft-preserved"]').text()).toBe(
      '当前显示只读磁盘内容，原有未保存草稿已保留。'
    )
    expect(workspace.fileEditBuffers[fileA]?.content).toBe('line 1\nline 2\nline 3\nline 4')
    expect(workspace.isFileDirty(fileA)).toBe(true)

    editor.contentDOM.dispatchEvent(
      new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true })
    )
    await flushPromises()
    expect(writeFile).not.toHaveBeenCalled()
  })

  it('aborts an old FILE_CONFLICT overwrite after reloading non-UTF-8 and then valid UTF-8', async () => {
    const { wrapper, workspace } = await openFilesAndMount('a')
    const pendingConfirm = createDeferred<boolean>()
    writeFile.mockRejectedValueOnce({ code: 'FILE_CONFLICT', message: 'A changed on disk' })
    vi.mocked(askConfirm).mockReturnValueOnce(pendingConfirm.promise)

    workspace.updateFileEditBuffer(fileA, 'A modified')
    await flushPromises()
    await wrapper.get('[data-testid="file-save"]').trigger('click')
    await flushPromises()
    expect(askConfirm).toHaveBeenCalledTimes(1)

    readFile.mockResolvedValueOnce({
      kind: 'text',
      path: fileA,
      name: 'a.txt',
      size: 6,
      text: '\uFFFD\uFFFD 1',
      readOnlyReason: 'encoding'
    })
    workspace.contentRevision += 1
    await flushPromises()

    readFile.mockResolvedValueOnce({
      kind: 'text',
      path: fileA,
      name: 'a.txt',
      size: 7,
      text: 'v3 utf8',
      truncated: false,
      revision: 'rev-a-3'
    })
    workspace.contentRevision += 1
    await flushPromises()

    pendingConfirm.resolve(true)
    await flushPromises()

    expect(writeFile).toHaveBeenCalledTimes(1)
    expect(writeFile.mock.calls).toEqual([[fileA, 'A modified', 'rev-a-1', false]])
  })

  it('ignores a stale save success response after the file reloads read-only due to encoding', async () => {
    const { wrapper, workspace } = await openFilesAndMount('a')
    const pendingWrite = createDeferred<FileWriteResult>()
    writeFile.mockReturnValueOnce(pendingWrite.promise)

    workspace.updateFileEditBuffer(fileA, 'A modified')
    await flushPromises()
    await wrapper.get('[data-testid="file-save"]').trigger('click')
    await flushPromises()

    readFile.mockResolvedValueOnce({
      kind: 'text',
      path: fileA,
      name: 'a.txt',
      size: 6,
      text: '\uFFFD\uFFFD 1',
      readOnlyReason: 'encoding'
    })
    workspace.contentRevision += 1
    await flushPromises()

    pendingWrite.resolve({ path: fileA, size: 99, revision: 'rev-a-2' })
    await flushPromises()

    const editor = EditorView.findFromDOM(wrapper.get('.cm-editor').element as HTMLElement)
    if (!editor) throw new Error('Expected CodeMirror EditorView to be mounted')
    expect(editor.state.doc.toString()).toBe('\uFFFD\uFFFD 1')
    expect(editor.state.readOnly).toBe(true)

    const headerText = wrapper.get('header').text()
    expect(headerText).toContain('6 B')
    expect(headerText).not.toContain('99 B')
    expect(wrapper.find('[data-testid="file-save"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="file-readonly-encoding"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="file-readonly-draft-preserved"]').exists()).toBe(true)
    expect(workspace.isFileDirty(fileA)).toBe(true)
    expect(workspace.fileEditBuffers[fileA]?.revision).toBe('rev-a-1')
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('still opens FILE_CONFLICT confirm and overwrites when dirty V1 buffer reloads over valid UTF-8 V2', async () => {
    const { wrapper, workspace } = await openFilesAndMount('a')
    workspace.updateFileEditBuffer(fileA, 'A local draft')
    await flushPromises()

    readFile.mockResolvedValueOnce({
      kind: 'text',
      path: fileA,
      name: 'a.txt',
      size: 11,
      text: 'A on disk 2',
      truncated: false,
      revision: 'rev-a-v2'
    })
    workspace.contentRevision += 1
    await flushPromises()

    writeFile
      .mockRejectedValueOnce({
        code: 'FILE_CONFLICT',
        message: 'A changed on disk',
        details: { currentRevision: 'rev-a-v2' }
      })
      .mockResolvedValueOnce({ path: fileA, size: 13, revision: 'rev-a-v3' })
    readFile.mockResolvedValueOnce({
      kind: 'text',
      path: fileA,
      name: 'a.txt',
      size: 11,
      text: 'A on disk 2',
      truncated: false,
      revision: 'rev-a-v2'
    })
    vi.mocked(askConfirm).mockResolvedValueOnce(true)

    await wrapper.get('[data-testid="file-save"]').trigger('click')
    await flushPromises()

    expect(askConfirm).toHaveBeenCalledTimes(1)
    expect(writeFile.mock.calls).toEqual([
      [fileA, 'A local draft', 'rev-a-1', false],
      [fileA, 'A local draft', 'rev-a-v2', false]
    ])
    expect(workspace.isFileDirty(fileA)).toBe(false)
    expect(workspace.fileEditBuffers[fileA]?.revision).toBe('rev-a-v3')
    expect(toast.success).toHaveBeenCalledExactlyOnceWith('文件已保存')
  })

  it('does not mark draft saved when a stale save resolves while a reload is in flight', async () => {
    const { wrapper, workspace } = await openFilesAndMount('a')
    const pendingWrite = createDeferred<FileWriteResult>()
    const pendingReload = createDeferred<FilePreview>()
    writeFile.mockReturnValueOnce(pendingWrite.promise)

    workspace.updateFileEditBuffer(fileA, 'A modified')
    await flushPromises()
    await wrapper.get('[data-testid="file-save"]').trigger('click')
    await flushPromises()

    readFile.mockReturnValueOnce(pendingReload.promise)
    workspace.contentRevision += 1
    await flushPromises()

    pendingWrite.resolve({ path: fileA, size: 99, revision: 'rev-a-2' })
    await flushPromises()

    expect(workspace.isFileDirty(fileA)).toBe(true)
    expect(workspace.fileEditBuffers[fileA]?.revision).toBe('rev-a-1')
    expect(toast.success).not.toHaveBeenCalled()

    pendingReload.resolve({
      kind: 'text',
      path: fileA,
      name: 'a.txt',
      size: 6,
      text: '\uFFFD\uFFFD 1',
      readOnlyReason: 'encoding'
    })
    await flushPromises()

    expect(workspace.isFileDirty(fileA)).toBe(true)
    expect(wrapper.find('[data-testid="file-readonly-draft-preserved"]').exists()).toBe(true)
  })

  it('does not mark draft saved when a stale save resolves after read-only reload and tab switch to B', async () => {
    const { wrapper, workspace } = await openFilesAndMount('a')
    const pendingWrite = createDeferred<FileWriteResult>()
    writeFile.mockReturnValueOnce(pendingWrite.promise)

    workspace.updateFileEditBuffer(fileA, 'A modified')
    await flushPromises()
    await wrapper.get('[data-testid="file-save"]').trigger('click')
    await flushPromises()

    readFile.mockResolvedValueOnce({
      kind: 'text',
      path: fileA,
      name: 'a.txt',
      size: 6,
      text: '\uFFFD\uFFFD 1',
      readOnlyReason: 'encoding'
    })
    workspace.contentRevision += 1
    await flushPromises()

    workspace.activateTab(`file:${fileB}`)
    await flushPromises()

    pendingWrite.resolve({ path: fileA, size: 99, revision: 'rev-a-2' })
    await flushPromises()

    expect(workspace.isFileDirty(fileA)).toBe(true)
    expect(workspace.fileEditBuffers[fileA]?.revision).toBe('rev-a-1')
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('aborts confirmed overwrite if disk silently changed from conflict V2 to V3', async () => {
    const { wrapper, workspace } = await openFilesAndMount('a')
    const pendingConfirm = createDeferred<boolean>()
    writeFile.mockRejectedValueOnce({
      code: 'FILE_CONFLICT',
      message: 'A changed on disk',
      details: { currentRevision: 'rev-a-v2' }
    })
    vi.mocked(askConfirm).mockReturnValueOnce(pendingConfirm.promise)

    workspace.updateFileEditBuffer(fileA, 'A modified')
    await flushPromises()
    await wrapper.get('[data-testid="file-save"]').trigger('click')
    await flushPromises()
    expect(askConfirm).toHaveBeenCalledTimes(1)

    readFile.mockResolvedValueOnce({
      kind: 'text',
      path: fileA,
      name: 'a.txt',
      size: 11,
      text: 'A on disk 3',
      truncated: false,
      revision: 'rev-a-v3'
    })
    pendingConfirm.resolve(true)
    await flushPromises()

    expect(writeFile).toHaveBeenCalledTimes(1)
    expect(workspace.isFileDirty(fileA)).toBe(true)
    expect(toast.error).toHaveBeenCalledExactlyOnceWith('A changed on disk')
  })

  it('still marks editable A saved when an in-flight save resolves after switching A -> B -> A', async () => {
    const { wrapper, workspace } = await openFilesAndMount('a')
    const pendingWrite = createDeferred<FileWriteResult>()
    writeFile.mockReturnValueOnce(pendingWrite.promise)

    workspace.updateFileEditBuffer(fileA, 'A modified')
    await flushPromises()
    await wrapper.get('[data-testid="file-save"]').trigger('click')
    await flushPromises()

    workspace.activateTab(`file:${fileB}`)
    await flushPromises()
    workspace.activateTab(`file:${fileA}`)
    await flushPromises()

    pendingWrite.resolve({ path: fileA, size: 10, revision: 'rev-a-2' })
    await flushPromises()

    expect(workspace.isFileDirty(fileA)).toBe(false)
    expect(workspace.fileEditBuffers[fileA]?.revision).toBe('rev-a-2')
  })

  it('keeps A dirty when a non-UTF-8 reload resolves after switching to B before the old save resolves', async () => {
    const { wrapper, workspace } = await openFilesAndMount('a')
    const pendingWrite = createDeferred<FileWriteResult>()
    const pendingReload = createDeferred<FilePreview>()
    writeFile.mockReturnValueOnce(pendingWrite.promise)

    workspace.updateFileEditBuffer(fileA, 'A modified')
    await flushPromises()
    await wrapper.get('[data-testid="file-save"]').trigger('click')
    await flushPromises()

    readFile.mockReturnValueOnce(pendingReload.promise)
    workspace.contentRevision += 1
    await flushPromises()

    workspace.activateTab(`file:${fileB}`)
    await flushPromises()

    pendingReload.resolve({
      kind: 'text',
      path: fileA,
      name: 'a.txt',
      size: 6,
      text: '\uFFFD\uFFFD 1',
      readOnlyReason: 'encoding'
    })
    await flushPromises()

    pendingWrite.resolve({ path: fileA, size: 99, revision: 'rev-a-2' })
    await flushPromises()

    expect(workspace.isFileDirty(fileA)).toBe(true)
    expect(workspace.fileEditBuffers[fileA]?.revision).toBe('rev-a-1')
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('keeps A dirty when the old save resolves after switching to B while A reload is still pending', async () => {
    const { wrapper, workspace } = await openFilesAndMount('a')
    const pendingWrite = createDeferred<FileWriteResult>()
    const pendingReload = createDeferred<FilePreview>()
    writeFile.mockReturnValueOnce(pendingWrite.promise)

    workspace.updateFileEditBuffer(fileA, 'A modified')
    await flushPromises()
    await wrapper.get('[data-testid="file-save"]').trigger('click')
    await flushPromises()

    readFile.mockReturnValueOnce(pendingReload.promise)
    workspace.contentRevision += 1
    await flushPromises()

    workspace.activateTab(`file:${fileB}`)
    await flushPromises()

    pendingWrite.resolve({ path: fileA, size: 99, revision: 'rev-a-2' })
    await flushPromises()

    expect(workspace.isFileDirty(fileA)).toBe(true)
    expect(workspace.fileEditBuffers[fileA]?.revision).toBe('rev-a-1')
    expect(toast.success).not.toHaveBeenCalled()

    pendingReload.resolve({
      kind: 'text',
      path: fileA,
      name: 'a.txt',
      size: 6,
      text: '\uFFFD\uFFFD 1',
      readOnlyReason: 'encoding'
    })
    await flushPromises()
    expect(workspace.isFileDirty(fileA)).toBe(true)
  })

  it('keeps A dirty when a stale save resolves after unmount and remount reloads A read-only', async () => {
    const { wrapper, workspace } = await openFilesAndMount('a')
    const pendingWrite = createDeferred<FileWriteResult>()
    writeFile.mockReturnValueOnce(pendingWrite.promise)

    workspace.updateFileEditBuffer(fileA, 'A modified')
    await flushPromises()
    await wrapper.get('[data-testid="file-save"]').trigger('click')
    await flushPromises()

    wrapper.unmount()
    readFile.mockResolvedValueOnce({
      kind: 'text',
      path: fileA,
      name: 'a.txt',
      size: 6,
      text: '\uFFFD\uFFFD 1',
      readOnlyReason: 'encoding'
    })
    mount(FileViewer, { global: { plugins: [i18n] } })
    await flushPromises()

    pendingWrite.resolve({ path: fileA, size: 99, revision: 'rev-a-2' })
    await flushPromises()

    expect(workspace.isFileDirty(fileA)).toBe(true)
    expect(workspace.fileEditBuffers[fileA]?.revision).toBe('rev-a-1')
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('reconciles a completed save when a pending reload returns the matching saved revision', async () => {
    const { wrapper, workspace } = await openFilesAndMount('a')
    const pendingWrite = createDeferred<FileWriteResult>()
    const pendingReload = createDeferred<FilePreview>()
    writeFile.mockReturnValueOnce(pendingWrite.promise)

    workspace.updateFileEditBuffer(fileA, 'A modified')
    await flushPromises()
    await wrapper.get('[data-testid="file-save"]').trigger('click')
    await flushPromises()

    workspace.activateTab(`file:${fileB}`)
    await flushPromises()

    readFile.mockReturnValueOnce(pendingReload.promise)
    workspace.activateTab(`file:${fileA}`)
    await flushPromises()

    pendingWrite.resolve({ path: fileA, size: 10, revision: 'rev-a-2' })
    await flushPromises()
    expect(workspace.isFileDirty(fileA)).toBe(true)

    pendingReload.resolve({
      kind: 'text',
      path: fileA,
      name: 'a.txt',
      size: 10,
      text: 'A modified',
      truncated: false,
      revision: 'rev-a-2'
    })
    await flushPromises()

    expect(workspace.isFileDirty(fileA)).toBe(false)
    expect(workspace.fileEditBuffers[fileA]).toEqual({
      content: 'A modified',
      savedContent: 'A modified',
      revision: 'rev-a-2'
    })
  })

  it('keeps A dirty when a pending reload returns a different revision after save resolves', async () => {
    const { wrapper, workspace } = await openFilesAndMount('a')
    const pendingWrite = createDeferred<FileWriteResult>()
    const pendingReload = createDeferred<FilePreview>()
    writeFile.mockReturnValueOnce(pendingWrite.promise)

    workspace.updateFileEditBuffer(fileA, 'A modified')
    await flushPromises()
    await wrapper.get('[data-testid="file-save"]').trigger('click')
    await flushPromises()

    workspace.activateTab(`file:${fileB}`)
    await flushPromises()

    readFile.mockReturnValueOnce(pendingReload.promise)
    workspace.activateTab(`file:${fileA}`)
    await flushPromises()

    pendingWrite.resolve({ path: fileA, size: 10, revision: 'rev-a-2' })
    await flushPromises()
    expect(workspace.isFileDirty(fileA)).toBe(true)

    pendingReload.resolve({
      kind: 'text',
      path: fileA,
      name: 'a.txt',
      size: 12,
      text: 'A disk newer',
      truncated: false,
      revision: 'rev-a-3'
    })
    await flushPromises()

    expect(workspace.isFileDirty(fileA)).toBe(true)
    expect(workspace.fileEditBuffers[fileA]?.revision).toBe('rev-a-1')
  })

  it('marks save clean when a newer reload already finished before an older dangling reload', async () => {
    const { wrapper, workspace } = await openFilesAndMount('a')
    const pendingWrite = createDeferred<FileWriteResult>()
    const reload1 = createDeferred<FilePreview>()
    const reload2 = createDeferred<FilePreview>()
    writeFile.mockReturnValueOnce(pendingWrite.promise)

    workspace.updateFileEditBuffer(fileA, 'A modified')
    await flushPromises()
    await wrapper.get('[data-testid="file-save"]').trigger('click')
    await flushPromises()

    workspace.activateTab(`file:${fileB}`)
    await flushPromises()
    readFile.mockReturnValueOnce(reload1.promise)
    workspace.activateTab(`file:${fileA}`)
    await flushPromises()

    workspace.activateTab(`file:${fileB}`)
    await flushPromises()
    readFile.mockReturnValueOnce(reload2.promise)
    workspace.activateTab(`file:${fileA}`)
    await flushPromises()

    reload2.resolve({
      kind: 'text',
      path: fileA,
      name: 'a.txt',
      size: 10,
      text: 'A modified',
      truncated: false,
      revision: 'rev-a-2'
    })
    await flushPromises()

    pendingWrite.resolve({ path: fileA, size: 10, revision: 'rev-a-2' })
    await flushPromises()
    expect(workspace.isFileDirty(fileA)).toBe(false)
    expect(workspace.fileEditBuffers[fileA]?.revision).toBe('rev-a-2')

    reload1.resolve({
      kind: 'text',
      path: fileA,
      name: 'a.txt',
      size: 1,
      text: 'A',
      truncated: false,
      revision: 'rev-a-1'
    })
    await flushPromises()
    expect(workspace.isFileDirty(fileA)).toBe(false)
  })

  it('preserves an undo back to original content when reconciling a deferred save', async () => {
    const { wrapper, workspace } = await openFilesAndMount('a')
    const pendingWrite = createDeferred<FileWriteResult>()
    const pendingReload = createDeferred<FilePreview>()
    writeFile.mockReturnValueOnce(pendingWrite.promise)

    workspace.updateFileEditBuffer(fileA, 'A modified')
    await flushPromises()
    await wrapper.get('[data-testid="file-save"]').trigger('click')
    await flushPromises()

    workspace.updateFileEditBuffer(fileA, 'A initial')
    workspace.activateTab(`file:${fileB}`)
    await flushPromises()
    readFile.mockReturnValueOnce(pendingReload.promise)
    workspace.activateTab(`file:${fileA}`)
    await flushPromises()

    pendingWrite.resolve({ path: fileA, size: 10, revision: 'rev-a-2' })
    await flushPromises()
    pendingReload.resolve({
      kind: 'text',
      path: fileA,
      name: 'a.txt',
      size: 10,
      text: 'A modified',
      truncated: false,
      revision: 'rev-a-2'
    })
    await flushPromises()

    expect(workspace.isFileDirty(fileA)).toBe(true)
    expect(workspace.fileEditBuffers[fileA]).toEqual({
      content: 'A initial',
      savedContent: 'A modified',
      revision: 'rev-a-2'
    })
  })

  it('preserves an undo back to original content when reload returns an external V3 revision', async () => {
    const { wrapper, workspace } = await openFilesAndMount('a')
    const pendingWrite = createDeferred<FileWriteResult>()
    const pendingReload = createDeferred<FilePreview>()
    writeFile.mockReturnValueOnce(pendingWrite.promise)

    workspace.updateFileEditBuffer(fileA, 'A modified')
    await flushPromises()
    await wrapper.get('[data-testid="file-save"]').trigger('click')
    await flushPromises()

    workspace.updateFileEditBuffer(fileA, 'A initial')
    workspace.activateTab(`file:${fileB}`)
    await flushPromises()
    readFile.mockReturnValueOnce(pendingReload.promise)
    workspace.activateTab(`file:${fileA}`)
    await flushPromises()

    pendingWrite.resolve({ path: fileA, size: 10, revision: 'rev-a-2' })
    await flushPromises()
    pendingReload.resolve({
      kind: 'text',
      path: fileA,
      name: 'a.txt',
      size: 13,
      text: 'A external V3',
      truncated: false,
      revision: 'rev-a-3'
    })
    await flushPromises()

    expect(workspace.isFileDirty(fileA)).toBe(true)
    expect(workspace.fileEditBuffers[fileA]).toEqual({
      content: 'A initial',
      savedContent: 'A modified',
      revision: 'rev-a-2'
    })
  })

  it('does not let a readonly preview consume a deferred save before the editable view reloads', async () => {
    const { wrapper, workspace } = await openFilesAndMount('a')
    const pendingWrite = createDeferred<FileWriteResult>()
    const failedReload = createDeferred<FilePreview>()
    writeFile.mockReturnValueOnce(pendingWrite.promise)

    workspace.updateFileEditBuffer(fileA, 'A modified')
    await flushPromises()
    await wrapper.get('[data-testid="file-save"]').trigger('click')
    await flushPromises()

    workspace.activateTab(`file:${fileB}`)
    await flushPromises()
    readFile.mockReturnValueOnce(failedReload.promise)
    workspace.activateTab(`file:${fileA}`)
    await flushPromises()

    pendingWrite.resolve({ path: fileA, size: 10, revision: 'rev-a-2' })
    await flushPromises()
    failedReload.reject(new Error('temporary read failure'))
    await flushPromises()

    readFile.mockResolvedValueOnce({
      kind: 'text',
      path: fileA,
      name: 'a.txt',
      size: 10,
      text: 'A modified',
      truncated: false,
      revision: 'rev-a-2'
    })
    const readonlyViewer = mount(FileViewer, {
      props: { sourcePath: fileA, readonly: true },
      global: { plugins: [i18n] }
    })
    await flushPromises()
    readonlyViewer.unmount()

    readFile.mockResolvedValueOnce({
      kind: 'text',
      path: fileA,
      name: 'a.txt',
      size: 10,
      text: 'A modified',
      truncated: false,
      revision: 'rev-a-2'
    })
    wrapper.unmount()
    const remounted = mount(FileViewer, {
      global: { plugins: [i18n] }
    })
    await flushPromises()
    expect(workspace.isFileDirty(fileA)).toBe(false)
    expect(workspace.fileEditBuffers[fileA]?.revision).toBe('rev-a-2')
    remounted.unmount()
  })

  it('does not let a non-UTF-8 readonly preview drop a deferred save before editable recovery', async () => {
    const { wrapper, workspace } = await openFilesAndMount('a')
    const pendingWrite = createDeferred<FileWriteResult>()
    const failedReload = createDeferred<FilePreview>()
    writeFile.mockReturnValueOnce(pendingWrite.promise)

    workspace.updateFileEditBuffer(fileA, 'A modified')
    await flushPromises()
    await wrapper.get('[data-testid="file-save"]').trigger('click')
    await flushPromises()

    workspace.activateTab(`file:${fileB}`)
    await flushPromises()
    readFile.mockReturnValueOnce(failedReload.promise)
    workspace.activateTab(`file:${fileA}`)
    await flushPromises()

    pendingWrite.resolve({ path: fileA, size: 10, revision: 'rev-a-2' })
    await flushPromises()
    failedReload.reject(new Error('temporary read failure'))
    await flushPromises()

    readFile.mockResolvedValueOnce({
      kind: 'text',
      path: fileA,
      name: 'a.txt',
      size: 6,
      text: '\uFFFD\uFFFD 1',
      readOnlyReason: 'encoding'
    })
    const readonlyViewer = mount(FileViewer, {
      props: { sourcePath: fileA, readonly: true },
      global: { plugins: [i18n] }
    })
    await flushPromises()
    readonlyViewer.unmount()

    readFile.mockResolvedValueOnce({
      kind: 'text',
      path: fileA,
      name: 'a.txt',
      size: 10,
      text: 'A modified',
      truncated: false,
      revision: 'rev-a-2'
    })
    wrapper.unmount()
    const remounted = mount(FileViewer, {
      global: { plugins: [i18n] }
    })
    await flushPromises()
    expect(workspace.isFileDirty(fileA)).toBe(false)
    expect(workspace.fileEditBuffers[fileA]?.revision).toBe('rev-a-2')
    remounted.unmount()
  })

  it('preserves an undone edit across non-UTF-8 reload and later editable V3 recovery', async () => {
    const { wrapper, workspace } = await openFilesAndMount('a')
    const pendingWrite = createDeferred<FileWriteResult>()
    const gbkReload = createDeferred<FilePreview>()
    writeFile.mockReturnValueOnce(pendingWrite.promise)

    workspace.updateFileEditBuffer(fileA, 'A modified')
    await flushPromises()
    await wrapper.get('[data-testid="file-save"]').trigger('click')
    await flushPromises()

    workspace.updateFileEditBuffer(fileA, 'A initial')
    workspace.activateTab(`file:${fileB}`)
    await flushPromises()
    readFile.mockReturnValueOnce(gbkReload.promise)
    workspace.activateTab(`file:${fileA}`)
    await flushPromises()

    pendingWrite.resolve({ path: fileA, size: 10, revision: 'rev-a-2' })
    await flushPromises()
    gbkReload.resolve({
      kind: 'text',
      path: fileA,
      name: 'a.txt',
      size: 6,
      text: '\uFFFD\uFFFD 1',
      readOnlyReason: 'encoding'
    })
    await flushPromises()

    workspace.activateTab(`file:${fileB}`)
    await flushPromises()
    readFile.mockResolvedValueOnce({
      kind: 'text',
      path: fileA,
      name: 'a.txt',
      size: 13,
      text: 'A external V3',
      truncated: false,
      revision: 'rev-a-3'
    })
    workspace.activateTab(`file:${fileA}`)
    await flushPromises()

    expect(workspace.isFileDirty(fileA)).toBe(true)
    expect(workspace.fileEditBuffers[fileA]).toEqual({
      content: 'A initial',
      savedContent: 'A modified',
      revision: 'rev-a-2'
    })
  })

  it('preserves an undone edit when editable V3 reload arrives before an in-flight save resolves', async () => {
    const { wrapper, workspace } = await openFilesAndMount('a')
    const pendingWrite = createDeferred<FileWriteResult>()
    writeFile.mockReturnValueOnce(pendingWrite.promise)

    workspace.updateFileEditBuffer(fileA, 'A modified')
    await flushPromises()
    await wrapper.get('[data-testid="file-save"]').trigger('click')
    await flushPromises()

    workspace.updateFileEditBuffer(fileA, 'A initial')
    workspace.activateTab(`file:${fileB}`)
    await flushPromises()
    readFile.mockResolvedValueOnce({
      kind: 'text',
      path: fileA,
      name: 'a.txt',
      size: 6,
      text: '\uFFFD\uFFFD 1',
      readOnlyReason: 'encoding'
    })
    workspace.activateTab(`file:${fileA}`)
    await flushPromises()

    workspace.activateTab(`file:${fileB}`)
    await flushPromises()
    readFile.mockResolvedValueOnce({
      kind: 'text',
      path: fileA,
      name: 'a.txt',
      size: 13,
      text: 'A external V3',
      truncated: false,
      revision: 'rev-a-3'
    })
    workspace.activateTab(`file:${fileA}`)
    await flushPromises()

    pendingWrite.resolve({ path: fileA, size: 10, revision: 'rev-a-2' })
    await flushPromises()

    expect(workspace.isFileDirty(fileA)).toBe(true)
    expect(workspace.fileEditBuffers[fileA]).toEqual({
      content: 'A initial',
      savedContent: 'A modified',
      revision: 'rev-a-2'
    })
  })
})
