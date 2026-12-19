<script setup lang="ts">
import { defineAsyncComponent, ref, computed, onBeforeUnmount, nextTick, watch } from 'vue'
import {
  ArrowUp,
  Eye,
  Pencil,
  ChevronUp,
  Mic,
  MicOff,
  PhoneOff,
  ScreenShare,
  ScreenShareOff,
  Pause,
  Play,
  Square,
  X,
  History,
  GripVertical,
  ShieldAlert,
  ExternalLink,
  RefreshCw,
  Monitor
} from '@lucide/vue'
import { CHATGPT_PROVIDER_PREFIX } from '@shared/providers/account-management'
import type { BarAPI, BarCommand, Panel } from '@shared/skydive'
import { i18n, type AppLocale } from '../i18n'
import { createVoiceCall } from '../features/agent-settings/useVoiceCall'
const DeferredMarkdown = defineAsyncComponent(
  () => import('../components/chat/DeferredMarkdown.vue')
)
const api = (window as Window & typeof globalThis & { skyBar: BarAPI }).skyBar
const t = i18n.global.t
const panel = ref<Panel>(),
  expanded = ref(false),
  input = ref(''),
  preview = ref(false),
  image = ref(''),
  history = ref(false),
  picker = ref(false),
  source = ref(''),
  crop = ref(false)
const box = ref({ x: 0, y: 0, width: 640, height: 480 })
const voice = createVoiceCall(() => panel.value!.prefs)
const { phase, muted, userSpeaking, transcript, error } = voice
const chat = ref<HTMLElement>(),
  field = ref<HTMLTextAreaElement>()
const active = computed(() => phase.value !== 'ended')
const busy = computed(() => panel.value?.phase === 'working')
const title = computed(() =>
  busy.value
    ? t('sky.working')
    : active.value
      ? t('sky.listen')
      : panel.value?.paused
        ? t('sky.pause')
        : t('sky.control')
)
function modelLabel(key: string) {
  const slash = key.indexOf('/')
  if (!key.startsWith(CHATGPT_PROVIDER_PREFIX) || slash < 0) return key
  return key.slice(slash + 1) + ' · ChatGPT …' + key.slice(slash - 4, slash)
}
const issue = ref('')
const panelError = computed(() => {
  const code = panel.value?.issue
  if (code === 'voice') return t('liveVoice.setupHint')
  if (code === 'vision') return t('sky.vision')
  if (code === 'capture') return t('sky.capture')
  if (code === 'shortcut') return t('sky.shortcut')
  if (code === 'modelUnavailable') return t('sky.modelUnavailable')
  if (code === 'modelAuth') return t('sky.modelAuth')
  if (code === 'modelLimit') return t('sky.modelLimit')
  if (code === 'replyFailed') return t('sky.replyFailed')
  return t('sky.fail')
})
const privacyTarget = computed(() => {
  const p = panel.value
  if (!p?.privacyApp) return undefined
  if (p.issue === 'capture' && ['denied', 'restricted'].includes(p.screen)) return 'screen'
  if (error.value && ['denied', 'restricted'].includes(p.mic)) return 'microphone'
  return p.controlBlock === 'accessibility' ? 'accessibility' : undefined
})
const guidance = computed(() => {
  const p = panel.value
  if (!p) return ''
  if (privacyTarget.value) {
    const permission =
      privacyTarget.value === 'accessibility'
        ? p.combinedAccess
          ? t('sky.combinedAccess')
          : t('sky.permission')
        : privacyTarget.value === 'screen'
          ? t('sky.screenPermission')
          : t('sky.input')
    return t('sky.privacyGuide', { permission, app: p.privacyApp })
  }
  if (p.controlBlock === 'window') return t('sky.windowGuide')
  if (p.controlBlock === 'unsupported') return t('sky.platformGuide')
  if (p.controlBlock === 'emergency') return t('sky.emergencyGuide')
  return ''
})
watch(
  () => panel.value?.mic,
  (next, prev) => {
    if (next === 'granted' && (prev === 'denied' || prev === 'restricted')) error.value = ''
  }
)
const off = api.subscribe((event) => {
  if (event.op === 'style') {
    if (i18n.global.availableLocales.includes(event.language as AppLocale))
      i18n.global.locale.value = event.language as AppLocale
    for (const [key, value] of Object.entries(event.tokens))
      document.documentElement.style.setProperty(key, value)
    document.documentElement.style.zoom = String(Math.min(event.zoom, 1.15))
  } else if (event.op === 'frame') image.value = event.url
  else {
    panel.value = event.panel
    if (event.panel.preview) {
      expanded.value = true
      picker.value = false
    }
    if (event.panel.paused && active.value) void voice.stop()
  }
})
async function request(c: BarCommand) {
  issue.value = ''
  try {
    await api.request(c)
  } catch {
    issue.value = t('sky.fail')
  }
}
void request({ op: 'init' })
async function expand(open: boolean) {
  expanded.value = open
  await request({ op: 'expand', open })
  if (open) {
    await nextTick()
    field.value?.focus()
  }
}
async function togglePreview() {
  preview.value = !preview.value
  await nextTick()
  if (!preview.value) field.value?.focus()
}
function onEnter(event: KeyboardEvent) {
  if (event.shiftKey || event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  submit(input.value)
}
function submit(text: string) {
  if (!text.trim() || busy.value || panel.value?.paused) return
  preview.value = false
  input.value = ''
  history.value = false
  void request({ op: 'prompt', text })
}
async function microphone() {
  if (!expanded.value) await expand(true)
  if (active.value) await voice.toggleMute()
  else {
    await voice.start(t('liveVoice.setupHint'))
    if (error.value) await request({ op: 'checkPermissions' })
  }
}
function startShare() {
  void request({
    op: 'share',
    source: source.value,
    crop: crop.value ? { ...box.value } : undefined
  })
  picker.value = false
}
async function share() {
  if (panel.value?.source) {
    await request({ op: 'unshare' })
    return
  }
  picker.value = !picker.value
  if (picker.value) {
    await request({ op: 'sources' })
    source.value = panel.value?.sources[0]?.id ?? ''
    if (!source.value) picker.value = false
  }
}
async function stop() {
  await Promise.all([voice.stop(), request({ op: 'stop' })])
}
watch(userSpeaking, (speaking) => {
  if (speaking) void request({ op: 'interrupt' })
})
watch(
  () => panel.value?.chat.at(-1),
  async () => {
    await nextTick()
    if (chat.value) chat.value.scrollTop = chat.value.scrollHeight
  }
)
onBeforeUnmount(() => {
  off()
  voice.dispose()
})
</script>
<template>
  <main
    :class="{ expanded }"
    @keydown.esc="
      panel?.preview
        ? request({ op: 'answer', id: panel.preview.id, allow: false })
        : expanded
          ? expand(false)
          : request({ op: 'close' })
    "
  >
    <header data-testid="sky-capsule">
      <GripVertical v-if="expanded" :size="15" class="grip" />
      <button class="title" @click="expand(!expanded)">
        <span v-if="panel?.source" class="dot"></span>{{ title }}
      </button>
      <button
        :aria-label="t('sky.mic')"
        :aria-pressed="active"
        :disabled="panel?.paused || phase === 'connecting'"
        @click="microphone"
      >
        <MicOff v-if="muted" :size="16" /><Mic v-else :size="16" />
      </button>
      <template v-if="expanded">
        <button v-if="active" :title="t('sky.mic')" @click="voice.stop()">
          <PhoneOff :size="15" />
        </button>
        <button
          :aria-label="t('sky.minimized')"
          :disabled="!!panel?.preview"
          @click="expand(false)"
        >
          <ChevronUp :size="17" />
        </button>
        <button :aria-label="t('sky.close')" @click="request({ op: 'close' })">
          <X :size="16" />
        </button>
      </template>
    </header>
    <section v-if="panel && expanded">
      <div class="row">
        <select
          :aria-label="t('sky.model')"
          :title="modelLabel(panel.prefs.model)"
          :value="panel.prefs.model"
          @pointerenter="!panel.models.length && request({ op: 'models' })"
          @focus="!panel.models.length && request({ op: 'models' })"
          @change="request({ op: 'model', key: ($event.target as HTMLSelectElement).value })"
        >
          <option v-if="!panel.models.some((m) => m.key === panel?.prefs.model)" value="">
            {{ modelLabel(panel.prefs.model) || t('sky.model') }}
          </option>
          <option
            v-for="m in panel.models"
            :key="m.key"
            :value="m.key"
            :disabled="!!panel.source && !m.vision"
          >
            {{ modelLabel(m.key) }}
          </option>
        </select>
        <button :aria-label="t('sky.history')" :aria-pressed="history" @click="history = !history">
          <History :size="16" />
        </button>
        <button
          :aria-label="panel.paused ? t('sky.resume') : t('sky.pause')"
          @click="request({ op: panel.paused ? 'resume' : 'pause' })"
        >
          <Play v-if="panel.paused" :size="16" /><Pause v-else :size="16" />
        </button>
        <button :aria-label="t('sky.stop')" :title="panel.prefs.emergency" @click="stop">
          <Square :size="14" fill="currentColor" />
        </button>
      </div>
      <div class="row">
        <button :aria-pressed="!!panel.source" :disabled="panel.paused" @click="share">
          <ScreenShareOff v-if="panel.source" :size="15" /><ScreenShare v-else :size="15" />{{
            t(panel.source ? 'sky.unshare' : 'sky.share')
          }}
        </button>
        <select
          v-if="panel.source"
          :aria-describedby="guidance ? 'sky-access-guide' : undefined"
          :value="panel.mode"
          @change="
            request({
              op: 'policy',
              mode: ($event.target as HTMLSelectElement).value as Panel['mode'],
              coding: panel.coding
            })
          "
        >
          <option
            v-for="m in ['observe', 'review', 'auto'] as const"
            :key="m"
            :value="m"
            :disabled="m !== 'observe' && !!panel.controlBlock"
          >
            {{ t(`sky.${m}`) }}
          </option>
        </select>
      </div>
      <div v-if="picker" class="picker">
        <select v-model="source" :aria-label="t('sky.share')">
          <option v-for="s in panel.sources" :key="s.id" :value="s.id">{{ s.label }}</option>
        </select>
        <label><input v-model="crop" type="checkbox" /> {{ t('sky.region') }}</label>
        <div v-if="crop" class="row">
          <label v-for="k in ['x', 'y', 'width', 'height'] as const" :key="k"
            >{{ k }}<input v-model.number="box[k]" type="number" min="0"
          /></label>
        </div>
        <p>{{ t('sky.shareHint') }}</p>
        <button class="primary" :disabled="!source" @click="startShare">
          <Monitor :size="15" />{{ t('sky.share') }}
        </button>
      </div>
      <aside v-if="guidance" id="sky-access-guide" class="guide" data-testid="sky-access-guide">
        <ShieldAlert :size="16" aria-hidden="true" />
        <div>
          <p role="status">{{ guidance }}</p>
          <div v-if="privacyTarget" class="row">
            <button class="primary" @click="request({ op: 'openPrivacy', target: privacyTarget })">
              {{ t('sky.openPrivacy') }} <ExternalLink :size="13" />
            </button>
            <button @click="request({ op: 'checkPermissions' })">
              <RefreshCw :size="13" /> {{ t('sky.recheck') }}
            </button>
          </div>
        </div>
      </aside>
      <template v-if="panel.source">
        <label
          ><input
            type="checkbox"
            :checked="panel.coding"
            @change="request({ op: 'policy', mode: panel.mode, coding: !panel.coding })"
          />
          {{ t('sky.coding') }}</label
        >
      </template>
      <div
        v-if="
          issue ||
          (error && privacyTarget !== 'microphone') ||
          (panel.issue &&
            privacyTarget !== 'screen' &&
            !(panel.issue === 'shortcut' && panel.controlBlock === 'emergency'))
        "
        role="alert"
      >
        {{ issue || error || panelError }}
      </div>
      <div ref="chat" class="scroll">
        <template v-if="history"
          ><p v-for="(line, i) in panel.audit" :key="i">{{ line }}</p>
          <button @click="request({ op: 'clear' })">{{ t('sky.clear') }}</button></template
        >
        <template v-else>
          <img v-if="image && panel.source" :src="image" :alt="t('sky.share')" />
          <div
            v-for="(m, i) in [...panel.chat, ...transcript]"
            :key="i"
            :class="['bubble', m.role]"
          >
            <Suspense>
              <DeferredMarkdown :value="m.text" class="markdown-content" />
              <template #fallback
                ><span>{{ m.text }}</span></template
              >
            </Suspense>
            <button
              v-if="m.role === 'user' && i >= panel.chat.length"
              :title="t('sky.send')"
              @click="submit(m.text)"
            >
              <ArrowUp :size="13" />
            </button>
          </div>
        </template>
      </div>
      <div v-if="panel.preview" class="approval" role="alertdialog" data-testid="sky-approval">
        <strong>{{ panel.preview.action }} · {{ panel.preview.where }}</strong>
        <pre dir="ltr">{{ panel.preview.text }}</pre>
        <div class="row">
          <button @click="request({ op: 'answer', id: panel.preview.id, allow: false })">
            {{ t('sky.deny') }}
          </button>
          <button
            class="primary"
            @click="request({ op: 'answer', id: panel.preview.id, allow: true })"
          >
            {{ t('sky.approve') }}
          </button>
        </div>
      </div>
      <form class="row composer" @submit.prevent="submit(input)">
        <div v-if="preview" class="draft-preview" data-testid="sky-draft-preview">
          <Suspense>
            <DeferredMarkdown :value="input" class="markdown-content" />
            <template #fallback
              ><span>{{ input }}</span></template
            >
          </Suspense>
        </div>
        <textarea
          v-show="!preview"
          ref="field"
          v-model="input"
          rows="1"
          :placeholder="t('sky.prompt')"
          maxlength="4000"
          :disabled="panel.paused"
          @keydown.enter="onEnter"
        />
        <button
          v-if="input.trim()"
          type="button"
          data-testid="sky-preview-toggle"
          :aria-label="t('universal.preview')"
          :title="t('universal.preview')"
          :aria-pressed="preview"
          @click="togglePreview"
        >
          <Pencil v-if="preview" :size="15" />
          <Eye v-else :size="15" />
        </button>
        <button
          class="primary"
          type="submit"
          :aria-label="t('sky.send')"
          :disabled="busy || !input.trim() || panel.paused"
        >
          <ArrowUp :size="16" />
        </button>
      </form>
    </section>
  </main>
</template>
<style>
html,
body,
#app {
  margin: 0 !important;
  background: transparent !important;
  overflow: hidden;
  height: 100%;
  min-width: 0 !important;
}
main {
  font:
    13px -apple-system,
    BlinkMacSystemFont,
    var(--font-sans, sans-serif);
  height: 100%;
  border-radius: 100px;
  overflow: hidden;
  color: white;
  background: linear-gradient(#a7b5d059, #748bb359), rgba(64, 84, 122, 0.32);
  border: 1px solid #ffffff52;
  box-shadow: inset 0 1px 4px #ffffff24;
  display: flex;
  flex-direction: column;
}
header {
  display: flex;
  align-items: center;
  gap: 2px;
  height: 34px;
  flex: none;
  padding: 0 4px 0 12px;
  -webkit-app-region: drag;
}
button,
select,
textarea,
input {
  -webkit-app-region: no-drag;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 30px;
  min-width: 30px;
  border-radius: 18px;
  padding-inline: 7px;
  flex: none;
}
button:disabled {
  opacity: 0.45;
  cursor: default;
}
button:hover {
  background: #ffffff1a;
}
button:focus-visible,
select:focus-visible,
input:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
.title {
  font-weight: 600;
  padding: 0 2px;
  justify-content: flex-start;
  margin-right: auto;
}
.title:hover {
  background: transparent;
}
.dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--success, #43d397);
}
header button[aria-pressed='true'] {
  background: #ffffff38;
}
.expanded {
  border-radius: 18px;
  background: var(--bg-surface);
  border-color: var(--border-subtle);
  color: var(--text-primary);
}
.expanded header {
  height: 42px;
  background: var(--bg-sidebar);
  border-bottom: 1px solid var(--border-subtle);
}
.grip {
  opacity: 0.5;
  margin-right: 6px;
}
section,
.picker {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  min-height: 0;
  flex: 1;
}
.row {
  display: flex;
  align-items: center;
  gap: 5px;
}
section button:hover,
section button[aria-pressed='true'],
.user,
.approval {
  background: var(--accent-tint);
  color: var(--accent);
}
select,
input[type='number'],
.composer {
  background: var(--bg-sidebar);
  border-radius: 10px;
  border: 1px solid var(--border-subtle);
  padding: 7px;
  min-width: 0;
  flex: 1;
  width: 100%;
}
select {
  appearance: auto;
}
.guide {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr);
  gap: 8px;
  border: 1px solid var(--border-subtle);
  border-radius: 12px;
  padding: 9px 10px;
  background: var(--bg-sidebar);
  font-size: 12px;
  line-height: 1.5;
  max-height: 128px;
  overflow: auto;
  flex: none;
}
.guide > svg {
  color: var(--accent);
  margin-top: 1px;
}
.guide p {
  margin: 0;
}
.guide .row {
  flex-wrap: wrap;
  margin-top: 6px;
}
.guide button {
  height: 26px;
  border-radius: 8px;
  padding-inline: 9px;
}
.scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.scroll img {
  max-height: 115px;
  max-width: 100%;
  border-radius: 9px;
  margin: 4px auto;
}
.bubble,
.approval,
.picker {
  padding: 9px;
  border-radius: 14px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.picker,
.approval {
  flex: none;
  max-height: 200px;
  overflow: auto;
  background: var(--bg-sidebar);
}
.draft-preview {
  flex: 1;
  min-width: 0;
  max-height: min(36vh, 180px);
  overflow: auto;
  padding: 4px 0;
}
.draft-preview .markdown-content,
.bubble .markdown-content {
  white-space: normal;
  text-align: left;
  max-width: 100%;
  user-select: text;
}
.markdown-content pre {
  white-space: pre;
  overflow-wrap: normal;
}
.bubble.user {
  margin: 6px 0 6px auto;
  width: fit-content;
  max-width: 90%;
}
pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  unicode-bidi: isolate;
}
label,
small,
.picker p {
  font-size: 12px;
  color: var(--text-secondary);
}
.composer {
  flex: none;
  border-radius: 18px;
  padding: 5px 5px 5px 12px;
}
.composer:focus-within {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-tint);
}
.composer textarea:focus-visible {
  outline: none !important;
  box-shadow: none;
}
.composer textarea {
  min-width: 0;
  field-sizing: content;
  min-height: 20px;
  max-height: 104px;
  resize: none;
  line-height: 20px;
  background: transparent;
  flex: 1;
  cursor: text;
}
.primary,
section .primary:hover {
  background: var(--accent);
  color: white;
}
[role='alert'] {
  font-size: 12px;
  color: var(--text-secondary);
  max-height: 52px;
  overflow: auto;
}
</style>
<style scoped src="../components/chat/markdown-content.css"></style>
