<script lang="ts">
import type { useWorkspaceStore as useWorkspaceStoreType } from '@renderer/stores/workspace'

interface DeferredSavedState {
  expectedRevision: string
  content: string
  resultRevision: string
}

interface FileReadState {
  readSeq: Map<string, number>
  completedSeq: Map<string, number>
  nonEditable: Set<string>
  pendingSaved: Map<string, DeferredSavedState>
  inFlightSaves: Set<string>
}

const fileReadStates = new WeakMap<ReturnType<typeof useWorkspaceStoreType>, FileReadState>()

function getFileReadState(store: ReturnType<typeof useWorkspaceStoreType>): FileReadState {
  let state = fileReadStates.get(store)
  if (!state) {
    state = {
      readSeq: new Map(),
      completedSeq: new Map(),
      nonEditable: new Set(),
      pendingSaved: new Map(),
      inFlightSaves: new Set()
    }
    fileReadStates.set(store, state)
  }
  return state
}
</script>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'
import { EditorView, basicSetup } from 'codemirror'
import { EditorState, type Extension } from '@codemirror/state'
import { keymap } from '@codemirror/view'
import { LanguageDescription } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { CircleAlert, File, LoaderCircle, Save } from '@lucide/vue'
import { graphiteEditorTheme, graphiteSyntaxHighlighting } from '@renderer/styles/codemirror'
import { useWorkspaceStore } from '@renderer/stores/workspace'
import { callApi, getApi, getErrorPayload } from '@renderer/composables/useApi'
import { askConfirm } from '@renderer/composables/useConfirmDialog'
import { formatBytes } from '@renderer/utils/format'
import type { FilePreview } from '@shared/types/workspace'
import { isPathWithinProjectRoots } from '@shared/workspace/project-identity'
import Button from '@renderer/components/ui/Button.vue'
import EmptyState from '@renderer/components/ui/EmptyState.vue'

const { t } = useI18n()
const props = defineProps<{ sourcePath?: string; sourceLine?: number; readonly?: boolean }>()
const workspace = useWorkspaceStore()
const preview = ref<FilePreview | null>(null)
const loading = ref(false)
const savingPaths = ref<Set<string>>(new Set())
const loadError = ref<string | null>(null)
const host = ref<HTMLElement | null>(null)
const objectUrl = ref<string | null>(null)
const detectedLanguage = ref<string | null>(null)
let view: EditorView | null = null
let disposed = false
let loadVersion = 0
let editorVersion = 0

const filePath = computed(() => props.sourcePath ?? workspace.activeFileTab?.filePath ?? null)
const saving = computed(() => Boolean(filePath.value && savingPaths.value.has(filePath.value)))
const editBuffer = computed(() => {
  if (props.readonly) return undefined
  const path = filePath.value
  return path ? workspace.fileEditBuffers[path] : undefined
})
const currentText = computed(() => {
  if (editable.value && editBuffer.value) return editBuffer.value.content
  return preview.value?.kind === 'text' ? (preview.value.text ?? '') : ''
})
const dirty = computed(() => workspace.isFileDirty(filePath.value))
const previewEditable = computed(
  () =>
    !props.readonly &&
    preview.value?.kind === 'text' &&
    !preview.value.truncated &&
    Boolean(preview.value.revision) &&
    !preview.value.readOnlyReason &&
    !workspace.isPathReadonly(filePath.value)
)
const editable = computed(() => previewEditable.value && Boolean(editBuffer.value))
const preservedDraft = computed(
  () =>
    !props.readonly &&
    preview.value?.kind === 'text' &&
    preview.value.readOnlyReason === 'encoding' &&
    dirty.value
)
const lineCount = computed(() => (currentText.value.match(/\n/g)?.length ?? 0) + 1)
const displayPath = computed(() => {
  const file = preview.value
  if (!file) return ''
  const normalizedPath = file.path.replace(/\\/g, '/')
  const normalizedRoot = workspace
    .folderForPath(file.path)
    ?.resolvedPath?.replace(/\\/g, '/')
    .replace(/\/+$/, '')
  if (normalizedRoot && normalizedPath.startsWith(`${normalizedRoot}/`)) {
    const folderName = workspace.folderForPath(file.path)?.name
    const relative = normalizedPath.slice(normalizedRoot.length + 1)
    return folderName ? `${folderName}/${relative}` : relative
  }
  return workspace.displayFilePath(file.path)
})

const fileEditorTheme = EditorView.theme({
  '.cm-content': { padding: '12px 0', minHeight: '100%' },
  '.cm-line': { paddingLeft: '14px', paddingRight: '24px' },
  '.cm-gutters': { paddingTop: '12px' },
  '.cm-lineNumbers .cm-gutterElement': { minWidth: '44px' }
})

watch(
  [filePath, () => workspace.contentRevision],
  async ([path], [previousPath]) => {
    if (
      path &&
      path === previousPath &&
      workspace.changedPaths &&
      !isPathWithinProjectRoots(path, workspace.changedPaths)
    )
      return
    const version = ++loadVersion
    if (!path || path !== previousPath || !preview.value) {
      preview.value = null
      detectedLanguage.value = null
      loading.value = Boolean(path)
    }
    loadError.value = null
    if (!path) return

    const readState = getFileReadState(workspace)
    const seq = (readState.readSeq.get(path) ?? 0) + 1
    readState.readSeq.set(path, seq)

    try {
      const next = await callApi(() => getApi().files.read(path))
      let deferredSaved: DeferredSavedState | undefined
      if (seq === readState.readSeq.get(path)) {
        readState.completedSeq.set(path, seq)
        const nonEditable =
          next.kind !== 'text' ||
          Boolean(next.truncated) ||
          Boolean(next.readOnlyReason) ||
          !next.revision
        if (nonEditable) {
          readState.nonEditable.add(path)
          if (next.path !== path) readState.nonEditable.add(next.path)
          if (!props.readonly) {
            const deferred = readState.pendingSaved.get(path) ?? readState.pendingSaved.get(next.path)
            readState.pendingSaved.delete(path)
            if (next.path !== path) readState.pendingSaved.delete(next.path)
            const pendingBuffer = workspace.fileEditBuffers[next.path]
            if (
              deferred &&
              pendingBuffer?.revision === deferred.expectedRevision &&
              pendingBuffer.content !== deferred.content
            ) {
              // Keep the undone edit marked dirty even across a non-UTF-8 reload.
              workspace.markFileSaved(next.path, deferred.content, deferred.resultRevision)
            }
          }
        } else {
          readState.nonEditable.delete(path)
          if (next.path !== path) readState.nonEditable.delete(next.path)
          if (!props.readonly) {
            deferredSaved = readState.pendingSaved.get(path) ?? readState.pendingSaved.get(next.path)
            readState.pendingSaved.delete(path)
            if (next.path !== path) readState.pendingSaved.delete(next.path)
          }
        }
      }
      const pendingBuffer = workspace.fileEditBuffers[next.path]
      if (
        !props.readonly &&
        deferredSaved &&
        next.kind === 'text' &&
        pendingBuffer?.revision === deferredSaved.expectedRevision &&
        (next.revision === deferredSaved.resultRevision ||
          pendingBuffer.content !== deferredSaved.content)
      ) {
        // Reconcile before ensureFileEditBuffer so an undo back to savedContent stays dirty even if disk moved to V3.
        workspace.markFileSaved(next.path, deferredSaved.content, deferredSaved.resultRevision)
      }
      if (version !== loadVersion) return
      const current = preview.value
      const buffer = workspace.fileEditBuffers[next.path]
      // A watcher read is not a new editing session. Keep the selection, undo
      // history and conflict dialog while the same editable draft owns the view.
      if (
        current?.kind === 'text' &&
        current.path === next.path &&
        next.kind === 'text' &&
        next.revision &&
        !next.truncated &&
        !next.readOnlyReason
      ) {
        if (
          props.readonly &&
          current.revision === next.revision &&
          !current.readOnlyReason &&
          !current.truncated
        )
          return
        if (
          editable.value &&
          buffer &&
          (buffer.revision === next.revision || dirty.value || readState.inFlightSaves.has(path))
        ) {
          if (buffer.revision === next.revision) {
            current.revision = next.revision
            current.text = next.text
            current.size = next.size
          }
          return
        }
      }
      if (
        !props.readonly &&
        next.kind === 'text' &&
        !next.truncated &&
        next.revision &&
        !next.readOnlyReason &&
        !(readState.inFlightSaves.has(next.path) && workspace.fileEditBuffers[next.path])
      ) {
        workspace.ensureFileEditBuffer(next.path, next.text ?? '', next.revision)
      }
      preview.value = next
    } catch (error) {
      if (version !== loadVersion) return
      preview.value = null
      loadError.value = getErrorMessage(error)
    } finally {
      if (version === loadVersion) loading.value = false
    }
  },
  { immediate: true }
)

watch(
  preview,
  async (next) => {
    const version = ++editorVersion
    destroyEditor()
    revokeObjectUrl()
    if (!next) return

    if (next.base64 && next.mime) {
      objectUrl.value = createObjectUrl(next.base64, next.mime)
    }

    if (next.kind !== 'text') return

    const language = await loadLanguage(next.name)
    if (version !== editorVersion || preview.value !== next) return
    detectedLanguage.value = language.label

    await nextTick()
    if (version !== editorVersion || preview.value !== next || !host.value) return

    const canEdit =
      !props.readonly &&
      next.kind === 'text' &&
      !next.truncated &&
      Boolean(next.revision) &&
      !next.readOnlyReason &&
      !workspace.isPathReadonly(filePath.value) &&
      Boolean(workspace.fileEditBuffers[next.path])
    view = new EditorView({
      parent: host.value,
      state: EditorState.create({
        doc:
          (canEdit ? workspace.fileEditBuffers[next.path]?.content : undefined) ?? next.text ?? '',
        extensions: [
          basicSetup,
          language.extension,
          graphiteEditorTheme,
          graphiteSyntaxHighlighting,
          fileEditorTheme,
          EditorState.readOnly.of(!canEdit),
          EditorState.tabSize.of(2),
          EditorView.editable.of(canEdit),
          keymap.of([
            {
              key: 'Mod-s',
              preventDefault: true,
              run: () => {
                if (canEdit) void saveFile()
                return true
              }
            }
          ]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged && canEdit) {
              workspace.updateFileEditBuffer(next.path, update.state.doc.toString())
            }
          }),
          EditorView.contentAttributes.of({
            'aria-label': `${next.name} ${canEdit ? t('workspace.fileEditor') : t('workspace.filePreview')}`,
            spellcheck: 'false'
          })
        ]
      })
    })
    jumpToSourceLine()
  },
  { flush: 'post' }
)

watch([() => props.sourceLine, () => workspace.fileOpenTarget], jumpToSourceLine, { flush: 'post' })

function jumpToSourceLine(): void {
  const target = workspace.fileOpenTarget
  const lineNumber =
    props.sourceLine ??
    (!props.sourcePath && target?.path === filePath.value ? target?.line : undefined)
  if (!view || !lineNumber || lineNumber > view.state.doc.lines) return
  const line = view.state.doc.line(lineNumber)
  view.dispatch({
    selection: { anchor: line.from },
    effects: EditorView.scrollIntoView(line.from, { y: 'center' })
  })
}

async function loadLanguage(fileName: string): Promise<{ extension: Extension; label: string }> {
  const description = LanguageDescription.matchFilename(languages, fileName)
  if (!description) return { extension: [], label: t('workspace.filePlainText') }
  try {
    return { extension: await description.load(), label: description.name }
  } catch {
    return { extension: [], label: description.name }
  }
}

function setSavingPath(path: string, active: boolean) {
  const next = new Set(savingPaths.value)
  if (active) next.add(path)
  else next.delete(path)
  savingPaths.value = next
}

interface SaveSnapshot {
  path: string
  content: string
  revision: string
  previewRevision: string
  preview: FilePreview
}

function isSnapshotCurrentAndEditable(snapshot: SaveSnapshot): boolean {
  return (
    !disposed &&
    !props.readonly &&
    filePath.value === snapshot.path &&
    preview.value === snapshot.preview &&
    preview.value.kind === 'text' &&
    preview.value.path === snapshot.path &&
    preview.value.revision === snapshot.previewRevision &&
    !preview.value.truncated &&
    !preview.value.readOnlyReason &&
    !workspace.isPathReadonly(snapshot.path) &&
    workspace.fileEditBuffers[snapshot.path]?.revision === snapshot.revision
  )
}

async function saveFile() {
  if (props.readonly || disposed || !editable.value) return
  const path = filePath.value
  const currentPreview = preview.value
  const buffer = path ? workspace.fileEditBuffers[path] : undefined
  if (
    !path ||
    !currentPreview ||
    currentPreview.kind !== 'text' ||
    !currentPreview.revision ||
    currentPreview.truncated ||
    currentPreview.readOnlyReason ||
    !buffer ||
    !workspace.isFileDirty(path) ||
    savingPaths.value.has(path)
  ) {
    return
  }

  const snapshot: SaveSnapshot = {
    path,
    content: buffer.content,
    revision: buffer.revision,
    previewRevision: currentPreview.revision,
    preview: currentPreview
  }
  setSavingPath(snapshot.path, true)
  const readState = getFileReadState(workspace)
  readState.inFlightSaves.add(snapshot.path)
  try {
    await writeSnapshot(snapshot)
  } finally {
    readState.inFlightSaves.delete(snapshot.path)
    setSavingPath(snapshot.path, false)
  }
}

async function writeSnapshot(snapshot: SaveSnapshot, confirmedRevision?: string): Promise<void> {
  try {
    // Main must still reject a third version arriving between confirmation and write.
    const result = await callApi(() =>
      getApi().files.write(
        snapshot.path,
        snapshot.content,
        confirmedRevision ?? snapshot.revision,
        false
      )
    )
    const readState = getFileReadState(workspace)
    const hasPendingReload =
      (readState.completedSeq.get(snapshot.path) ?? 0) <
      (readState.readSeq.get(snapshot.path) ?? 0)
    const isNonEditable = readState.nonEditable.has(snapshot.path)
    const currentBuffer = workspace.fileEditBuffers[snapshot.path]
    const hasUndoneEdit =
      currentBuffer?.revision === snapshot.revision && currentBuffer.content !== snapshot.content
    if (
      !isNonEditable &&
      hasPendingReload &&
      !hasUndoneEdit &&
      currentBuffer?.revision === snapshot.revision
    ) {
      readState.pendingSaved.set(snapshot.path, {
        expectedRevision: snapshot.revision,
        content: snapshot.content,
        resultRevision: result.revision
      })
    }
    const reloadedReadOnly = isNonEditable || hasPendingReload
    if ((!reloadedReadOnly || hasUndoneEdit) && currentBuffer?.revision === snapshot.revision) {
      readState.pendingSaved.delete(snapshot.path)
      workspace.markFileSaved(snapshot.path, snapshot.content, result.revision)
    }
    if (
      !disposed &&
      !props.readonly &&
      !reloadedReadOnly &&
      preview.value === snapshot.preview &&
      preview.value.kind === 'text' &&
      preview.value.path === snapshot.path &&
      preview.value.revision === snapshot.previewRevision &&
      !preview.value.truncated &&
      !preview.value.readOnlyReason &&
      !workspace.isPathReadonly(snapshot.path)
    ) {
      preview.value.size = result.size
      preview.value.text = snapshot.content
      preview.value.revision = result.revision
    }
    if (disposed || reloadedReadOnly) return
    toast.success(t('workspace.fileSaved'))
    void workspace.loadGit()
  } catch (error) {
    if (disposed) return
    const payload = getErrorPayload(error)
    if (payload.code === 'FILE_CONFLICT' && !confirmedRevision) {
      if (!isSnapshotCurrentAndEditable(snapshot)) {
        toast.error(payload.message || t('workspace.fileSaveFailed'))
        return
      }
      const confirmed = await askConfirm({
        title: t('workspace.fileConflictTitle'),
        description: t('workspace.fileConflictConfirm'),
        confirmLabel: t('workspace.fileConflictOverwrite'),
        tone: 'danger'
      })
      if (!confirmed || !isSnapshotCurrentAndEditable(snapshot)) {
        return
      }
      const details = payload.details as { currentRevision?: unknown } | undefined
      const conflictRevision =
        typeof details?.currentRevision === 'string' ? details.currentRevision : null
      let latest: FilePreview
      try {
        latest = await callApi(() => getApi().files.read(snapshot.path))
      } catch (readError) {
        if (disposed || !isSnapshotCurrentAndEditable(snapshot)) return
        toast.error(
          getErrorPayload(readError).message || payload.message || t('workspace.fileSaveFailed')
        )
        return
      }
      if (!isSnapshotCurrentAndEditable(snapshot)) {
        return
      }
      if (
        latest.kind !== 'text' ||
        latest.truncated ||
        latest.readOnlyReason ||
        !latest.revision ||
        (conflictRevision && latest.revision !== conflictRevision)
      ) {
        toast.error(payload.message || t('workspace.fileSaveFailed'))
        return
      }
      await writeSnapshot(snapshot, latest.revision)
      return
    }
    toast.error(payload.message || t('workspace.fileSaveFailed'))
  }
}

function createObjectUrl(base64: string, mime: string): string {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return URL.createObjectURL(new Blob([bytes], { type: mime }))
}

function getErrorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message: unknown }).message)
  }
  return String(error)
}

function destroyEditor() {
  view?.destroy()
  view = null
}

function revokeObjectUrl() {
  if (objectUrl.value) URL.revokeObjectURL(objectUrl.value)
  objectUrl.value = null
}

onBeforeUnmount(() => {
  disposed = true
  loadVersion++
  editorVersion++
  destroyEditor()
  revokeObjectUrl()
})
</script>

<template>
  <div class="file-viewer flex h-full min-h-0 flex-col overflow-hidden bg-[var(--bg-workspace)]">
    <header
      v-if="preview"
      class="flex h-8 shrink-0 items-center justify-between gap-4 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3"
    >
      <div class="flex min-w-0 items-center gap-2">
        <File class="size-3.5 shrink-0 text-[var(--text-tertiary)]" :stroke-width="1.75" />
        <span
          class="truncate font-mono text-[11.5px] text-[var(--text-secondary)]"
          :title="preview.path"
        >
          {{ displayPath }}
        </span>
        <span
          v-if="dirty"
          class="size-1.5 shrink-0 rounded-full bg-[var(--warning)]"
          :title="$t('workspace.fileUnsaved')"
        />
      </div>
      <div class="flex shrink-0 items-center gap-2 text-[10.5px] text-[var(--text-tertiary)]">
        <span v-if="detectedLanguage" class="uppercase">{{ detectedLanguage }}</span>
        <span v-if="preview.kind === 'text'">
          {{ $t('workspace.fileLines', { count: lineCount }) }}
        </span>
        <span>{{ formatBytes(preview.size) }}</span>
        <span v-if="preview.truncated" class="text-[var(--warning)]">
          {{ $t('workspace.fileReadOnlyTruncated') }}
        </span>
        <span
          v-else-if="preview.readOnlyReason === 'encoding'"
          data-testid="file-readonly-encoding"
          class="text-[var(--warning)]"
        >
          {{ $t('workspace.fileReadOnlyEncoding') }}
        </span>
        <Button
          v-if="editable"
          variant="secondary"
          size="sm"
          :disabled="!dirty"
          :loading="saving"
          data-testid="file-save"
          @click="saveFile()"
        >
          <Save class="size-3" :stroke-width="1.75" />
          {{ $t('common.save') }}
        </Button>
      </div>
    </header>

    <div
      v-if="preservedDraft"
      data-testid="file-readonly-draft-preserved"
      class="flex shrink-0 items-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-[11px] text-[var(--warning)]"
    >
      <CircleAlert class="size-3.5 shrink-0" :stroke-width="1.75" />
      <span>{{ $t('workspace.fileReadOnlyDraftPreserved') }}</span>
    </div>

    <div class="min-h-0 flex-1 overflow-hidden">
      <EmptyState v-if="loading" :title="$t('common.loading')" :icon="LoaderCircle" />
      <EmptyState
        v-else-if="loadError"
        :title="$t('workspace.fileLoadFailed')"
        :description="loadError"
        :icon="CircleAlert"
      />
      <EmptyState v-else-if="!preview" :title="$t('workspace.noFile')" :icon="File" />
      <div
        v-else-if="preview.kind === 'text'"
        ref="host"
        data-testid="file-code-view"
        class="h-full min-h-0 overflow-hidden"
      />
      <div
        v-else-if="preview.kind === 'image' && objectUrl"
        data-testid="file-image-preview"
        class="flex h-full items-center justify-center overflow-auto p-5"
      >
        <img
          :src="objectUrl"
          :alt="preview.name"
          class="max-h-full max-w-full object-contain"
          decoding="async"
        />
      </div>
      <div v-else-if="preview.kind === 'audio' && objectUrl" class="p-5">
        <audio :src="objectUrl" controls class="w-full" />
      </div>
      <iframe
        v-else-if="preview.kind === 'pdf' && objectUrl"
        :src="objectUrl"
        class="h-full w-full border-0"
        title="PDF"
      />
      <pre
        v-else-if="preview.kind === 'docx'"
        class="h-full overflow-auto whitespace-pre-wrap p-5 text-[13px] text-[var(--text-secondary)]"
        v-text="preview.text"
      />
      <EmptyState v-else :title="$t('workspace.binaryFile')" :icon="File" />
    </div>
  </div>
</template>
