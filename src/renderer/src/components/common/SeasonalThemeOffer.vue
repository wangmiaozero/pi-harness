<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Check, Download, ImageOff } from '@lucide/vue'
import { CHRISTMAS_MASCOT_STYLE, MASCOT_UNLOCK_ANSWER } from '@shared/constants/mascot'
import { MASCOT_ENABLED } from '@shared/feature-flags'
import { SPRING_THEME_PACKS, type SpringThemeStyle } from '@shared/market/style-packs'
import type { SeasonalThemeOffer } from '@shared/market/types'
import Dialog from '@renderer/components/ui/Dialog.vue'
import Button from '@renderer/components/ui/Button.vue'
import ChristmasHero from '@renderer/components/christmas/ChristmasHero.vue'
import ChristmasSnowfall from '@renderer/components/christmas/ChristmasSnowfall.vue'
import { getApi } from '@renderer/composables/useApi'
import { reloadInstalledCatalog } from '@renderer/market/catalog'
import { startupAnimationVisible } from '@renderer/startup'
import { useSettingsStore } from '@renderer/stores/settings'
import { MASCOT_IMAGES } from '@renderer/utils/mascot-images'
import { syncSpringYear, useSpringFestival } from '@renderer/utils/spring-festival'
import { springPreview } from '@renderer/utils/visual-skin'

const { t } = useI18n()
const { greeting, paperThemeName } = useSpringFestival()
const settings = useSettingsStore()
const offer = ref<SeasonalThemeOffer | null>(null)
const spring = computed(() => offer.value === 'springFestival')
const switching = ref(false)
const failed = ref(false)
const choices = Object.keys(SPRING_THEME_PACKS) as SpringThemeStyle[]
const selected = ref<SpringThemeStyle>('springOfTheGoat')
const installed = ref<string[]>([])
const missingPreview = ref<SpringThemeStyle[]>([])
const activeStyle = computed(() => {
  const current = settings.settings
  return current?.mascotUnlocked && !current.customSkinId ? current.mascotStyle : null
})
const available = (style: SpringThemeStyle) => installed.value.includes(SPRING_THEME_PACKS[style])
const buttonLabel = computed(() => {
  if (!spring.value) return t('seasonalTheme.christmasAccept')
  if (!available(selected.value)) return t('seasonalTheme.installAndApply')
  return t('seasonalTheme.springAccept')
})

const OFFER_CHECK_INTERVAL_MS = 60_000
let offerTimer: number | undefined
let checking = false
// Dismiss once in this window, without carrying the decision into a new launch.
let presented: SeasonalThemeOffer | null = null

async function refreshInstalled() {
  const catalog = await reloadInstalledCatalog()
  installed.value = catalog.themes.map((theme) => theme.packId)
}

async function check(): Promise<void> {
  syncSpringYear()
  if (
    !MASCOT_ENABLED ||
    !settings.settings ||
    startupAnimationVisible.value ||
    checking ||
    switching.value
  )
    return
  checking = true
  try {
    const next = await getApi().seasonal.offer()
    if (next === presented) return
    offer.value = null
    if (!next || (next === 'christmas' && activeStyle.value === CHRISTMAS_MASCOT_STYLE)) {
      presented = next
      return
    }
    await refreshInstalled()
    if (next === 'christmas' && !installed.value.includes('christmas')) return
    selected.value =
      choices.find((style) => style === activeStyle.value && available(style)) ??
      choices.find(available) ??
      'springOfTheGoat'
    missingPreview.value = []
    failed.value = false
    presented = next
    offer.value = next
  } catch {
    // Optional offers must not block startup. A later calendar check can recover.
  } finally {
    checking = false
  }
}

function close() {
  if (!switching.value) offer.value = null
}

async function accept(): Promise<void> {
  if (switching.value || !offer.value) return
  switching.value = true
  failed.value = false
  try {
    const style = spring.value ? selected.value : CHRISTMAS_MASCOT_STYLE
    if (spring.value) {
      const choice = selected.value
      const needsDownload = !available(choice)
      await refreshInstalled()
      // Only an explicit "download and apply" action may reinstall a removed pack.
      if (needsDownload && !available(choice)) {
        await getApi().market.install(`@piharness/theme-${SPRING_THEME_PACKS[choice]}`)
        await refreshInstalled()
      }
      if (!available(choice)) {
        failed.value = true
        return
      }
    }
    if (!(await settings.unlockMascot(MASCOT_UNLOCK_ANSWER))) {
      failed.value = true
      return
    }
    await settings.patch({ mascotStyle: style, customSkinId: null })
    offer.value = null
  } catch {
    failed.value = true
  } finally {
    switching.value = false
  }
}

watch([() => Boolean(settings.settings), startupAnimationVisible], () => void check(), {
  immediate: true
})
onMounted(() => {
  window.addEventListener('focus', syncSpringYear)
  if (MASCOT_ENABLED) offerTimer = window.setInterval(() => void check(), OFFER_CHECK_INTERVAL_MS)
})
onUnmounted(() => {
  window.removeEventListener('focus', syncSpringYear)
  window.clearInterval(offerTimer)
})
</script>

<template>
  <Dialog
    :open="offer !== null"
    :title="spring ? greeting : t('seasonalTheme.christmasTitle')"
    :description="spring ? t('seasonalTheme.springBody') : t('seasonalTheme.christmasBody')"
    :wide="spring"
    :medium="!spring"
    prominent-title
    close-on-escape
    @update:open="!$event && close()"
  >
    <div
      v-if="spring"
      class="spring-offer"
      data-testid="spring-theme-offer"
      role="radiogroup"
      :aria-label="t('seasonalTheme.springBody')"
    >
      <label
        v-for="style in choices"
        :key="style"
        class="spring-choice"
        :class="{ selected: selected === style }"
      >
        <input
          v-model="selected"
          type="radio"
          name="spring-theme"
          :value="style"
          :disabled="switching"
          :data-testid="'spring-theme-' + style"
          @change="failed = false"
        />
        <div class="spring-preview">
          <img
            v-if="available(style) && !missingPreview.includes(style)"
            :src="springPreview(style) ?? MASCOT_IMAGES[style]!"
            :data-zodiac-preview="springPreview(style) ? style : undefined"
            alt=""
            @error="missingPreview.push(style)"
          />
          <Download v-else-if="!available(style)" aria-hidden="true" />
          <ImageOff v-else aria-hidden="true" />
        </div>
        <div class="spring-label">
          <span class="spring-radio" aria-hidden="true"
            ><Check v-if="selected === style" :size="12" :stroke-width="3"
          /></span>
          <span>{{
            style === 'springOfTheGoat'
              ? paperThemeName
              : t('settings.mascotSnowySpringFestival')
          }}</span>
          <small v-if="!available(style)">{{ t('settings.marketPackMissing') }}</small>
          <small v-else-if="style === activeStyle">{{ t('settings.marketInUse') }}</small>
        </div>
      </label>
    </div>
    <div v-else class="christmas-offer" data-testid="christmas-theme-offer">
      <div class="christmas-offer__stage">
        <ChristmasSnowfall layer="front" />
        <ChristmasHero class="christmas-offer__art" :animated="settings.settings?.petAnimations" />
      </div>
    </div>
    <p class="mt-2 text-[11.5px] text-[var(--text-tertiary)]">
      {{ t('seasonalTheme.christmasHint') }}
    </p>
    <p v-if="failed" role="alert" class="mt-2 text-[12px] text-[var(--error)]">
      {{ t('seasonalTheme.switchFailed') }}
    </p>
    <template #footer>
      <Button
        variant="secondary"
        size="sm"
        :data-testid="spring ? 'spring-theme-decline' : 'christmas-theme-decline'"
        :disabled="switching"
        @click="close"
      >
        {{ t('seasonalTheme.christmasDecline') }}
      </Button>
      <Button
        variant="primary"
        size="sm"
        :data-testid="spring ? 'spring-theme-accept' : 'christmas-theme-accept'"
        :loading="switching"
        :disabled="switching || (spring && selected === activeStyle && available(selected))"
        @click="accept"
      >
        {{ buttonLabel }}
      </Button>
    </template>
  </Dialog>
</template>

<style scoped>
.spring-offer {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.spring-choice {
  position: relative;
  overflow: hidden;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-md);
  cursor: pointer;
}
.spring-choice:hover,
.spring-choice.selected {
  border-color: var(--accent-solid);
}
.spring-choice.selected {
  box-shadow: 0 0 0 1px var(--accent-solid);
  background: var(--bg-hover);
}
.spring-choice:has(:focus-visible) {
  outline: 2px solid var(--accent-solid);
  outline-offset: 3px;
}
.spring-choice input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: inherit;
}
.spring-preview {
  display: grid;
  grid-template-rows: minmax(0, 1fr);
  place-items: center;
  aspect-ratio: 8 / 5;
  background: var(--bg-hover);
  color: var(--text-tertiary);
}
.spring-preview img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.spring-label {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 10px;
  font-weight: 500;
  font-size: 13px;
}
.spring-label small {
  margin-left: auto;
  color: var(--text-secondary);
  font-weight: 400;
}
.spring-radio {
  display: grid;
  place-items: center;
  flex: 0 0 16px;
  height: 16px;
  border-radius: 50%;
  border: 1px solid var(--border-default);
}
.selected .spring-radio {
  color: white;
  border-color: var(--accent-solid);
  background: var(--accent-solid);
}
@media (max-width: 490px) {
  .spring-offer {
    grid-template-columns: 1fr;
  }
  .spring-preview {
    max-height: 22vh;
    width: 100%;
  }
  .spring-preview img {
    max-height: 22vh;
  }
}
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
