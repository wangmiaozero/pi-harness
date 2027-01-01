import { afterEach, expect, it, vi } from 'vitest'
import { ProviderQuota } from './provider-quota'
import type { ProviderProfile } from '@shared/types/domain'

afterEach(() => vi.useRealTimers())

function providers(baseUrl = 'https://api.deepseek.com/v1') {
  return {
    get: vi.fn(async (_key: string) => ({ baseUrl }) as ProviderProfile),
    readBalanceApiKey: vi.fn(async (_key: string, _url: string) => 'fixture-secret')
  }
}

it('coalesces requests, keeps a bounded stale reading and invalidates rotated credentials', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({ balance_infos: [{ currency: 'USD', total_balance: '1.25' }] })
    )
    .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'retry-after': '120' } }))
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
  const input = providers()
  const quota = new ProviderQuota(input, fetcher)
  const [first, second] = await Promise.all([quota.read('deepseek'), quota.read('deepseek')])
  expect(first).toEqual(second)
  expect(first).toMatchObject({ status: 'ok', balances: [{ currency: 'USD', available: '1.25' }] })
  expect(fetcher).toHaveBeenCalledExactlyOnceWith(
    'https://api.deepseek.com/user/balance',
    expect.objectContaining({ redirect: 'error' })
  )
  vi.setSystemTime(Date.now() + 61_000)
  expect(await quota.read('deepseek')).toMatchObject({
    status: 'stale',
    checkedAt: first.checkedAt
  })
  expect(await quota.read('deepseek')).toMatchObject({ status: 'stale' })
  expect(fetcher).toHaveBeenCalledTimes(2)
  input.readBalanceApiKey.mockResolvedValue('fixture-replaced')
  expect(await quota.read('deepseek')).toMatchObject({
    status: 'unauthorized',
    balances: undefined
  })
})

it('does not resolve a secret for another host and rejects invalid amounts', async () => {
  const input = providers('https://api.deepseek.com.example.invalid/v1')
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(Response.json({ balance_infos: [{ currency: 'USD', total_balance: null }] }))
  expect(await new ProviderQuota(input, fetcher).read('deepseek')).toMatchObject({
    status: 'unsupported'
  })
  expect(input.readBalanceApiKey).not.toHaveBeenCalled()
  expect(fetcher).not.toHaveBeenCalled()
  expect(await new ProviderQuota(providers(), fetcher).read('deepseek')).toMatchObject({
    status: 'failed',
    balances: undefined
  })
})

it('retries a temporary server failure once and reports an insufficient balance as current', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({
        is_available: true,
        balance_infos: [{ currency: 'USD', total_balance: '1' }]
      })
    )
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(
      Response.json({
        is_available: false,
        balance_infos: [{ currency: 'USD', total_balance: '0' }]
      })
    )
  const quota = new ProviderQuota(providers(), fetcher)
  await quota.read('deepseek')
  vi.setSystemTime(Date.now() + 61_000)
  expect(await quota.read('deepseek')).toMatchObject({
    status: 'insufficient',
    balances: [{ currency: 'USD', available: '0' }],
    checkedAt: Date.now()
  })
  expect(fetcher).toHaveBeenCalledTimes(3)
})

it('reports OpenRouter spend and key limits without inferring a reset timestamp', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(
    Response.json({
      data: {
        limit: null,
        limit_remaining: null,
        usage: 12.5,
        limit_reset: 'weekly',
        label: 'private'
      }
    })
  )
  const result = await new ProviderQuota(providers('https://openrouter.ai/api/v1'), fetcher).read(
    'router'
  )
  expect(fetcher).toHaveBeenCalledExactlyOnceWith(
    'https://openrouter.ai/api/v1/key',
    expect.objectContaining({ redirect: 'error' })
  )
  expect(result).toMatchObject({
    source: 'openrouter',
    kind: 'keyLimit',
    status: 'ok',
    keyLimit: { usage: 12.5, resetPeriod: 'weekly', remaining: undefined, limit: undefined }
  })
  expect(result.balances).toBeUndefined()
  expect(JSON.stringify(result)).not.toContain('private')
})

it('reports MiniMax Token Plan windows using explicit values and the configured region', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(
    Response.json({
      base_resp: { status_code: 0 },
      model_remains: [
        {
          model_name: 'MiniMax-M*',
          current_interval_remaining_percent: 52.25,
          current_interval_status: 1,
          end_time: 1_777_000_000_000,
          weekly_end_time: 0,
          current_weekly_usage_count: 15,
          current_weekly_total_count: 100
        },
        {
          model_name: 'unlimited-model',
          current_interval_status: 3,
          end_time: 1_777_000_000_000,
          current_weekly_remaining_percent: 80,
          weekly_boost_permille: 1500
        }
      ]
    })
  )
  const input = providers('https://api.minimaxi.com/anthropic/v1')
  input.readBalanceApiKey
    .mockResolvedValueOnce('sk-api-fixture')
    .mockResolvedValueOnce('sk-cp-fixture')
  const quota = new ProviderQuota(input, fetcher)
  expect(await quota.read('minimax-cn')).toMatchObject({ status: 'unsupported' })
  expect(fetcher).not.toHaveBeenCalled()
  expect(await quota.read('minimax-cn')).toMatchObject({
    source: 'minimax',
    kind: 'subscription',
    status: 'ok',
    windows: [
      {
        model: 'MiniMax-M*',
        window: 'current',
        remainingPercent: 52.25,
        resetAt: 1_777_000_000_000,
        availability: 'limited'
      },
      { model: 'MiniMax-M*', window: 'weekly', remainingPercent: undefined, resetAt: undefined },
      {
        model: 'unlimited-model',
        window: 'current',
        availability: 'unlimited',
        resetAt: undefined
      },
      { model: 'unlimited-model', window: 'weekly', remainingPercent: 120 }
    ]
  })
  expect(fetcher).toHaveBeenCalledExactlyOnceWith(
    'https://api.minimaxi.com/v1/token_plan/remains',
    expect.objectContaining({
      redirect: 'error',
      headers: { authorization: 'Bearer sk-cp-fixture' }
    })
  )
})

it('uses the configured Kimi API region and never shares its balance across regions', async () => {
  const input = providers('https://api.moonshot.cn/anthropic/')
  const reply = (available_balance: number) =>
    Response.json({
      code: 0,
      status: true,
      data: { available_balance, cash_balance: 999, label: 'private' }
    })
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(reply(49.58894))
    .mockResolvedValueOnce(reply(0))
  const quota = new ProviderQuota(input, fetcher)
  const cn = await quota.read('custom')
  expect(cn).toMatchObject({
    source: 'moonshot',
    kind: 'balance',
    status: 'ok',
    balances: [{ currency: 'CNY', available: '49.58894' }]
  })
  expect(JSON.stringify(cn)).not.toMatch(/private|999|fixture-secret/)
  input.get.mockResolvedValue({ baseUrl: 'https://api.moonshot.ai/v1' } as ProviderProfile)
  expect(await quota.read('custom')).toMatchObject({
    status: 'insufficient',
    balances: [{ currency: 'USD', available: '0' }]
  })
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
    'https://api.moonshot.cn/v1/users/me/balance',
    'https://api.moonshot.ai/v1/users/me/balance'
  ])
  for (const [, options] of fetcher.mock.calls) {
    expect(options).toMatchObject({
      redirect: 'error',
      headers: { authorization: 'Bearer fixture-secret' }
    })
  }
})

it('does not request a Kimi balance for subscriptions, lookalikes or unexpected paths', async () => {
  const fetcher = vi.fn<typeof fetch>()
  for (const url of [
    'https://api.kimi.com/coding/v1',
    'https://api.moonshot.ai.example.org/v1',
    'https://api.moonshot.cn/v1/proxy',
    'http://api.moonshot.cn/v1'
  ]) {
    const input = providers(url)
    expect(await new ProviderQuota(input, fetcher).read('moonshot')).toMatchObject({
      status: 'unsupported'
    })
    expect(input.readBalanceApiKey).not.toHaveBeenCalled()
  }
  expect(fetcher).not.toHaveBeenCalled()
})

it.each([
  { code: 1, status: true, data: { available_balance: 42 } },
  { code: 0, status: false, data: { available_balance: 42 } },
  { code: 0, status: true, data: { available_balance: 'not an amount' } }
])('rejects unsuccessful or malformed Kimi responses %#', async (payload) => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(payload))
  const quota = new ProviderQuota(providers('https://api.moonshot.cn/v1'), fetcher)
  expect(await quota.read('custom')).toMatchObject({ status: 'failed', balances: undefined })
})

it('looks up official DeepSeek balances for the Anthropic preset', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({ balance_infos: [{ currency: 'CNY', total_balance: '1.24' }] })
    )
  const quota = new ProviderQuota(providers('https://api.deepseek.com/anthropic'), fetcher)
  expect(await quota.read('alias')).toMatchObject({ status: 'ok', source: 'deepseek' })
  expect(fetcher).toHaveBeenCalledExactlyOnceWith(
    'https://api.deepseek.com/user/balance',
    expect.objectContaining({ redirect: 'error' })
  )
})
