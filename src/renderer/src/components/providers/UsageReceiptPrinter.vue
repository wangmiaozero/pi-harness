<script setup lang="ts">
import { ref, watch } from 'vue'
import { Check, Copy, Download, Printer, RotateCcw, Store } from '@lucide/vue'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'
import { APP_NAME, PROJECT_REPOSITORY_URL } from '@shared/constants'
import { getApi } from '@renderer/composables/useApi'
import Button from '@renderer/components/ui/Button.vue'
import Dialog from '@renderer/components/ui/Dialog.vue'
import repositoryQr from '@renderer/assets/pi-harness-repository.svg?inline'
import ReceiptSoundPicker from './ReceiptSoundPicker.vue'
import { downloadReceipt } from './receipt-image'
import './usage-slip.css'

export interface UsageReceipt {
  issued: string
  range: string
  provider: string
  model: string
  requests: string
  input: string
  output: string
  cacheRead: string
  cacheWrite: string
  unclassified: string
  reasoning: string
  unreported: string
  tokens: string
  cost: string
  models: { label: string; tokens: string }[]
  moreModels: boolean
  providers: { label: string; tokens: string; cost: string }[]
}
defineProps<{ receipt: UsageReceipt }>()
const emit = defineEmits<{ close: [] }>()
const { t } = useI18n()
const paper = ref<HTMLElement>()
const feed = ref(0)
const printing = ref(false)
const saving = ref(false)
const soundPicker = ref<InstanceType<typeof ReceiptSoundPicker>>()

// A new paper is mounted on open and replay, even with reduced motion.
// Switching back from print media can restart CSS animations without a new paper.
watch(paper, (sheet) => {
  if (sheet) void soundPicker.value?.play()
})

async function download() {
  if (!paper.value || printing.value || saving.value) return
  saving.value = true
  try {
    await downloadReceipt(paper.value)
  } catch {
    toast.error(t('diagnostics.exportFailed'))
  } finally {
    saving.value = false
  }
}

function replay() {
  paper.value?.closest('.receipt-scroll')?.scrollTo({ top: 0 })
  feed.value++
}

async function copy() {
  if (!paper.value) return
  try {
    await getApi().system.copyText(paper.value.innerText)
    toast.success(t('diagnostics.copied'))
  } catch {
    toast.error(t('diagnostics.copyFailed'))
  }
}

async function openRepository() {
  try {
    await getApi().system.openProjectLink('repository')
  } catch {
    toast.error(t('common.failed'))
  }
}

function printReceipt() {
  void soundPicker.value?.play()
  window.print()
}
</script>

<template>
  <Dialog
    :open="true"
    :title="t('tokenUsage.receipt')"
    close-on-escape
    body-class="receipt-scroll overflow-y-auto"
    @update:open="!$event && emit('close')"
  >
    <template #toolbar>
      <ReceiptSoundPicker ref="soundPicker" />
    </template>
    <div class="thermal-printer" :class="{ feeding: printing }" data-testid="usage-printer">
      <div class="status-card">
        <span class="status-icon"><Check :size="15" aria-hidden="true" /></span>
        <div class="min-w-0">
          <h3 class="truncate text-xs font-semibold">{{ t('tokenUsage.overview') }}</h3>
          <p class="truncate text-[11px] text-[var(--text-secondary)]">
            {{ receipt.provider }} · {{ receipt.range }}
          </p>
        </div>
        <span class="status" role="status">{{
          t(printing ? 'tokenUsage.feeding' : 'tokenUsage.ready')
        }}</span>
      </div>
      <div class="housing" aria-hidden="true">
        <div class="controls">
          <Printer :size="20" />
          <span>POS-8000</span>
          <span class="status">{{ printing ? 'FEED' : 'ONLINE' }}</span>
        </div>
        <div class="slot" aria-hidden="true" />
      </div>

      <div class="chute">
        <article
          :key="feed"
          ref="paper"
          class="usage-slip"
          data-testid="usage-receipt"
          @animationstart.self="printing = true"
          @animationend.self="printing = false"
          @animationcancel.self="printing = false"
        >
          <header>
            <Store :size="14" aria-hidden="true" />
            <strong>{{ APP_NAME.toLowerCase() }}</strong>
            <h3>{{ t('tokenUsage.receipt') }}</h3>
          </header>
          <dl>
            <div>
              <dt>{{ t('providerAccounts.range') }}</dt>
              <dd>{{ receipt.range }}</dd>
            </div>
            <div>
              <dt>{{ t('providerAccounts.providerFilter') }}</dt>
              <dd>{{ receipt.provider }}</dd>
            </div>
            <div v-if="receipt.model">
              <dt>{{ t('providerAccounts.modelFilter') }}</dt>
              <dd>{{ receipt.model }}</dd>
            </div>
          </dl>
          <table v-if="receipt.providers.length">
            <thead>
              <tr>
                <th>{{ t('providers.title') }}</th>
                <th>{{ t('providerAccounts.metrics.tokens') }}</th>
                <th>{{ t('providerAccounts.metrics.cost') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(row, index) in receipt.providers" :key="index">
                <td>{{ row.label }}</td>
                <td>{{ row.tokens }}</td>
                <td>{{ row.cost }}</td>
              </tr>
            </tbody>
          </table>
          <dl v-if="receipt.models.length" class="model-lines" data-testid="receipt-models">
            <div class="model-heading">
              <dt>
                {{
                  receipt.moreModels
                    ? t('tokenUsage.topModels', { count: receipt.models.length })
                    : t('providerAccounts.byModel')
                }}
              </dt>
              <dd>{{ t('providerAccounts.metrics.tokens') }}</dd>
            </div>
            <div v-for="(item, index) in receipt.models" :key="index">
              <dt>{{ item.label }}</dt>
              <dd>{{ item.tokens }}</dd>
            </div>
          </dl>
          <dl>
            <div>
              <dt>{{ t('tokenUsage.requests') }}</dt>
              <dd>{{ receipt.requests }}</dd>
            </div>
            <template
              v-for="key in ['input', 'output', 'cacheRead', 'cacheWrite'] as const"
              :key="key"
            >
              <div>
                <dt>{{ t(`providerAccounts.metrics.${key}`) }}</dt>
                <dd>{{ receipt[key] }}</dd>
              </div>
              <div v-if="key === 'output' && receipt.reasoning" class="reasoning">
                <dt>{{ t('tokenUsage.reasoning') }}</dt>
                <dd>{{ receipt.reasoning }}</dd>
              </div>
            </template>
            <div v-if="receipt.unclassified">
              <dt>{{ t('tokenUsage.unclassified') }}</dt>
              <dd>{{ receipt.unclassified }}</dd>
            </div>
          </dl>
          <dl class="totals">
            <div>
              <dt>{{ t('tokenUsage.title') }}</dt>
              <dd>{{ receipt.tokens }}</dd>
            </div>
            <div>
              <dt>{{ t('providerAccounts.metrics.cost') }}</dt>
              <dd>{{ receipt.cost }}</dd>
            </div>
          </dl>
          <footer>
            <div class="codes">
              <div>
                <svg
                  class="barcode"
                  aria-hidden="true"
                  preserveAspectRatio="none"
                  viewBox="0 0 160 40"
                  fill="currentColor"
                >
                  <rect x="0" y="0" width="3" height="40" />
                  <rect x="5" y="0" width="1.5" height="40" />
                  <rect x="9" y="0" width="4" height="40" />
                  <rect x="15" y="0" width="2" height="40" />
                  <rect x="19" y="0" width="1" height="40" />
                  <rect x="22" y="0" width="3" height="40" />
                  <rect x="27" y="0" width="1.5" height="40" />
                  <rect x="31" y="0" width="5" height="40" />
                  <rect x="38" y="0" width="2" height="40" />
                  <rect x="42" y="0" width="1" height="40" />
                  <rect x="45" y="0" width="4" height="40" />
                  <rect x="51" y="0" width="2" height="40" />
                  <rect x="55" y="0" width="1.5" height="40" />
                  <rect x="58" y="0" width="3" height="40" />
                  <rect x="63" y="0" width="5" height="40" />
                  <rect x="70" y="0" width="1.5" height="40" />
                  <rect x="73" y="0" width="3" height="40" />
                  <rect x="78" y="0" width="2" height="40" />
                  <rect x="82" y="0" width="4" height="40" />
                  <rect x="88" y="0" width="1.5" height="40" />
                  <rect x="92" y="0" width="3" height="40" />
                  <rect x="97" y="0" width="1" height="40" />
                  <rect x="100" y="0" width="4" height="40" />
                  <rect x="106" y="0" width="2" height="40" />
                  <rect x="110" y="0" width="3" height="40" />
                  <rect x="115" y="0" width="1.5" height="40" />
                  <rect x="118" y="0" width="5" height="40" />
                  <rect x="125" y="0" width="2" height="40" />
                  <rect x="129" y="0" width="1" height="40" />
                  <rect x="132" y="0" width="4" height="40" />
                  <rect x="138" y="0" width="2" height="40" />
                  <rect x="142" y="0" width="1.5" height="40" />
                  <rect x="145" y="0" width="3" height="40" />
                  <rect x="150" y="0" width="2" height="40" />
                  <rect x="154" y="0" width="4" height="40" />
                  <rect x="159" y="0" width="1" height="40" />
                </svg>
                <time>{{ receipt.issued }}</time>
              </div>
              <img :src="repositoryQr" width="74" height="74" alt="" />
            </div>
            <p v-if="receipt.unreported">
              {{ t('tokenUsage.unreported', { count: receipt.unreported }) }}
            </p>
            <p>{{ t('tokenUsage.estimateNote') }}</p>
            <button type="button" class="repository" @click="openRepository">
              {{ PROJECT_REPOSITORY_URL }}
            </button>
          </footer>
          <svg aria-hidden="true" class="serration" preserveAspectRatio="none" viewBox="0 0 100 10">
            <polygon
              fill="#f9f9f8"
              points="0,0 5,10 10,0 15,10 20,0 25,10 30,0 35,10 40,0 45,10 50,0 55,10 60,0 65,10 70,0 75,10 80,0 85,10 90,0 95,10 100,0"
            />
          </svg>
        </article>
      </div>
    </div>
    <template #footer>
      <Button
        size="sm"
        :disabled="printing || saving"
        :title="t('tokenUsage.replay')"
        :aria-label="t('tokenUsage.replay')"
        @click="replay"
      >
        <RotateCcw :size="14" aria-hidden="true" />
      </Button>
      <Button size="sm" :title="t('common.copy')" :aria-label="t('common.copy')" @click="copy">
        <Copy :size="14" aria-hidden="true" />
      </Button>
      <Button size="sm" :disabled="printing" @click="printReceipt">
        <Printer :size="14" aria-hidden="true" />{{ t('tokenUsage.print') }}
      </Button>
      <Button
        size="sm"
        variant="primary"
        :disabled="printing"
        :loading="saving"
        data-testid="usage-receipt-download"
        @click="download"
      >
        <Download :size="14" aria-hidden="true" />{{ t('workspace.imageDownload') }}
      </Button>
    </template>
  </Dialog>
</template>

<style scoped>
/* Adapted from EasyUI's Payment Receipt Printer. See THIRD_PARTY_NOTICES.md. */
.thermal-printer {
  --indicator: var(--success);
  max-width: 360px;
  margin: 6px auto 0;
  font-family: var(--font-mono);
}
.thermal-printer.feeding {
  --indicator: var(--warning);
}
:global([role='dialog']:has(.thermal-printer)) {
  background: rgb(from var(--bg-surface-raised) r g b / max(alpha, 0.96));
}
.status-card,
.controls,
.status {
  display: flex;
  align-items: center;
  gap: 8px;
}
.status-card {
  margin-bottom: 12px;
  padding: 10px 12px;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-sm);
  background: var(--bg-surface);
  color: var(--text-primary);
  font-family: var(--font-sans);
  box-shadow: var(--shadow-sm);
}
.status-icon {
  display: grid;
  place-items: center;
  flex: none;
  width: 28px;
  aspect-ratio: 1;
  color: var(--success);
  background: var(--success-tint);
  border: 1px solid color-mix(in srgb, var(--success) 30%, transparent);
  border-radius: 50%;
}
.status {
  flex: none;
  margin-left: auto;
  font: 10px var(--font-mono);
  color: var(--text-secondary);
}
.status::before {
  content: '';
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--indicator);
}
.housing {
  --shell: rgb(from var(--bg-surface) r g b / 1);
  --rim: color-mix(in srgb, var(--accent) 24%, var(--border-strong));
  padding: 14px;
  border: 1px solid var(--rim);
  border-radius: var(--radius-md);
  color: var(--text-primary);
  background: linear-gradient(
    color-mix(in srgb, var(--accent) 6%, var(--shell)),
    color-mix(in srgb, var(--accent) 12%, var(--shell)) 65%,
    color-mix(in srgb, var(--text-primary) 12%, var(--shell))
  );
  box-shadow:
    inset 0 1px 1px color-mix(in srgb, var(--bg-surface-raised) 60%, white 15%),
    inset 0 -3px 2px color-mix(in srgb, var(--rim) 55%, transparent),
    0 7px 16px color-mix(in srgb, var(--accent) 13%, transparent),
    var(--shadow-sm);
}
.controls {
  padding-bottom: 8px;
  margin-bottom: 8px;
  border-bottom: 1px solid var(--rim);
  font-size: 11px;
  font-weight: 500;
}
.controls > svg {
  padding: 3px;
  border-radius: var(--radius-xs);
  color: var(--accent);
  background: var(--bg-surface-raised);
  border: 1px solid var(--rim);
}
.controls .status {
  padding: 3px 8px;
  border-radius: var(--radius-sm);
  color: var(--text-primary);
  font-size: 9px;
  background: var(--bg-surface);
  border: 1px solid var(--border-strong);
  box-shadow: inset 0 1px 2px var(--border-subtle);
}
.controls .status::before {
  width: 6px;
  height: 6px;
  box-shadow: 0 0 6px color-mix(in srgb, var(--indicator) 55%, transparent);
}
.slot {
  height: 12px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--rim);
  background:
    linear-gradient(90deg, transparent, var(--accent), transparent) center / 75% 1px no-repeat,
    color-mix(in srgb, var(--accent) 18%, black);
  box-shadow:
    inset 0 2px 4px #000a,
    0 1px var(--bg-surface-raised);
}
.chute {
  position: relative;
  margin: -4px 4% 0;
  overflow: clip;
  padding-bottom: 9px;
  filter: drop-shadow(0 6px 6px #0002);
}
.chute::after {
  content: '';
  position: absolute;
  inset: 0 0 auto;
  height: 13px;
  background: linear-gradient(#0007, transparent);
  pointer-events: none;
}
@media screen and (prefers-reduced-motion: no-preference) {
  .usage-slip {
    animation: feed 2.4s linear both;
  }
  .feeding .chute::before {
    content: '';
    position: absolute;
    z-index: 1;
    inset: 0 auto auto 0;
    width: 24%;
    height: 3px;
    background: linear-gradient(90deg, transparent, var(--accent), transparent);
    animation: cut 220ms 2.1s ease-in-out both;
  }
  .feeding .housing {
    animation: motor 180ms ease-in-out infinite;
  }
  .feeding .status::before {
    animation: pulse 480ms alternate infinite;
  }
}
@keyframes feed {
  from {
    transform: translateY(calc(-100% - 8px));
  }
  8% {
    transform: translateY(-98%);
  }
  88% {
    transform: translateY(-3px);
  }
  to {
    transform: translateY(0);
  }
}
@keyframes cut {
  from {
    transform: translateX(-100%);
  }
  to {
    transform: translateX(440%);
  }
}
@keyframes motor {
  25% {
    transform: translateX(-0.4px);
  }
  75% {
    transform: translateX(0.4px);
  }
}
@keyframes pulse {
  to {
    opacity: 0.45;
  }
}
</style>

<style>
@media print {
  /* Only the paper participates in print layout, including when the dashboard is expanded. */
  html:has(.usage-slip),
  body:has(.usage-slip) {
    height: auto !important;
    overflow: visible !important;
    background: white !important;
    color-scheme: light;
  }
  body:has(.usage-slip) > :not(:has(.usage-slip)),
  body :has(.usage-slip) > :not(:has(.usage-slip), .usage-slip) {
    display: none !important;
  }
  body :has(.usage-slip) {
    display: contents !important;
    animation: none !important;
  }
  body .usage-slip {
    margin: 0 auto;
    padding: 0;
    width: min(100%, 72mm);
    background: white;
    color: black;
  }
  .usage-slip::before,
  .usage-slip .serration,
  .chute::after,
  .chute::before {
    display: none;
  }
}
</style>
