<script setup lang="ts">
import { ref, onMounted, toRaw } from 'vue'
import { useI18n } from 'vue-i18n'
import Button from '@renderer/components/ui/Button.vue'
import type { Preferences } from '@shared/skydive'
const { t } = useI18n()
const prefs = ref<Preferences>(),
  issue = ref(false),
  saved = ref(false)
const devices = ref<MediaDeviceInfo[]>([])
const api = window.piSwitch?.skydive
onMounted(async () => {
  if (!api) return
  const state = await api.request({ op: 'status' })
  prefs.value = state.prefs
  issue.value = !!state.issue
  devices.value = (await navigator.mediaDevices?.enumerateDevices().catch(() => [])) ?? []
})
async function save() {
  if (!prefs.value) return
  try {
    await api?.request({ op: 'preferences', value: toRaw(prefs.value) })
    issue.value = false
    saved.value = true
  } catch {
    issue.value = true
  }
}
</script>
<template>
  <form v-if="prefs" class="feature-card" @submit.prevent="save" @input="saved = false">
    <h3>SkyDive</h3>
    <div class="feature-grid">
      <label v-for="key in ['wake', 'emergency', 'model'] as const" :key="key" class="feature-field"
        >{{ t(`sky.${key}`)
        }}<input
          v-model.trim="prefs[key]"
          class="feature-input"
          :placeholder="key === 'model' ? 'provider/model' : 'CommandOrControl+Shift+Space'"
      /></label>
      <label v-for="key in ['input', 'output'] as const" :key="key" class="feature-field"
        >{{ t(`sky.${key}`) }}
        <select v-model="prefs[key]" class="feature-input">
          <option value="">{{ t('sky.default') }}</option>
          <option
            v-for="(d, i) in devices.filter((d) => d.kind === 'audio' + key && d.deviceId)"
            :key="d.deviceId"
            :value="d.deviceId"
          >
            {{ d.label || t(`sky.${key}`) + ' ' + (i + 1) }}
          </option>
        </select></label
      >
    </div>
    <div class="feature-row">
      <label><input v-model="prefs.top" type="checkbox" /> {{ t('sky.top') }}</label>
      <span v-if="issue" role="alert">{{ t('sky.shortcut') }}</span>
      <Button type="submit">{{ t('sky.save') }} {{ saved ? '✓' : '' }}</Button>
    </div>
  </form>
</template>
