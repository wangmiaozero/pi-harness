<script setup lang="ts">
import { ref, watch } from 'vue'
import { Scaling } from '@lucide/vue'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'
import Button from '@renderer/components/ui/Button.vue'
import Dialog from '@renderer/components/ui/Dialog.vue'
import Input from '@renderer/components/ui/Input.vue'
import Textarea from '@renderer/components/ui/Textarea.vue'
import { imageOptions } from '@renderer/i18n/image-options'
import { CUSTOM_RATIOS, type CustomImageMode } from './modes'
import { useImageStudio } from './store'

const open = defineModel<boolean>('open', { required: true })
const { t } = useI18n()
const { t: optionText } = useI18n({ useScope: 'local', messages: imageOptions })
const studio = useImageStudio()
const empty: CustomImageMode = { name: '', instructions: '', ratio: 'auto' }
const draft = ref({ ...empty })

watch(open, (visible) => {
  if (visible) draft.value = { ...(studio.customMode ?? empty) }
})

function save() {
  try {
    studio.saveCustomMode(draft.value)
    open.value = false
  } catch {
    toast.error(t('common.failed'))
  }
}
</script>

<template>
  <Dialog
    v-model:open="open"
    :title="optionText('customTitle')"
    :description="optionText('customNote')"
    wide
    close-on-escape
  >
    <div class="grid gap-3">
      <Input v-model="draft.name" :label="optionText('customName')" :maxlength="40" />
      <Textarea
        v-model="draft.instructions"
        :label="optionText('customInstructions')"
        :placeholder="optionText('customExample')"
        :maxlength="2000"
        :rows="4"
      />
      <fieldset>
        <legend class="mb-1 text-[11.5px] font-medium text-[var(--text-secondary)]">
          {{ optionText('customRatio') }}
        </legend>
        <div class="grid grid-cols-6 gap-1.5 max-[500px]:grid-cols-3">
          <label v-for="ratio in CUSTOM_RATIOS" :key="ratio" class="ratio-choice">
            <input
              v-model="draft.ratio"
              type="radio"
              class="sr-only"
              name="image-ratio"
              :value="ratio"
            />
            <span class="grid size-5 place-items-center" aria-hidden="true">
              <Scaling v-if="ratio === 'auto'" class="size-4" />
              <span
                v-else
                class="rounded-[3px] border-[1.5px] border-current"
                :class="ratio === '9:16' || ratio === '2:3' ? 'h-full' : 'w-full'"
                :style="{ aspectRatio: ratio.replace(':', '/') }"
              />
            </span>
            {{ ratio === 'auto' ? t('imageStudio.qualities.auto') : ratio }}
          </label>
        </div>
      </fieldset>
    </div>
    <template #footer>
      <Button type="button" variant="ghost" @click="open = false">{{ t('common.cancel') }}</Button>
      <Button
        type="button"
        variant="primary"
        :disabled="studio.running || (!draft.instructions.trim() && draft.ratio === 'auto')"
        @click="save"
        >{{ optionText('customApply') }}</Button
      >
    </template>
  </Dialog>
</template>

<style scoped>
.ratio-choice {
  display: flex;
  min-width: 0;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  gap: 6px;
  padding: 9px 2px;
  border: 1px solid var(--control-border);
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
  font-size: 12px;
  text-align: center;
  overflow-wrap: anywhere;
  cursor: pointer;
}
.ratio-choice:hover {
  background: var(--bg-hover);
}
.ratio-choice:has(:checked) {
  border-color: var(--accent);
  color: var(--accent);
  background: var(--accent-tint);
}
.ratio-choice:focus-within {
  box-shadow: var(--focus-ring);
}
</style>
