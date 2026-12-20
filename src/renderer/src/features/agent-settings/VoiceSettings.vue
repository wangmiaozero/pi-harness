<script setup lang="ts">
import SkySettings from '@renderer/skydive/SkySettings.vue'
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Mic, MicOff, PhoneOff, AudioLines } from '@lucide/vue'
import type { ProviderProfile } from '@shared/types/domain'
import type { VoicePublicSettings } from '@shared/agent-settings/schema'
import { getApi } from '@renderer/composables/useApi'
import Button from '@renderer/components/ui/Button.vue'
import Switch from '@renderer/components/ui/Switch.vue'
import SettingsFeedback from './SettingsFeedback.vue'
import { useSettingsAction } from './useSettingsAction'
import { useVoiceCall } from './useVoiceCall'
const { t } = useI18n()
const { busy, error, message, run } = useSettingsAction()
const { phase, muted, error: callError, transcript, start, stop, toggleMute } = useVoiceCall()
const accounts = ref<ProviderProfile[]>([])
const availableAccounts = computed(() =>
  accounts.value.filter((p) =>
    settings.value?.adapter === 'gemini-live'
      ? p.protocol === 'google-generative-ai'
      : p.protocol.startsWith('openai')
  )
)
const voiceCall = useVoiceCall()
const settings = ref<VoicePublicSettings | null>(null),
  apiKey = ref(''),
  confirmingReset = ref(false)
// Flagship Doubao S2S voices (jupiter generation); free-text input stays allowed for cloned voices.
const doubaoVoices = [
  { id: 'zh_female_vv_jupiter_bigtts', name: 'Vivi 2.0' },
  { id: 'zh_female_xiaohe_jupiter_bigtts', name: '小何 2.0' },
  { id: 'zh_male_yunzhou_jupiter_bigtts', name: '云舟 2.0' },
  { id: 'zh_male_xiaotian_jupiter_bigtts', name: '小天 2.0' }
]
const DOUBAO_ENDPOINT = 'https://openspeech.bytedance.com/api/v3'
const load = () =>
  run(async () => {
    ;[settings.value, accounts.value] = await Promise.all([
      getApi().agentSettings.voice.get(),
      getApi().providers.list()
    ])
  })
const save = () =>
  run(async () => {
    const s = settings.value!
    settings.value = await getApi().agentSettings.voice.save({
      enabled: s.enabled,
      ...(s.adapter ? { adapter: s.adapter } : {}),
      ...(s.providerKey ? { providerKey: s.providerKey } : {}),
      endpoint: s.endpoint,
      model: s.model,
      voice: s.voice,
      ...(s.adapter === 'doubao-realtime' ? {} : { profile: s.profile }),
      ...(apiKey.value ? { apiKey: apiKey.value } : {})
    })
    apiKey.value = ''
    await voiceCall.loadSettings()
  }, true)
function adapterChanged() {
  if (!settings.value) return
  settings.value.providerKey = undefined
  if (settings.value.adapter === 'doubao-realtime') {
    settings.value.endpoint = DOUBAO_ENDPOINT
    settings.value.model = '1.3.0.0'
    settings.value.voice = 'zh_female_vv_jupiter_bigtts'
    return
  }
  // Leaving Doubao restores the OpenAI base only while the field still holds the Doubao default.
  if (settings.value.endpoint === DOUBAO_ENDPOINT)
    settings.value.endpoint = 'https://api.openai.com/v1'
  settings.value.model =
    settings.value.adapter === 'gemini-live' ? 'gemini-3.8-live' : 'gpt-realtime'
  settings.value.voice =
    settings.value.adapter === 'gemini-live'
      ? 'Kore'
      : settings.value.adapter === 'codex-live'
        ? 'cove'
        : 'marin'
}
// A reset clears stored keys and returns every field to its default so the form can be filled in
// again from scratch instead of editing a value that no longer connects.
function reset() {
  if (!confirmingReset.value) {
    confirmingReset.value = true
    return
  }
  void run(async () => {
    apiKey.value = ''
    settings.value = await voiceCall.resetSettings()
    adapterChanged()
    confirmingReset.value = false
    await voiceCall.loadSettings()
  }, true)
}
onMounted(load)
</script>
<template>
  <div class="feature-stack">
    <SettingsFeedback :busy="busy" :error="error || callError" :message="message" />
    <Button v-if="!settings && !busy" @click="load">{{ t('agentSettings.retry') }}</Button>
    <form v-if="settings" class="feature-card" @submit.prevent="save">
      <fieldset :disabled="busy || phase !== 'ended'" class="feature-stack">
        <div class="feature-row">
          <div>
            <h2 class="!mb-0">{{ t('agentSettings.enableVoice') }}</h2>
            <p class="feature-hint">{{ t('agentSettings.voiceHint') }}</p>
          </div>
          <Switch v-model="settings.enabled" :label="t('agentSettings.enableVoice')" />
        </div>
        <label class="feature-field"
          >{{ t('liveVoice.adapter')
          }}<select v-model="settings.adapter" class="feature-input" @change="adapterChanged">
            <option :value="undefined">OpenAI Realtime</option>
            <option value="openai-realtime">OpenAI Realtime · API</option>
            <option value="gemini-live">Gemini Live</option>
            <option value="codex-live">Codex Live</option>
            <option value="doubao-realtime">{{ t('liveVoice.doubao') }}</option>
          </select></label
        >
        <label
          v-if="settings.adapter !== 'codex-live' && settings.adapter !== 'doubao-realtime'"
          class="feature-field"
          >{{ t('liveVoice.accountSource')
          }}<select v-model="settings.providerKey" class="feature-input">
            <option :value="undefined">{{ t('liveVoice.ownKey') }}</option>
            <option v-for="account in availableAccounts" :key="account.key" :value="account.key">
              {{ account.displayName || account.name }}
            </option>
          </select></label
        >
        <p v-else-if="settings.adapter === 'codex-live'" class="feature-hint">
          {{ t('liveVoice.codexHint') }}
        </p>
        <label
          v-if="
            !settings.providerKey &&
            (!settings.adapter ||
              settings.adapter === 'openai-realtime' ||
              settings.adapter === 'doubao-realtime')
          "
          class="feature-field"
          >{{ t('agentSettings.voiceEndpoint')
          }}<input
            v-model="settings.endpoint"
            class="feature-input"
            type="url"
            required
            placeholder="https://api.openai.com/v1"
        /></label>
        <div class="feature-grid">
          <label v-if="settings.adapter !== 'codex-live'" class="feature-field"
            >{{ t('agentSettings.voiceModel')
            }}<input
              v-model="settings.model"
              class="feature-input"
              required
              maxlength="128" /></label
          ><label class="feature-field"
            >{{ t('agentSettings.voiceName')
            }}<input
              v-model="settings.voice"
              class="feature-input"
              required
              maxlength="100"
              :list="settings.adapter === 'doubao-realtime' ? 'doubao-voices' : undefined"
            /><datalist v-if="settings.adapter === 'doubao-realtime'" id="doubao-voices">
              <option v-for="voice in doubaoVoices" :key="voice.id" :value="voice.id">
                {{ voice.name }}
              </option>
            </datalist></label
          >
        </div>
        <label
          v-if="!settings.adapter || settings.adapter === 'openai-realtime'"
          class="feature-field"
          >{{ t('agentSettings.voiceProfile')
          }}<select v-model="settings.profile" class="feature-input">
            <option value="realtime-ga">Realtime GA</option>
            <option value="realtime-compat-v1">Realtime compatibility v1</option>
          </select></label
        >
        <label
          v-if="!settings.providerKey && settings.adapter !== 'codex-live'"
          class="feature-field"
          >{{ t('agentSettings.apiKey')
          }}<input
            v-model="apiKey"
            class="feature-input"
            type="password"
            autocomplete="new-password"
            :placeholder="
              t(
                settings.hasCredential
                  ? 'agentSettings.credentialSaved'
                  : 'agentSettings.credentialMissing'
              )
            "
            maxlength="8192"
        /></label>
        <div class="feature-actions">
          <Button type="submit" variant="primary" :disabled="busy || phase !== 'ended'">{{
            t('agentSettings.save')
          }}</Button>
          <Button
            type="button"
            variant="danger"
            :disabled="busy || phase !== 'ended'"
            data-testid="voice-settings-reset"
            @click="reset"
          >
            {{ t(confirmingReset ? 'liveVoice.resetConfirm' : 'liveVoice.reset') }}
          </Button>
        </div>
        <p class="feature-hint">{{ t('liveVoice.resetHint') }}</p>
      </fieldset>
    </form>
    <div class="feature-card">
      <div class="mb-5 flex items-center gap-3">
        <div
          class="flex size-12 items-center justify-center rounded-full bg-[var(--accent-tint)] text-[var(--accent)]"
        >
          <AudioLines class="size-6" />
        </div>
        <div>
          <h2 class="!mb-1">
            {{ t(`agentSettings.${phase === 'listening' && muted ? 'muted' : phase}`) }}
          </h2>
          <p class="feature-hint">{{ t('agentSettings.voicePrivacy') }}</p>
        </div>
      </div>
      <div class="feature-actions">
        <Button
          v-if="phase === 'ended'"
          variant="primary"
          :disabled="busy || !settings?.enabled || !settings.hasCredential"
          @click="start(t('agentSettings.microphoneError'))"
          ><Mic class="size-4" />{{ t('agentSettings.startCall') }}</Button
        ><template v-else
          ><Button variant="danger" @click="stop"
            ><PhoneOff class="size-4" />{{ t('agentSettings.endCall') }}</Button
          ><Button v-if="phase === 'listening'" @click="toggleMute"
            ><component :is="muted ? MicOff : Mic" class="size-4" />{{
              t(muted ? 'agentSettings.unmute' : 'agentSettings.mute')
            }}</Button
          ></template
        >
      </div>
      <p class="feature-hint mt-4">{{ t('liveVoice.noTarget') }}</p>
    </div>
    <div class="feature-card">
      <h2>{{ t('agentSettings.transcript') }}</h2>
      <p v-if="!transcript.length" class="feature-hint py-6 text-center">
        {{ t('agentSettings.transcriptEmpty') }}
      </p>
      <div role="log" aria-live="polite" class="max-h-[400px] space-y-4 overflow-y-auto">
        <div
          v-for="(item, index) in transcript"
          :key="index"
          class="rounded-lg bg-[var(--bg-base)] p-3"
        >
          <p class="mb-1 text-xs font-semibold text-[var(--accent)]">
            {{ t(`agentSettings.${item.role}`) }}
          </p>
          <p class="whitespace-pre-wrap text-sm leading-relaxed">{{ item.text }}</p>
        </div>
      </div>
    </div>
    <SkySettings />
  </div>
</template>
