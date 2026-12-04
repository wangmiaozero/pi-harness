import type { AppLocale } from '../constants/language'

export const GIFT_OCCASIONS = ['birthday', 'christmas'] as const
export type GiftOccasion = (typeof GIFT_OCCASIONS)[number]

export interface GiftGreeting {
  title: string
  note: string
}

export interface GiftCollectible extends GiftGreeting {
  id: string
  collectedAt: string
}

export interface GenerateGiftInput {
  occasion: GiftOccasion
  locale: AppLocale
  message: string
  model?: { providerKey: string; modelId: string }
}

export const MAX_CELEBRATION_CHAT_INPUT_LENGTH = 180

const birthday = /生日|誕生日|생일|birthday|д[её]нь рождения|anniversaire|geburtstag/i
const christmas = /圣诞|聖誕|クリスマス|크리스마스|\bchristmas\b|\bxmas\b|рождеств|noël|weihnacht/i
const christmasGreeting =
  /圣诞快乐|聖誕快樂|メリークリスマス|메리 크리스마스|merry christmas|happy christmas|с рождеством|joyeux noël|frohe weihnachten/i
const directChristmasRequest =
  /^(?:(?:(?:可以|能不能|能)?[给給送]我(?:一?[个個份])?|我想要(?:一?[个個份])?)(?:圣诞节?|聖誕節?)(?:神[秘祕])?[礼禮][盒物包](?:吗|嗎|吧)?|(?:can|could|may) i (?:have|get|open|claim) (?:a|the|my) christmas (?:gift|present|mystery box))[!?！?？。]*$/i
const product = /\bpi[ -]*harness\b/i
const gift =
  /礼[盒物包]|禮[盒物包]|彩[蛋彈]|[驚惊]喜|プレゼント|ギフト|선물|\b(?:gift|present|surprise|mystery box)\b|подар|сюрприз|cadeau|surprise|geschenk|überraschung/i
const recipient =
  /[你您](?:的)?生日|生日快[乐樂]|お誕生日おめでとう|생일 축하|\byour birthday\b|\bhappy birthday\b|твой день рождения|с дн[её]м рождения|ton anniversaire|joyeux anniversaire|dein geburtstag|alles gute zum geburtstag/i
const request =
  /给我|給我|送我|发我|發我|来一[个份]|來一[個份]|我想[要領领收]|可以[要領领收]|有(?:[没沒]有)?[個个]?神[秘祕]|ください|くれる|もらえ|주세요|줄래|받을|\b(?:can|could|may|would) i (?:have|get|open|claim)\b|\b(?:give|send|show) me\b|(?:дай|можно|получить)|(?:peux|puis|donne|offre)[ -]|(?:kann|könnte|schenk|gib)[ -]/i
const dateQuestion =
  /哪(?:一)?天|(?:哪|几|幾)[月日号號]|什么(?:日期|时候)|什麼(?:日期|時候)|いつ|何月何日|언제|몇 월|\bwhen\b|\bwhat date\b|\bwhat day\b|когда|какого числа|quand|quelle date|wann|welchem datum/i

export function celebrationChatIntent(input: string): GiftOccasion | 'birthday-date' | null {
  const trimmed = input.trim()
  if (trimmed.length > MAX_CELEBRATION_CHAT_INPUT_LENGTH) return null
  const text = trimmed.normalize('NFKC')
  if (
    text.length > MAX_CELEBRATION_CHAT_INPUT_LENGTH ||
    /[\r\n\0`「」『』“”"]/.test(text) ||
    /^[/@]/.test(text)
  )
    return null
  const hasGift = gift.test(text)
  const requestedGift = hasGift && request.test(text)
  const addressesPi = product.test(text)
  if (birthday.test(text) && (addressesPi || recipient.test(text))) {
    if (requestedGift) return 'birthday'
    if (!hasGift && dateQuestion.test(text)) return 'birthday-date'
  }
  if (christmas.test(text) && requestedGift &&
      (addressesPi || christmasGreeting.test(text) || directChristmasRequest.test(text)))
    return 'christmas'
  return null
}
