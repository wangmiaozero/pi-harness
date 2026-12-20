<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { getApi } from '@renderer/composables/useApi'
import { confirmMcp } from './confirmMcp'
import { askConfirm } from '@renderer/composables/useConfirmDialog'
import {
  mcpDefinition,
  type McpDefinition,
  type McpEntry,
  type McpInventory,
  type McpScanCandidate
} from '@shared/agent-settings/schema'
import {
  editableMcp,
  McpJsonError,
  mcpJson,
  namespace,
  parseMcpJson,
  parseMcpObject
} from '@shared/agent-settings/mcp-json'
import Button from '@renderer/components/ui/Button.vue'
import Switch from '@renderer/components/ui/Switch.vue'
import Dialog from '@renderer/components/ui/Dialog.vue'
import { useSettingsAction } from './useSettingsAction'

const props = defineProps<{
  entry?: McpEntry
  copy?: McpEntry
  candidate?: McpScanCandidate
  projectRoot?: string
  initialRoot?: string
  globalInventory: McpInventory
  projectInventory: McpInventory | null
}>()
const emit = defineEmits<{ close: []; saved: [inventory: McpInventory, root?: string] }>()
const { t } = useI18n()
const { busy, error, run } = useSettingsAction()
const root = ref(props.initialRoot)
const inventory = computed(() => (root.value ? props.projectInventory : props.globalInventory))
const editing = Boolean(props.entry)
const jsonMode = ref(false),
  raw = ref(''),
  formError = ref(''),
  active = ref(0),
  preview = ref(false)
const importing = ref(false)
function existing(id: string) {
  return inventory.value?.entries.find((e) => namespace(e.id) === namespace(id))
}
function draft(server?: McpDefinition) {
  const {
    id = '',
    type = 'stdio',
    description = '',
    command = '',
    url = '',
    args = [],
    env = {},
    headers = {},
    enabled = false,
    exposure = 'codemode',
    auth,
    oauth,
    cwd,
    protocol,
    timeout,
    toolExposure
  } = server ?? {}
  return {
    id,
    type,
    description,
    command,
    url,
    exposure,
    enabled,
    args: args.join('\n'),
    emptyArgument: args.length === 1 && args[0] === '',
    env: JSON.stringify(env, null, 2),
    headers: JSON.stringify(headers, null, 2),
    auth: JSON.stringify({ auth, oauth }, null, 2),
    advanced: JSON.stringify({ cwd, protocol, timeout, toolExposure }, null, 2),
    selected: !existing(id),
    replace: false
  }
}
const original = props.entry ?? props.copy
const drafts = ref([draft(original ? editableMcp(original) : props.candidate?.template)])
const form = computed(() => drafts.value[active.value])
if (props.copy) {
  form.value.id = props.copy.id + '-copy'
  form.value.enabled = false
}
const selected = computed(() => drafts.value.filter((d) => d.selected))
watch(root, () => {
  for (const d of drafts.value) {
    d.selected = !existing(d.id)
    d.replace = false
  }
})
type Draft = ReturnType<typeof draft>
function read(d: Draft) {
  const options = (value: string, allowed: string[]) => {
    const extra = parseMcpObject(value)
    if (Object.keys(extra).some((k) => !allowed.includes(k))) throw new McpJsonError('unsupported')
    return extra
  }
  const fields = {
    ...options(d.advanced, [
      'protocol',
      'timeout',
      'toolExposure',
      ...(d.type === 'stdio' ? ['cwd'] : [])
    ]),
    id: d.id,
    type: d.type,
    description: d.description,
    enabled: d.enabled,
    exposure: d.exposure,
    ...(d.type === 'stdio'
      ? {
          command: d.command,
          args: d.args || d.emptyArgument ? d.args.split('\n') : [],
          env: parseMcpObject(d.env)
        }
      : { url: d.url, headers: parseMcpObject(d.headers), ...options(d.auth, ['auth', 'oauth']) })
  }
  if (!editing && /\[redacted\]|••••/.test(JSON.stringify(fields)))
    throw new Error(t('mcpMarket.credentialsHint'))
  const result = mcpDefinition.safeParse(fields)
  if (!result.success)
    throw new McpJsonError('fields', String(result.error.issues[0].path[0] ?? ''))
  if (root.value && result.data.auth) throw new McpJsonError('fields', 'auth')
  return result.data
}
function report(e: unknown) {
  formError.value =
    e instanceof McpJsonError
      ? t(`mcp.${e.kind}`) + (e.field ? ' · ' + e.field : '')
      : t('mcpMarket.credentialsHint')
}
const jsonExample = JSON.stringify({ mcpServers: { docs: { url: 'https://example.com/mcp' } } })
function invalidatePreview() {
  preview.value = false
  formError.value = ''
}
function rename(item: Draft) {
  item.replace = false
  item.selected = !existing(item.id)
  if (jsonMode.value) {
    try {
      raw.value = mcpJson(drafts.value.map(read))
    } catch {
      /* allow an incomplete ID while typing */
    }
  }
}
function selectDraft(index: number) {
  active.value = index
  jsonMode.value = false
}
function showJson() {
  if (jsonMode.value) return
  try {
    const empty =
      drafts.value.length === 1 && JSON.stringify(form.value) === JSON.stringify(draft())
    raw.value = empty ? '' : mcpJson(drafts.value.map(read))
    jsonMode.value = true
    preview.value = Boolean(raw.value)
    formError.value = ''
  } catch (e) {
    report(e)
  }
}
function parse() {
  try {
    const servers = parseMcpJson(raw.value)
    if (editing && (servers.length !== 1 || servers[0].id !== props.entry?.id))
      throw new McpJsonError('fields', 'id')
    drafts.value = servers.map((server) => draft({ ...server, enabled: editing && server.enabled }))
    if (!editing) raw.value = mcpJson(servers.map((server) => ({ ...server, enabled: false })))
    importing.value = !editing
    preview.value = true
    active.value = 0
    formError.value = ''
    return true
  } catch (e) {
    report(e)
    return false
  }
}
function showForm() {
  if (!jsonMode.value) return
  if (!raw.value.trim() || preview.value || parse()) jsonMode.value = false
}
async function save() {
  formError.value = ''
  if (jsonMode.value && !preview.value) {
    parse()
    return
  }
  const batch = importing.value
  const current = inventory.value
  if (!current) return
  const scope = { ...(root.value ? { root: root.value } : {}), revision: current.revision }
  const api = getApi().agentSettings.mcp
  let rows
  try {
    rows = (batch ? selected.value : [form.value]).map((d) => ({
      server: read(d),
      replace: d.replace
    }))
    if (
      !rows.length ||
      new Set(rows.map(({ server }) => namespace(server.id))).size !== rows.length
    )
      throw new McpJsonError('duplicate')
    for (const { server, replace } of rows) {
      const match = existing(server.id)
      if (!editing && match && !(batch && replace && match.id === server.id))
        throw new McpJsonError('duplicate')
    }
  } catch (e) {
    report(e)
    return
  }
  const overwrite = rows.filter((r) => r.replace).map((r) => r.server.id)
  if (
    overwrite.length &&
    !(await askConfirm({
      title: t('mcp.replace'),
      description: t('mcp.overwrite') + ' ' + overwrite.join(', '),
      confirmLabel: t('mcp.replace')
    }))
  )
    return
  const first = rows[0].server
  if (!batch && first.enabled && !(await confirmMcp(first, t('mcp.enable'), t('mcp.risk')))) return
  await run(async () => {
    const saved = batch
      ? await api.import({
          ...scope,
          entries: rows.map(({ server, replace }) => ({
            server: { ...server, enabled: false },
            replace
          }))
        })
      : await api.save({
          ...scope,
          ...first,
          ...(editing ? { edit: true } : {}),
          ...(props.candidate ? { scanKey: props.candidate.key } : {})
        })
    emit('saved', saved, root.value)
  })
}
</script>
<template>
  <Dialog
    :open="true"
    :title="t(editing ? 'agentSettings.editServer' : 'mcp.add')"
    large
    @update:open="!busy && emit('close')"
  >
    <div class="agent-settings">
      <form class="feature-stack" @submit.prevent="save">
        <fieldset :disabled="busy" class="feature-stack min-w-0">
          <div class="feature-actions">
            <Button
              size="sm"
              :variant="jsonMode ? 'secondary' : 'primary'"
              :aria-pressed="!jsonMode"
              @click="showForm"
              >{{ t('mcp.visual') }}</Button
            >
            <Button
              size="sm"
              :variant="jsonMode ? 'primary' : 'secondary'"
              :aria-pressed="jsonMode"
              @click="showJson"
              >JSON</Button
            >
          </div>
          <label class="feature-field"
            >{{ t('agentSettings.scope') }}
            <select v-model="root" class="feature-input" :disabled="editing">
              <option :value="undefined">{{ t('agentSettings.global') }}</option>
              <option v-if="projectRoot" :value="projectRoot" :disabled="!projectInventory">
                {{ t('agentSettings.project') }} · {{ projectRoot }}
              </option>
            </select>
          </label>
          <p v-if="candidate?.blocked" class="feature-hint">
            {{ t('mcpMarket.credentialsHint') }} {{ t('mcp.unsupported') }}
          </p>
          <p v-if="!editing" class="feature-hint">{{ t('mcp.disabled') }}</p>
          <template v-if="jsonMode">
            <textarea
              v-model="raw"
              class="feature-textarea !min-h-52 font-mono"
              data-testid="mcp-json"
              aria-label="JSON"
              spellcheck="false"
              maxlength="1048576"
              :placeholder="jsonExample"
              @input="invalidatePreview"
            />
            <Button v-if="!preview" @click="parse">{{ t('mcp.preview') }}</Button>
          </template>
          <div
            v-if="importing && (!jsonMode || preview)"
            class="feature-stack"
            data-testid="mcp-preview"
          >
            <div
              v-for="(item, index) in drafts"
              :key="index"
              class="rounded-lg bg-[var(--bg-base)] p-3"
            >
              <div class="feature-actions">
                <input
                  v-model="item.selected"
                  class="mcp-checkbox"
                  type="checkbox"
                  :aria-label="item.id"
                />
                <input
                  v-model="item.id"
                  class="feature-input max-w-52"
                  maxlength="128"
                  :aria-label="t('agentSettings.name')"
                  @input="rename(item)"
                />
                <span>{{ item.type }}</span>
                <Button
                  size="sm"
                  :variant="!jsonMode && index === active ? 'primary' : 'secondary'"
                  @click="selectDraft(index)"
                  >{{ t('agentSettings.edit') }}</Button
                >
                <label v-if="existing(item.id)" class="inline-flex items-center gap-1.5 text-xs">
                  <input
                    v-if="existing(item.id)?.id === item.id"
                    v-model="item.replace"
                    class="mcp-checkbox"
                    type="checkbox"
                    @change="item.selected = item.replace"
                  />
                  {{ existing(item.id)?.id === item.id ? t('mcp.replace') : t('mcp.duplicate') }}
                </label>
              </div>
              <code class="feature-hint block truncate">{{
                item.type === 'http' ? item.url : [item.command, item.args].join(' ')
              }}</code>
            </div>
          </div>
          <template v-if="!jsonMode">
            <div class="feature-grid">
              <label class="feature-field"
                >{{ t('agentSettings.name')
                }}<input
                  v-model="form.id"
                  class="feature-input"
                  :disabled="editing"
                  required
                  pattern="[a-zA-Z0-9_][a-zA-Z0-9_\-]{0,127}"
                  @input="rename(form)" /></label
              ><label class="feature-field"
                >{{ t('agentSettings.transport')
                }}<select v-model="form.type" class="feature-input">
                  <option value="stdio">{{ t('agentSettings.stdio') }}</option>
                  <option value="http">HTTP</option>
                </select></label
              >
            </div>
            <label class="feature-field"
              >{{ t('agentSettings.description')
              }}<input v-model="form.description" class="feature-input" maxlength="2000"
            /></label>
            <template v-if="form.type === 'stdio'"
              ><label class="feature-field"
                >{{ t('agentSettings.command')
                }}<input
                  v-model="form.command"
                  class="feature-input"
                  required
                  placeholder="npx" /></label
              ><label class="feature-field"
                >{{ t('agentSettings.arguments')
                }}<textarea
                  v-model="form.args"
                  class="feature-textarea"
                  placeholder="-y&#10;@modelcontextprotocol/server-filesystem&#10;/your/project"
                /></label
              ><label class="feature-field"
                >{{ t('agentSettings.env')
                }}<textarea v-model="form.env" class="feature-textarea" /></label
            ></template>
            <template v-else
              ><label class="feature-field"
                >{{ t('agentSettings.url')
                }}<input
                  v-model="form.url"
                  class="feature-input"
                  required
                  type="url"
                  placeholder="https://example.com/mcp" /></label
              ><label class="feature-field"
                >{{ t('agentSettings.headers')
                }}<textarea v-model="form.headers" class="feature-textarea" />
              </label>
              <label class="feature-field"
                >OAuth / Provider (JSON)
                <textarea v-model="form.auth" class="feature-textarea font-mono" />
              </label>
              <p class="feature-hint">{{ t('mcp.authHint') }}</p></template
            >
            <label class="feature-field"
              >{{ t('agentSettings.exposure')
              }}<select v-model="form.exposure" class="feature-input">
                <option
                  v-for="exposure in ['codemode', 'deferred', 'direct', 'hidden']"
                  :key="exposure"
                  :value="exposure"
                >
                  {{ t(`agentSettings.${exposure}`) }}
                </option>
              </select></label
            >
            <details :open="form.advanced !== '{}'">
              <summary class="feature-hint cursor-pointer">
                protocol · timeout · toolExposure {{ form.type === 'stdio' ? '· cwd' : '' }}
              </summary>
              <textarea
                v-model="form.advanced"
                aria-label="protocol, timeout, toolExposure, cwd"
                class="feature-textarea font-mono"
              />
            </details>
            <label v-if="!importing && !candidate" class="feature-actions"
              ><Switch v-model="form.enabled" :label="t('agentSettings.enabled')" />{{
                t('agentSettings.enabled')
              }}</label
            >
          </template>
          <p class="feature-hint">
            {{ t('agentSettings.referencesHint', { example: '${MY_TOKEN}' }) }}
          </p>
          <p v-if="entry?.protectedFields || copy" class="feature-hint">
            {{ t(copy ? 'mcp.redacted' : 'agentSettings.protectedHint') }}
          </p>
        </fieldset>
        <p v-if="formError || error" role="alert" class="feature-error">{{ formError || error }}</p>
        <div class="feature-actions justify-end">
          <Button :disabled="busy" @click="emit('close')">{{ t('agentSettings.cancel') }}</Button>
          <Button
            variant="primary"
            type="submit"
            :disabled="
              busy || !inventory || (jsonMode && !preview) || (importing && !selected.length)
            "
            >{{
              importing ? t('mcp.import') + ' (' + selected.length + ')' : t('agentSettings.save')
            }}</Button
          >
        </div>
      </form>
    </div>
  </Dialog>
</template>

<style scoped>
.mcp-checkbox {
  appearance: auto;
  accent-color: var(--accent);
  width: 1rem;
  height: 1rem;
  flex-shrink: 0;
  cursor: pointer;
}
</style>
