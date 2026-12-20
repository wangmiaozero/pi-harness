<script setup lang="ts">
import { computed, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  Plus,
  Server,
  Pencil,
  Trash2,
  Copy,
  FileJson,
  Plug,
  Download,
  Store,
  FolderOpen
} from '@lucide/vue'
import { getApi } from '@renderer/composables/useApi'
import { confirmMcp } from './confirmMcp'
import { askConfirm } from '@renderer/composables/useConfirmDialog'
import type {
  McpEntry,
  McpProbeResult,
  McpInventory,
  McpSource
} from '@shared/agent-settings/schema'
import { mcpSourceSchema } from '@shared/agent-settings/schema'
import { exportMcp } from '@shared/agent-settings/mcp-json'
import type { AppLocale } from '@shared/constants/language'
import McpEditor from './McpEditor.vue'
import Button from '@renderer/components/ui/Button.vue'
import Switch from '@renderer/components/ui/Switch.vue'
import Dialog from '@renderer/components/ui/Dialog.vue'
import McpMarket from './McpMarket.vue'
import McpScanner from './McpScanner.vue'
import type { McpScanCandidate } from '@shared/agent-settings/schema'
import { projectDisplayName } from '@shared/workspace/session-tree'
import { useSessionStore } from '@renderer/stores/sessions'
import SettingsFeedback from './SettingsFeedback.vue'
import { useSettingsAction } from './useSettingsAction'
const { t, locale } = useI18n()
const { busy, error, message, run } = useSettingsAction()
const marketOpen = ref(false),
  scanOpen = ref(false)
const sessions = useSessionStore()
const projectRoot = ref<string | undefined>(
  sessions.current?.projectRoot || sessions.current?.cwd || sessions.currentProject?.projectRoot
)
const scopeFilter = ref<'all' | 'global' | 'project'>('all')
const globalInventory = ref<McpInventory | null>(null),
  projectInventory = ref<McpInventory | null>(null)
const root = ref<string>(),
  query = ref(''),
  source = ref<McpSource | 'all'>('all')
const inventory = computed({
  get: () => (root.value ? projectInventory.value : globalInventory.value),
  set: (value) => {
    if (root.value) projectInventory.value = value
    else globalInventory.value = value
  }
})
const counts = computed(() => ({
  global: globalInventory.value?.entries.length ?? 0,
  project: projectInventory.value?.entries.length ?? 0,
  all: (globalInventory.value?.entries.length ?? 0) + (projectInventory.value?.entries.length ?? 0)
}))
const groups = computed(() =>
  [
    { scope: 'global' as const, root: undefined, inventory: globalInventory.value },
    ...(projectRoot.value
      ? [{ scope: 'project' as const, root: projectRoot.value, inventory: projectInventory.value }]
      : [])
  ]
    .filter((group) => scopeFilter.value === 'all' || scopeFilter.value === group.scope)
    .map((group) => ({
      ...group,
      entries:
        group.inventory?.entries.filter(
          (entry) =>
            (source.value === 'all' || source.value === (entry.source ?? 'unknown')) &&
            `${entry.id} ${entry.description}`.toLowerCase().includes(query.value.toLowerCase())
        ) ?? []
    }))
)
const projects = computed(() => [
  ...new Set([
    ...(projectRoot.value ? [projectRoot.value] : []),
    ...sessions.projects.map((project) => project.projectRoot)
  ])
])
const scopeLocked = computed(
  () => busy.value || !!editor.value || marketOpen.value || scanOpen.value
)
const canAdd = computed(
  () =>
    Boolean(globalInventory.value) &&
    (scopeFilter.value !== 'project' || Boolean(projectRoot.value && projectInventory.value))
)
const load = () =>
  run(async () => {
    const selectedRoot = projectRoot.value
    const [global, project] = await Promise.allSettled([
      getApi().agentSettings.mcp.list({}),
      selectedRoot ? getApi().agentSettings.mcp.list({ root: selectedRoot }) : Promise.resolve(null)
    ])
    if (global.status === 'fulfilled') globalInventory.value = global.value
    if (project.status === 'fulfilled' && selectedRoot === projectRoot.value)
      projectInventory.value = project.value
    if (global.status === 'rejected') throw global.reason
    if (project.status === 'rejected') throw project.reason
  })
function defaultRoot() {
  return scopeFilter.value === 'project' ? projectRoot.value : undefined
}
function openMarket() {
  root.value = defaultRoot()
  marketOpen.value = true
}
function openScan() {
  root.value = defaultRoot()
  scanOpen.value = true
}
async function chooseProject() {
  let selected: string | null = null
  await run(async () => {
    selected = await getApi().workspace.pickDirectory()
  })
  if (selected) projectRoot.value = selected
}
const editor = ref<{ entry?: McpEntry; copy?: McpEntry; candidate?: McpScanCandidate }>()
function importCandidate(candidate: McpScanCandidate) {
  scanOpen.value = false
  editor.value = { candidate }
}
function edit(entry?: McpEntry, entryRoot?: string, copy = false) {
  root.value = entry ? entryRoot : defaultRoot()
  editor.value = copy ? { copy: entry } : { entry }
}
function saved(result: McpInventory, selectedRoot?: string) {
  root.value = selectedRoot
  inventory.value = result
  if (!editor.value?.entry) {
    source.value = 'all'
    query.value = ''
  }
  if (scopeFilter.value !== 'all') scopeFilter.value = selectedRoot ? 'project' : 'global'
  editor.value = undefined
  error.value = ''
  message.value = t('agentSettings.saved')
}
const exporting = ref<McpEntry>()
function download() {
  if (!exporting.value) return
  const url = URL.createObjectURL(
    new Blob([exportMcp(exporting.value)], { type: 'application/json' })
  )
  const link = document.createElement('a')
  link.href = url
  link.download = 'mcp.json'
  link.click()
  URL.revokeObjectURL(url)
}
const testing = ref<string>(),
  isRemote = ref(false),
  report = ref<McpProbeResult>(),
  tested = ref('')
async function probe(entry: McpEntry, entryRoot?: string) {
  if (testing.value) return
  root.value = entryRoot
  report.value = undefined
  isRemote.value = entry.type === 'http'
  tested.value = entry.id
  const requestId = crypto.randomUUID()
  testing.value = requestId
  await run(async () => {
    report.value = await getApi().agentSettings.mcp.probe({
      requestId,
      id: entry.id,
      revision: inventory.value!.revision,
      locale: locale.value as AppLocale,
      ...(entryRoot ? { root: entryRoot } : {})
    })
  })
  testing.value = undefined
  if (!report.value) tested.value = ''
}
function cancel() {
  if (testing.value) void getApi().agentSettings.mcp.cancel({ requestId: testing.value })
  else tested.value = ''
}
onBeforeUnmount(cancel)
onDeactivated(cancel)
async function toggle(entry: McpEntry, enabled: boolean, entryRoot?: string) {
  if (
    enabled &&
    !(await confirmMcp(
      entry.override
        ? (globalInventory.value?.entries.find((e) => e.id === entry.id) ?? entry)
        : entry,
      t('mcp.enable'),
      t('mcp.risk')
    ))
  )
    return
  root.value = entryRoot
  await run(async () => {
    inventory.value = await getApi().agentSettings.mcp.toggle({
      ...(root.value ? { root: root.value } : {}),
      id: entry.id,
      revision: inventory.value!.revision,
      enabled
    })
  })
}
async function remove(entry: McpEntry, entryRoot?: string) {
  root.value = entryRoot
  if (
    !(await askConfirm({
      title: t('agentSettings.deleteTitle'),
      description: `${entry.id} — ${t('agentSettings.deleteHint')}`,
      confirmLabel: t('agentSettings.remove'),
      tone: 'danger'
    }))
  )
    return
  await run(async () => {
    inventory.value = await getApi().agentSettings.mcp.remove({
      ...(root.value ? { root: root.value } : {}),
      id: entry.id,
      revision: inventory.value!.revision
    })
  })
}
watch(projectRoot, () => {
  projectInventory.value = null
  if (root.value) root.value = projectRoot.value
  void load()
})
onMounted(load)
</script>
<template>
  <McpMarket
    v-if="marketOpen && inventory"
    :root="root"
    :inventory="inventory"
    @back="marketOpen = false"
    @installed="inventory = $event"
  />
  <div v-else class="feature-stack">
    <div class="feature-actions">
      <div
        class="flex gap-1 rounded-xl bg-[var(--bg-hover)] p-1"
        role="group"
        :aria-label="t('agentSettings.scope')"
      >
        <Button
          v-for="scope in ['all', 'global', 'project'] as const"
          :key="scope"
          size="sm"
          :variant="scopeFilter === scope ? 'primary' : 'ghost'"
          :aria-pressed="scopeFilter === scope"
          :disabled="scopeLocked"
          @click="scopeFilter = scope"
          >{{ t(`agentSettings.${scope}`) }}
          <span class="ml-1 text-xs opacity-70">{{ counts[scope] }}</span></Button
        >
      </div>
      <select
        v-if="projects.length"
        v-model="projectRoot"
        class="feature-input !w-auto max-w-xs"
        :aria-label="t('agentSettings.chooseProject')"
        :title="projectRoot"
        :disabled="scopeLocked"
      >
        <option v-for="project in projects" :key="project" :value="project">
          {{ projectDisplayName(project) }}
        </option>
      </select>
      <Button :disabled="scopeLocked" @click="chooseProject"
        ><FolderOpen class="size-3.5" />{{ t('agentSettings.chooseProject') }}</Button
      >
    </div>
    <div class="feature-actions">
      <Button :disabled="busy || !canAdd" @click="openScan"
        ><Download class="size-3.5" />{{ t('mcpMarket.scan') }}</Button
      ><Button :disabled="busy || !canAdd" @click="openMarket"
        ><Store class="size-3.5" />{{ t('mcpMarket.market') }}</Button
      >
      <select
        v-model="source"
        class="feature-input !w-auto"
        :aria-label="t('mcp.source')"
        data-testid="mcp-source"
      >
        <option value="all">{{ t('agentSettings.all') }}</option>
        <option v-for="item in mcpSourceSchema.options" :key="item" :value="item">
          {{ t(`mcp.${item}`) }}
        </option>
      </select>
      <input
        v-model="query"
        class="feature-input max-w-xs"
        :placeholder="t('agentSettings.searchItems')"
        :aria-label="t('agentSettings.searchItems')"
      /><Button variant="primary" :disabled="busy || !canAdd" @click="edit()"
        ><Plus class="size-3.5" />{{ t('mcp.add') }}</Button
      ><Button :disabled="busy" @click="load">{{ t('agentSettings.reload') }}</Button>
    </div>
    <SettingsFeedback :busy="busy" :error="error" :message="message" />
    <p
      v-if="globalInventory?.sourceWarning || projectInventory?.sourceWarning"
      class="feature-hint"
    >
      {{ t('mcp.sourceWarning') }}
    </p>
    <section
      v-for="group in groups"
      :key="group.scope"
      class="feature-stack"
      :data-testid="`mcp-scope-${group.scope}`"
    >
      <div class="flex items-center justify-between gap-3">
        <p class="feature-hint min-w-0 break-all">
          <strong class="mr-2">{{ t(`agentSettings.${group.scope}`) }}</strong><span
            class="font-mono"
            >{{ group.inventory?.path }}</span
          >
        </p>
        <span
          class="rounded-full bg-[var(--bg-hover)] px-2 py-0.5 text-xs text-[var(--text-tertiary)]"
          >{{ group.inventory?.entries.length ?? 0 }}</span
        >
      </div>
      <div
        v-for="entry in group.entries"
        :key="entry.id"
        class="feature-card flex items-center gap-4"
        :data-testid="`mcp-server-${entry.id}`"
      >
        <Server class="size-6 shrink-0 text-[var(--text-tertiary)]" :stroke-width="1.5" />
        <div class="min-w-0 flex-1">
          <h2 class="!mb-1">{{ entry.id }}</h2>
          <p class="feature-hint truncate">
            {{ entry.description || (entry.type === 'http' ? entry.url : entry.command) }}
          </p>
          <p class="feature-hint">
            {{ entry.override ? t('mcp.override') : t(`agentSettings.${entry.type}`) }} ·
            {{ t(`agentSettings.${entry.exposure}`) }} · {{ t(`mcp.${entry.source ?? 'unknown'}`) }}
          </p>
        </div>
        <div class="feature-actions">
          <Button
            v-if="!entry.override"
            size="sm"
            :disabled="busy"
            :title="t('mcp.test')"
            :aria-label="t('mcp.test') + ' ' + entry.id"
            @click="probe(entry, group.root)"
            ><Plug class="size-3.5"
          /></Button>
          <Button
            v-if="!entry.override"
            size="sm"
            :disabled="busy"
            :title="t('mcp.copy')"
            :aria-label="t('mcp.copy') + ' ' + entry.id"
            @click="edit(entry, group.root, true)"
            ><Copy class="size-3.5"
          /></Button>
          <Button
            v-if="!entry.override"
            size="sm"
            :disabled="busy"
            :title="t('mcp.export')"
            :aria-label="t('mcp.export') + ' ' + entry.id"
            @click="exporting = entry"
            ><FileJson class="size-3.5"
          /></Button>
          <Switch
            :model-value="entry.enabled"
            :label="`${t('agentSettings.enabled')} ${entry.id}`"
            :disabled="busy"
            @update:model-value="toggle(entry, $event, group.root)"
          /><Button
            size="sm"
            :disabled="busy || entry.override"
            :aria-label="`${t('agentSettings.edit')} ${entry.id}`"
            @click="edit(entry, group.root)"
            ><Pencil class="size-3.5" /></Button
          ><Button
            size="sm"
            :disabled="busy"
            :aria-label="`${t('agentSettings.remove')} ${entry.id}`"
            @click="remove(entry, group.root)"
            ><Trash2 class="size-3.5"
          /></Button>
        </div>
      </div>
      <div v-if="group.inventory && !group.entries.length" class="feature-empty">
        <Server class="mx-auto mb-3 size-8 opacity-50" />
        <p>
          {{
            t(query || source !== 'all' ? 'mcpMarket.noServerResults' : 'mcpMarket.emptyServers')
          }}
        </p>
      </div>
    </section>
    <p v-if="scopeFilter === 'project' && !projectRoot" class="feature-empty">
      {{ t('mcpMarket.chooseProjectHint') }}
    </p>
    <p class="feature-hint">{{ t('agentSettings.newSessionHint') }}</p>
    <McpScanner
      v-if="scanOpen"
      :root="root"
      :scan-root="projectRoot"
      :inventory="inventory"
      @close="scanOpen = false"
      @import="importCandidate"
    />
    <McpEditor
      v-if="editor && globalInventory"
      v-bind="editor"
      :initial-root="root"
      :project-root="projectRoot"
      :global-inventory="globalInventory"
      :project-inventory="projectInventory"
      @close="editor = undefined"
      @saved="saved"
    />
    <Dialog
      v-if="exporting"
      :open="true"
      :title="t('mcp.export')"
      @update:open="exporting = undefined"
    >
      <div class="agent-settings feature-stack">
        <p class="feature-hint">{{ t('mcp.redacted') }}</p>
        <textarea
          class="feature-textarea !min-h-60 font-mono"
          aria-label="JSON"
          readonly
          :value="exportMcp(exporting)"
        />
        <Button @click="download"><Download class="size-4" />{{ t('mcp.export') }}</Button>
      </div>
    </Dialog>
    <Dialog
      v-if="tested"
      :open="true"
      :title="t('mcp.test') + ' · ' + tested"
      @update:open="cancel"
    >
      <div class="agent-settings feature-stack">
        <p v-if="testing" role="status">{{ t('mcp.test') }}…</p>
        <template v-else-if="report">
          <p class="feature-hint">{{ report.elapsedMs }} ms</p>
          <template v-if="report.ok">
            <p>
              MCP {{ report.protocol }}
              <span v-if="isRemote">
                · {{ t(report.authenticated ? 'mcp.accepted' : 'mcp.connected') }}</span
              >
            </p>
            <h3>{{ t('mcp.tools') }} · {{ report.count }}</h3>
            <ul class="max-h-72 overflow-auto break-all font-mono text-xs">
              <li v-for="(name, index) in report.tools" :key="index">{{ name }}</li>
            </ul>
            <p v-if="report.count > report.tools.length" class="feature-hint">
              {{ report.tools.length }} / {{ report.count }}
            </p>
          </template>
          <p v-else role="alert" class="feature-error">{{ t(`mcp.${report.reason}`) }}</p>
        </template>
        <Button @click="cancel">{{ t(testing ? 'agentSettings.cancel' : 'common.close') }}</Button>
      </div>
    </Dialog>
  </div>
</template>
