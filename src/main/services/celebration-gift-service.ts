import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { loadPiCodingAgent } from '../agent/pi-sdk'
import { loadManagedProviderKeys } from '../pi/managed-provider-keys'
import { APP_LANGUAGE_LABELS } from '@shared/constants/language'
import { CHATGPT_PROVIDER_PREFIX } from '@shared/providers/account-management'
import { FREE_PROVIDER_KEY } from '@shared/providers/free-models'
import { getSupportedThinkingLevels } from '@shared/thinking/levels'
import { giftCollectibleSchema, giftGreetingSchema } from '@shared/schemas/ipc'
import type {
  GiftCollectible,
  GiftGreeting,
  GenerateGiftInput,
  GiftOccasion
} from '@shared/workspace/celebration-gift'
import type { PiConfigService } from '../pi/config-service'
import type { ChatGptAccounts } from './chatgpt-accounts'
import type { FreeModelService } from './free-models/free-model-service'
import { JsonStore } from './storage'

const GENERATION_TIMEOUT_MS = 60_000

const GIFT_TEMPLATES = {
  birthday: {
    prefix: 'PH-0801',
    prompt: [
      "The occasion is Pi-Harness's birthday on August 1. To celebrate, Pi-Harness gives the user a virtual mystery gift.",
      "The gift is for the user: write Pi-Harness's blessing for the user, not a birthday wish to Pi-Harness, and do not treat the day as the user's birthday.",
      'If the user wishes Pi-Harness a happy birthday, you may thank them in a few words before turning to your wishes for them.',
      'Do not invent an anniversary number.'
    ]
  },
  christmas: {
    prefix: 'PH-1225',
    prompt: [
      'Pi-Harness gives the user a virtual Christmas mystery gift for December 25.',
      "Write Pi-Harness's Christmas blessing for the user: wish them a merry Christmas and good things in the season ahead.",
      'Where it fits the request, use one gentle seasonal image such as evergreen branches, candlelight, or a snowy night.',
      'Do not assume the user’s beliefs, traditions, or weather.'
    ]
  }
} satisfies Record<GiftOccasion, { prefix: string; prompt: string[] }>

export function giftInstructions(occasion: GiftOccasion, locale: GenerateGiftInput['locale']): string {
  return [
    ...GIFT_TEMPLATES[occasion].prompt,
    `Use the language of the user's request, with ${APP_LANGUAGE_LABELS[locale]} as the fallback.`,
    'Write as Pi-Harness in the first person and speak to the user directly as "you".',
    'Create a short, original keepsake title and a warm note of one or two sentences that wishes the user well.',
    'Where the user mentions their work, projects, or interests, tie the wish to them, and use the message only as context for the greeting. Keep the output format below.',
    'Do not invent facts about the user, claim the occasion falls on today, or promise anything of monetary value.',
    'Return only a JSON object with two plain-text string fields: title (1–48 characters) and note (1–480 characters).'
  ].join(' ')
}

export class CelebrationGiftService {
  private readonly stores: Record<GiftOccasion, JsonStore<{ collectible: GiftCollectible | null }>>

  constructor(
    directory: string,
    private readonly config: Pick<PiConfigService, 'getActiveModel' | 'modelsPath'>,
    private readonly chatGpt: Pick<ChatGptAccounts, 'list' | 'fetchResponses'>,
    private readonly freeModels: Pick<FreeModelService, 'assertSelectable' | 'registration'>
  ) {
    this.stores = {
      birthday: new JsonStore(path.join(directory, 'birthday-collectible.json'), { collectible: null }),
      christmas: new JsonStore(path.join(directory, 'christmas-collectible.json'), { collectible: null })
    }
  }

  async get(occasion: GiftOccasion): Promise<GiftCollectible | null> {
    const result = giftCollectibleSchema.safeParse((await this.stores[occasion].read()).collectible)
    return result.success ? result.data : null
  }

  async save(occasion: GiftOccasion, greeting: GiftGreeting): Promise<GiftCollectible> {
    const saved = await this.stores[occasion].mutate({
      apply: (current) => {
        const existing = giftCollectibleSchema.safeParse(current.collectible)
        if (existing.success) return current
        return {
          ...current,
          collectible: {
            ...greeting,
            id: `${GIFT_TEMPLATES[occasion].prefix}-${randomBytes(4).toString('hex').toUpperCase()}`,
            collectedAt: new Date().toISOString()
          }
        }
      }
    })
    return giftCollectibleSchema.parse(saved.collectible)
  }

  async generate({
    occasion,
    locale,
    message,
    model: selected
  }: GenerateGiftInput): Promise<GiftGreeting | null> {
    try {
      const { providerKey, modelId } = selected ?? (await this.config.getActiveModel())
      if (!providerKey || !modelId) return null

      const signal = AbortSignal.timeout(GENERATION_TIMEOUT_MS)
      const { ModelRuntime } = await loadPiCodingAgent()
      const modelsPath = this.config.modelsPath()
      const agentDir = path.dirname(modelsPath)
      const runtime = await ModelRuntime.create({
        authPath: path.join(agentDir, 'auth.json'),
        modelsPath,
        signal
      })
      const unavailable = await loadManagedProviderKeys(runtime, agentDir)
      if (unavailable.has(providerKey)) return null

      if (providerKey.startsWith(CHATGPT_PROVIDER_PREFIX)) {
        const account = (await this.chatGpt.list()).find(
          (candidate) => candidate.id === providerKey
        )
        if (!account) return null
        const { createChatGptProvider } =
          await import('../../../resources/desktop-extension/chatgpt-provider.mjs')
        runtime.registerNativeProvider(
          createChatGptProvider(account, (id: string, model: string, init?: RequestInit) =>
            this.chatGpt.fetchResponses(id, model, init)
          )
        )
      } else if (providerKey === FREE_PROVIDER_KEY) {
        await this.freeModels.assertSelectable(modelId)
        const registration = await this.freeModels.registration()
        if (!registration) return null
        runtime.registerProvider(FREE_PROVIDER_KEY, registration)
      }

      const model = runtime.getModel(providerKey, modelId)
      if (!model) return null
      const levels = model.reasoning ? getSupportedThinkingLevels(model.thinkingLevelMap) : []
      const reasoning = levels.includes('low') ? 'low' : levels.find((level) => level !== 'off')

      const response = await runtime.completeSimple(
        model,
        {
          systemPrompt: giftInstructions(occasion, locale),
          messages: [{ role: 'user', content: message, timestamp: Date.now() }]
        },
        {
          signal,
          timeoutMs: GENERATION_TIMEOUT_MS,
          maxRetries: 0,
          maxTokens: model.reasoning ? 2_048 : 512,
          reasoning,
          ...(reasoning === 'low' ? { thinkingBudgets: { low: 256 } } : {})
        }
      )
      if (response.errorMessage || response.stopReason !== 'stop') return null
      const text = response.content
        .flatMap((block) => (block.type === 'text' ? [block.text] : []))
        .join('')
        .trim()
        .replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1')
      const result = giftGreetingSchema.safeParse(JSON.parse(text))
      return result.success ? result.data : null
    } catch {
      return null
    }
  }
}
