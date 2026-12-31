/** Use Pi's native compaction lifecycle for both SDK and standalone sessions. */
export function installCompactionPolicy(pi, resolveDefaults, sdk) {
  let previous
  let applied
  function restore() {
    const level = previous
    previous = undefined
    if (level !== undefined && pi.getThinkingLevel() === applied) pi.setThinkingLevel(level)
    applied = undefined
  }
  pi.on('session_before_compact', (event, ctx) => {
    // Summary reasoning shares the model's output limit with the actual summary.
    // Only disable reasoning when the model explicitly permits it. Unknown and
    // always-on reasoning models use low; Pi clamps this to their supported levels.
    previous = pi.getThinkingLevel()
    const canDisable =
      ctx.model?.reasoning === false || typeof ctx.model?.thinkingLevelMap?.off === 'string'
    pi.setThinkingLevel(canDisable ? 'off' : 'low')
    applied = pi.getThinkingLevel()
    if (ctx.model && resolveDefaults && sdk) return summarize(event, ctx)
  })
  pi.on('session_compact', restore)
  pi.on('session_compact_failed', restore)
  pi.on('session_shutdown', restore)

  async function summarize(event, ctx) {
    const defaults = await resolveDefaults(ctx.model)
    // Unlisted models can use their configured allowance, but never exceed it.
    const maxOutput = defaults?.maxOutputTokens ?? ctx.model.maxTokens
    const hasDecisions = [
      event.preparation.messagesToSummarize,
      event.preparation.turnPrefixMessages
    ].some(messages => messages?.some(m => m.role === 'toolResult' && m.toolName === 'ask_user'))
    if (!maxOutput || (!defaults && maxOutput <= 16384 && !hasDecisions)) return
    const model = {
      ...ctx.model,
      contextWindow: ctx.model.contextWindow ?? defaults?.contextWindow,
      reasoning: ctx.model.reasoning ?? defaults?.reasoning,
      thinkingLevelMap: ctx.model.thinkingLevelMap ?? defaults?.thinkingLevels,
      ...(defaults?.forceEffort && ctx.model.api === 'openai-completions'
        ? {
            compat: { ...ctx.model.compat, supportsReasoningEffort: true, thinkingFormat: 'openai' }
          }
        : {})
    }
    const level =
      !model.reasoning || typeof model.thinkingLevelMap?.off === 'string' ? 'off' : 'low'
    const headroom = 4096
    if (!model.contextWindow || model.contextWindow <= headroom) return
    const noRoom = new Error('Summary prompt exceeds the available context')
    for (let attempt = 0; attempt < 2; attempt++) {
      event.signal.throwIfAborted()
      const limit = Math.min(maxOutput, attempt ? 32768 : 16384)
      const summaryModel = { ...model, maxTokens: limit }
      const focus = [
        event.customInstructions,
        hasDecisions && 'Preserve confirmed ask_user answers as user decisions, including custom constraints. A skip, cancellation or interruption is not consent.',
        `Write a complete concise checkpoint in at most ${attempt ? 800 : 1600} words. Preserve the user's goal, constraints, decisions, unfinished work, essential file paths and errors. Do not reproduce tool output or logs.`
      ]
        .filter(Boolean)
        .join('\n\n')
      try {
        return {
          compaction: await sdk.compact(
            event.preparation,
            summaryModel,
            undefined,
            undefined,
            focus,
            event.signal,
            level,
            (requestModel, context, options) => {
              // Pi can split a large turn into separate requests. Budget against
              // each actual summary prompt, excluding the retained conversation.
              const input = context.messages.reduce(
                (sum, message) => sum + sdk.estimateTokens(message),
                0
              )
              const room = model.contextWindow - input - headroom
              if (room <= 0) throw noRoom
              const maxTokens = Math.min(limit, room)
              return ctx.modelRegistry.streamSimple({ ...requestModel, maxTokens }, context, {
                ...options,
                maxTokens
              })
            }
          )
        }
      } catch (error) {
        // Leave Pi in control if even the summary prompt cannot fit.
        if (error === noRoom) return
        // Retry only a provably incomplete summary, never authentication, policy,
        // cancellation or arbitrary provider failures. Pi still owns validation
        // and checkpoint persistence, including final failure handling.
        if (
          event.signal.aborted ||
          attempt ||
          !String(error).includes('generation hit the token cap and the summary is incomplete')
        )
          throw error
      }
    }
  }
}
