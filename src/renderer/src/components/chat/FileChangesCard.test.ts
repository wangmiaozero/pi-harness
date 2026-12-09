import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import FileChangesCard from './FileChangesCard.vue'
import type { MessageFileChanges } from './message-file-changes'
import { useWorkspaceStore } from '@renderer/stores/workspace'
import { i18n } from '@renderer/i18n'

const systemApi = vi.hoisted(() => ({ showItem: vi.fn(async (_path: string) => undefined) }))

vi.mock('@renderer/composables/useApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@renderer/composables/useApi')>()),
  getApi: () => ({ system: systemApi }) as never
}))

const changes: MessageFileChanges = {
  runId: 'run-1',
  status: 'verified',
  additions: 9,
  deletions: 2,
  files: [
    file('one', 'src/one.ts', 4, 1),
    file('two', 'src/two.ts', 3, 1),
    file('three', 'src/three.ts', 2, 0),
    file('four', 'src/four.ts', 0, 0)
  ]
}

describe('FileChangesCard', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('expands overflow files and opens a saved diff preview', async () => {
    const wrapper = mount(FileChangesCard, {
      props: { changes },
      global: { plugins: [i18n] }
    })

    expect(wrapper.findAll('[data-testid^="message-file-change-"]')).toHaveLength(3)
    await wrapper.get('[data-testid="message-file-changes-expand"]').trigger('click')
    expect(wrapper.findAll('[data-testid^="message-file-change-"]')).toHaveLength(4)

    await wrapper.get('[data-testid="message-file-change-one"]').trigger('click')
    const workspace = useWorkspaceStore()
    expect(workspace.filePanelOpen).toBe(true)
    expect(workspace.changePreview).toMatchObject({
      runId: 'run-1',
      selectedPath: '/repo/src/one.ts',
      files: changes.files
    })
    expect(workspace.activeTab).toBeNull()
  })

  it('reveals the containing folder from the row action', async () => {
    systemApi.showItem.mockClear()
    const wrapper = mount(FileChangesCard, {
      props: { changes },
      global: { plugins: [i18n] }
    })

    await wrapper.get('[data-testid="message-file-folder-one"]').trigger('click')
    expect(systemApi.showItem).toHaveBeenCalledWith('/repo/src/one.ts')
  })

  it('shows a verification failure instead of a fabricated file list', () => {
    const wrapper = mount(FileChangesCard, {
      props: {
        changes: {
          runId: 'run-2',
          status: 'missing-evidence',
          additions: 0,
          deletions: 0,
          files: []
        }
      },
      global: { plugins: [i18n] }
    })

    expect(wrapper.get('[data-testid="message-file-changes-missing"]')).toBeTruthy()
    expect(wrapper.find('[data-testid^="message-file-change-"]').exists()).toBe(false)
  })
})

function file(id: string, displayPath: string, additions: number, deletions: number) {
  return {
    artifactId: id,
    name: displayPath.split('/').at(-1)!,
    path: `/repo/${displayPath}`,
    displayPath,
    additions,
    deletions,
    patch: '@@ -1 +1 @@\n-old\n+new',
    patchTruncated: false
  }
}
