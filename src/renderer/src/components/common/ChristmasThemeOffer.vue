<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { CHRISTMAS_MASCOT_STYLE, MASCOT_UNLOCK_ANSWER } from '@shared/constants/mascot'
import { MASCOT_ENABLED } from '@shared/feature-flags'
import Dialog from '@renderer/components/ui/Dialog.vue'
import Button from '@renderer/components/ui/Button.vue'
import ChristmasHero from '@renderer/components/christmas/ChristmasHero.vue'
import ChristmasSnowfall from '@renderer/components/christmas/ChristmasSnowfall.vue'
import { getApi } from '@renderer/composables/useApi'
import { reloadInstalledCatalog } from '@renderer/market/catalog'
import { useSettingsStore } from '@renderer/stores/settings'
import { applyVisualSkin } from '@renderer/utils/visual-skin'

const { t } = useI18n()
const settings = useSettingsStore()
const open = ref(false)
const switching = ref(false)
const OFFER_CHECK_INTERVAL_MS = 60_000
let offerTimer: number | undefined
let checking = false
let answered = false

const alreadyChristmas = computed(
  () =>
    settings.settings?.mascotUnlocked === true &&
    settings.settings.mascotStyle === CHRISTMAS_MASCOT_STYLE &&
    !settings.settings.customSkinId
)

async function check(): Promise<void> {
  if (
    !MASCOT_ENABLED ||
    !settings.settings ||
    alreadyChristmas.value ||
    open.value ||
    checking ||
    answered
  ) {
    return
  }
  checking = true
  try {
    const offer = await getApi()
      .seasonal.christmasOffer()
      .catch(() => false)
    if (!offer || alreadyChristmas.value) return
    await reloadInstalledCatalog().catch(() => undefined)
    open.value = !alreadyChristmas.value
  } finally {
    checking = false
  }
}

async function answer(): Promise<void> {
  if (answered) return
  answered = true
  await getApi()
    .seasonal.answerChristmasOffer()
    .catch(() => undefined)
}

async function accept(): Promise<void> {
  if (switching.value) return
  switching.value = true
  try {
    // Settings patches cannot unlock the mascot; only the unlock answer can.
    if (!(await settings.unlockMascot(MASCOT_UNLOCK_ANSWER))) return
    await settings.patch({
      mascotStyle: CHRISTMAS_MASCOT_STYLE,
      customSkinId: null
    })
    applyVisualSkin(settings.settings)
    await answer()
    open.value = false
  } finally {
    switching.value = false
  }
}

watch(open, (value, previous) => {
  if (previous && !value) void answer()
})

watch(
  () => Boolean(settings.settings),
  (ready) => {
    if (ready) void check()
  },
  { immediate: true }
)

onMounted(() => {
  if (MASCOT_ENABLED) offerTimer = window.setInterval(() => void check(), OFFER_CHECK_INTERVAL_MS)
})

onUnmounted(() => window.clearInterval(offerTimer))
</script>

<template>
  <Dialog
    v-model:open="open"
    :title="t('seasonalTheme.christmasTitle')"
    :description="t('seasonalTheme.christmasBody')"
    medium
    prominent-title
    close-on-escape
  >
    <div class="christmas-offer" data-testid="christmas-theme-offer">
      <div class="christmas-offer__stage">
        <ChristmasSnowfall layer="front" />
        <ChristmasHero class="christmas-offer__art" :animated="settings.settings?.petAnimations" />
      </div>
      <p class="mt-2 text-[11.5px] text-[var(--text-tertiary)]">
        {{ t('seasonalTheme.christmasHint') }}
      </p>
    </div>
    <template #footer>
      <Button
        variant="secondary"
        size="sm"
        data-testid="christmas-theme-decline"
        :disabled="switching"
        @click="open = false"
      >
        {{ t('seasonalTheme.christmasDecline') }}
      </Button>
      <Button
        variant="primary"
        size="sm"
        data-testid="christmas-theme-accept"
        :loading="switching"
        :disabled="switching"
        @click="accept"
      >
        {{ t('seasonalTheme.christmasAccept') }}
      </Button>
    </template>
  </Dialog>
</template>

<style scoped>
.christmas-offer__stage {
  position: relative;
  height: 230px;
  overflow: hidden;
  border-radius: var(--radius-md);
  background:
    radial-gradient(ellipse at 78% 18%, rgb(255 236 190 / 0.35), transparent 30%),
    linear-gradient(180deg, #050c22 0%, #10285a 62%, #2a5684 100%);
}

.christmas-offer__art {
  position: absolute;
  left: 50%;
  bottom: 0;
  height: 100%;
  transform: translateX(-50%);
}
</style>
