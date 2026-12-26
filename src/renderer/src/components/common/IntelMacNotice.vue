<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { ExternalLink } from '@lucide/vue'
import { getApi } from '@renderer/composables/useApi'
import Dialog from '@renderer/components/ui/Dialog.vue'
import Button from '@renderer/components/ui/Button.vue'

const { t } = useI18n()
const dismissedKey = 'pi-harness.intel-mac-notice.2027-11-29'
const announcement = 'https://github.com/actions/runner-images/issues/15456'
const open = ref(false)
const linkFailed = ref(false)

onMounted(async () => {
  try {
    if (localStorage.getItem(dismissedKey)) return
    const info = await getApi().system.info()
    open.value =
      info.packaged &&
      info.platform === 'darwin' &&
      info.arch === 'x64' &&
      info.runningUnderARM64Translation === false
  } catch {
    // An optional notice must never block startup.
  }
})

function dismiss() {
  open.value = false
  try {
    localStorage.setItem(dismissedKey, '1')
  } catch {
    // Closing still works when the profile is read-only.
  }
}

async function viewAnnouncement() {
  try {
    await getApi().system.openExternal(announcement)
  } catch {
    linkFailed.value = true
  }
}
</script>

<template>
  <Dialog
    :open="open"
    :title="t('intelMac.title')"
    medium
    prominent-title
    close-on-escape
    @update:open="!$event && dismiss()"
  >
    <div
      data-testid="intel-mac-notice"
      class="space-y-3 text-[13px] leading-relaxed text-[var(--text-secondary)]"
    >
      <p>{{ t('intelMac.support') }}</p>
      <p>{{ t('intelMac.advice') }}</p>
      <p v-if="linkFailed" class="select-text break-all">{{ announcement }}</p>
    </div>
    <template #footer>
      <Button variant="ghost" class="mr-auto" @click="viewAnnouncement">
        {{ t('intelMac.announcement') }} <ExternalLink class="size-3.5" aria-hidden="true" />
      </Button>
      <Button variant="primary" data-testid="intel-mac-acknowledge" @click="dismiss">
        {{ t('intelMac.dismiss') }}
      </Button>
    </template>
  </Dialog>
</template>
