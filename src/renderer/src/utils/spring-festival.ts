import { computed, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { festivalMessages } from '@renderer/i18n/festival'

const zodiac = [
  'rat',
  'ox',
  'tiger',
  'rabbit',
  'dragon',
  'snake',
  'horse',
  'goat',
  'monkey',
  'rooster',
  'dog',
  'pig'
] as const

// Decorations and greetings follow the local civil year, even before Lunar New Year.
export function zodiacForYear(year: number) {
  const offset = (year - 2020) % zodiac.length
  return zodiac[(offset + zodiac.length) % zodiac.length]
}

const year = shallowRef(new Date().getFullYear())
export const springAnimal = computed(() => zodiacForYear(year.value))
export const lanternCharacter = computed(() => festivalMessages['zh-CN'].zodiac[springAnimal.value][0])

export function syncSpringYear() {
  year.value = new Date().getFullYear()
}

export function useSpringFestival() {
  syncSpringYear()
  const { t } = useI18n()
  const zodiacYear = computed(() => t(`festival.zodiac.${springAnimal.value}`))
  const greeting = computed(() =>
    t('festival.yearGreeting', { year: year.value, zodiac: zodiacYear.value })
  )
  const paperThemeName = computed(() =>
    t('settings.mascotSpringOfTheGoat', { zodiac: zodiacYear.value })
  )
  return { greeting, paperThemeName }
}
