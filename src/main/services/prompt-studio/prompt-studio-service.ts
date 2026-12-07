/**
 * Prompt Studio — turns a plain description into one model-native prompt.
 *
 * The rules of the target model live in the shared spec library; this service
 * only selects the spec, assembles the system prompt, calls the active chat
 * model once and validates the JSON the model returns. No files are written and
 * no request is retried beyond the SDK's own retry.
 */

import { homedir } from 'node:os'
import { loadPiCodingAgent } from '../../agent/pi-sdk'
import { loadManagedProviderKeys } from '../../pi/managed-provider-keys'
import { AgentError, ValidationError } from '../errors'
import { inspectRuntimeError } from '@shared/workspace/runtime-error'
import { APP_LANGUAGE_LABELS, type AppLocale } from '@shared/constants/language'
import { resolveModelInput } from '@shared/constants/provider-presets'
import { getSupportedThinkingLevels } from '@shared/thinking/levels'
import { resolvePromptSpec } from '@shared/prompt-studio/specs'
import type {
  PromptModelSpec,
  PromptStudioAdjustInput,
  PromptStudioDraft,
  PromptStudioGenerateInput,
  PromptStudioImage,
  PromptStudioResult,
  PromptStudioWriterModel
} from '@shared/prompt-studio/types'
import type { PiConfigService } from '../../pi/config-service'

const GENERATION_TIMEOUT_MS = 120_000
const MAX_HISTORY = 12
const MAX_FIELD = 8_000

export interface PromptCompletionRequest {
  system: string
  user: string
  images: PromptStudioImage[]
  /** Writer chosen in the UI; omitted means the active chat model. */
  model?: PromptStudioWriterModel
}

export interface PromptCompletion {
  text: string
  providerKey: string
  modelId: string
}

/** Injectable so tests never touch the Pi SDK or a provider. */
export type PromptCompleter = (request: PromptCompletionRequest) => Promise<PromptCompletion>

export class PromptStudioService {
  constructor(
    private readonly config: Pick<PiConfigService, 'getActiveModel' | 'modelsPath'>,
    private readonly complete: PromptCompleter = createModelCompleter(config)
  ) {}

  /** First pass: description -> one complete prompt. */
  async generate(input: PromptStudioGenerateInput): Promise<PromptStudioResult> {
    const spec = resolvePromptSpec(input.modelSlug)
    const target = targetLanguage(input.targetLanguage)
    const images = input.images ?? []
    const completion = await this.complete({
      system: buildPromptSystem(spec, target, images.length > 0),
      user: `【需求】\n${input.description.trim()}\n\n请按上面的规范写出这个模型的提示词，只输出 JSON。`,
      images,
      ...(input.writer ? { model: input.writer } : {})
    })
    return this.toResult(spec, completion, parsePromptOutput(completion.text))
  }

  /** Follow-up: keep the current result and apply one change instruction. */
  async adjust(input: PromptStudioAdjustInput): Promise<PromptStudioResult> {
    const spec = resolvePromptSpec(input.modelSlug)
    const target = targetLanguage(input.targetLanguage)
    const images = input.images ?? []
    const completion = await this.complete({
      system: `${buildPromptSystem(spec, target, images.length > 0)}${ADJUST_RULES}`,
      user: buildAdjustUser(input),
      images,
      ...(input.writer ? { model: input.writer } : {})
    })
    return this.toResult(spec, completion, parsePromptOutput(completion.text))
  }

  private toResult(
    spec: PromptModelSpec,
    completion: PromptCompletion,
    draft: PromptStudioDraft
  ): PromptStudioResult {
    return {
      ...draft,
      spec: { slug: spec.slug, name: spec.name, kind: spec.kind },
      model: { providerKey: completion.providerKey, modelId: completion.modelId }
    }
  }
}

export function buildPromptSystem(
  spec: PromptModelSpec,
  languageLabel: string,
  hasImages = false
): string {
  return [
    '你是一名提示词工程师。用户会给你一段中文或英文的画面描述，你要按目标模型的原生语法写出可直接使用的提示词。',
    '',
    '硬规则：',
    '- 提示词正文使用英文；只有「画内要渲染的文字」保留原文并用双引号包住。如果规范明确说明该模型的中文更准，且画面依赖中文内容，可以用中文写主体描述。',
    '- 严格按下面的模型规范写：标签型只写该风格真实存在的词；自然语言型写完整句子；视频模型按它的分层公式写。质量词、负面词、参数只在该规范明确支持时才给，不要编造。',
    '- 角色、作品、系列名使用规范里的写法（如 hatsune miku, vocaloid）；带括号的系列名按规范要求转义。',
    '- 用户没有提到的环境、光线、镜头不要硬加；必须补充的只补最小值，并在 note 里用一句中文说明补了什么。',
    '- 只写看得见的画面结果，不写相机型号、软件名、渲染器，除非用户点名。',
    '- 安全红线：不写未成年角色的性化内容。',
    '',
    '输出：一个 JSON 对象，不要代码块，不要多余文字：',
    '{"prompt":"提示词正文","translation":"提示词的中文/目标语言直译","negative":"负面词或空串","params":"参数行或空串","note":"一句补充说明或空串"}',
    `translation 是 prompt 的${languageLabel}直译，不是解释；标签串也要逐项译出，方便对照。`,
    'negative 只在该模型支持负面词时填写；不支持就留空串。params 只写该模型真实支持的参数（比例、时长、版本参数等），没有就留空串。',
    '',
    `### 目标模型：${spec.name}`,
    `### 提示词风格：${spec.style}`,
    `### 模型规范\n${spec.guidance}`,
    ...(hasImages ? ['', REFERENCE_IMAGE_RULES] : [])
  ].join('\n')
}

/**
 * Reference images are input, not something to edit: the prompt still has to
 * describe the finished result, so the model is told not to write edit commands.
 */
const REFERENCE_IMAGE_RULES = [
  '### 参考图',
  '用户这次附了参考图（见本条消息里的图片）。按参考图里的主体外观、风格和构图来写提示词；参考图与文字要求冲突时以文字要求为准。',
  '输出的是提示词本身，不要写成「把参考图改成…」这类编辑指令。'
].join('\n')

const ADJUST_RULES = [
  '',
  '### 本轮是修改，不是重写',
  '- 输出更新后的完整结果（字段与上面一模一样的 JSON），不要只给差异；没被要求改的部分原样保留。',
  '- 额外增加一个字段 reply，用一句中文说清这次改了什么；如果用户只是在提问，就在 reply 里直接回答。',
  '- 不要加用户没要求的新元素，不要动没被点名的部分。'
].join('\n')

function targetLanguage(locale: string): string {
  return APP_LANGUAGE_LABELS[locale as AppLocale] ?? '简体中文'
}

export function buildAdjustUser(input: PromptStudioAdjustInput): string {
  const history = (input.history ?? []).slice(-MAX_HISTORY)
  const lines = ['【原始需求】', input.description.trim() || '（未提供）', '', '【当前结果】', JSON.stringify(input.result, null, 2), '']
  if (history.length) {
    lines.push('【此前的修改对话】')
    for (const turn of history) {
      lines.push(`${turn.role === 'assistant' ? '助手' : '用户'}：${clip(turn.text, 2_000)}`)
    }
    lines.push('')
  }
  lines.push('【本轮要求】', input.instruction.trim(), '', '只输出 JSON。')
  return lines.join('\n')
}

/** Pull the JSON object out of a reply that may be fenced or padded with prose. */
export function parsePromptOutput(text: string): PromptStudioDraft {
  let source = String(text ?? '').trim()
  const fenced = source.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fenced?.[1]) source = fenced[1].trim()
  const start = source.indexOf('{')
  const end = source.lastIndexOf('}')
  if (start < 0 || end <= start) throw new AgentError('The model did not return a usable prompt.')
  const candidate = source.slice(start, end + 1)
  let parsed: unknown
  try {
    parsed = JSON.parse(candidate)
  } catch {
    try {
      parsed = JSON.parse(candidate.replace(/\r?\n/g, ' ').replace(/,\s*}/g, '}').replace(/,\s*]/g, ']'))
    } catch {
      throw new AgentError('The model did not return a usable prompt.')
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new AgentError('The model did not return a usable prompt.')
  }
  const record = parsed as Record<string, unknown>
  const pick = (key: string): string =>
    typeof record[key] === 'string' ? clip((record[key] as string).trim(), MAX_FIELD) : ''
  const prompt = pick('prompt')
  if (!prompt) throw new AgentError('The model did not return a usable prompt.')
  return {
    prompt,
    translation: pick('translation'),
    negative: pick('negative'),
    params: pick('params'),
    note: pick('note'),
    reply: pick('reply')
  }
}

function clip(value: string, limit: number): string {
  return value.length > limit ? value.slice(0, limit) : value
}

/**
 * Reference images need a model whose interface accepts image parts. The
 * effective modalities come from the provider catalog first, then the model's
 * own configuration, so a model the user marked as text-only is refused here.
 */
export function assertImageInput(
  model: {
    providerKey: string
    modelId: string
    configuredInput?: readonly ('text' | 'image')[]
  },
  imageCount: number
): void {
  if (imageCount === 0) return
  const input = resolveModelInput(model)
  if (input.includes('image')) return
  throw new ValidationError(
    `The active model (${model.providerKey}/${model.modelId}) cannot read images. Switch to a vision-capable model or remove the reference images.`
  )
}

/** One-off completion on the active model, using the same plumbing as git commit messages. */
export function createModelCompleter(
  config: Pick<PiConfigService, 'getActiveModel' | 'modelsPath'>
): PromptCompleter {
  return async ({ system, user, images, model: writer }) => {
    const { providerKey, modelId } = writer ?? (await config.getActiveModel())
    if (!providerKey || !modelId) {
      throw new ValidationError('Select an active model before writing a prompt.')
    }
    const sdk = await loadPiCodingAgent()
    if (!sdk.createAgentSessionServices) {
      throw new AgentError('Pi SDK model services are unavailable.')
    }
    const agentDir = sdk.getAgentDir?.() ?? ''
    const services = await sdk.createAgentSessionServices({
      cwd: agentDir || homedir(),
      agentDir
    })
    await loadManagedProviderKeys(services.modelRuntime, agentDir)
    let model = services.modelRuntime.getModel(providerKey, modelId)
    if (!model) {
      await services.modelRuntime.refresh({ allowNetwork: false })
      model = services.modelRuntime.getModel(providerKey, modelId)
    }
    if (!model) throw new AgentError(`Model not found: ${providerKey}/${modelId}`)

    // The writer model is the interface that has to read the reference images;
    // refuse early instead of failing at the provider with a raw payload error.
    assertImageInput({ providerKey, modelId, configuredInput: model.input }, images.length)

    const levels = model.reasoning ? getSupportedThinkingLevels(model.thinkingLevelMap) : []
    const reasoning = levels.includes('low') ? 'low' : levels.find((level) => level !== 'off')
    const response = await services.modelRuntime.completeSimple(
      model,
      {
        systemPrompt: system,
        messages: [
          {
            role: 'user',
            content:
              images.length > 0
                ? [
                    { type: 'text' as const, text: user },
                    ...images.map((image) => ({
                      type: 'image' as const,
                      data: image.data,
                      mimeType: image.mimeType
                    }))
                  ]
                : user,
            timestamp: Date.now()
          }
        ]
      },
      {
        timeoutMs: GENERATION_TIMEOUT_MS,
        maxRetries: 1,
        maxTokens: reasoning ? 4_000 : 2_000,
        temperature: 0.7,
        reasoning,
        ...(reasoning === 'low' ? { thinkingBudgets: { low: 256 } } : {})
      }
    )
    if (response.errorMessage) throw new AgentError(inspectRuntimeError(response.errorMessage).userMessage)
    const text = response.content
      .flatMap((part) => (part.type === 'text' && typeof part.text === 'string' ? [part.text] : []))
      .join('')
      .trim()
    if (!text) throw new AgentError('The model returned an empty answer. Try again or switch models.')
    return { text, providerKey, modelId }
  }
}
