// @vitest-environment node
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CelebrationGiftService, giftInstructions } from './celebration-gift-service'

describe('CelebrationGiftService', () => {
  let directory: string
  let file: string
  const greeting = { title: 'Paper comet', note: 'Here’s to the ideas you make real.' }

  function service() {
    return new CelebrationGiftService(
      directory,
      {
        getActiveModel: vi.fn(async () => ({ providerKey: null, modelId: null })),
        modelsPath: () => path.join(directory, 'models.json')
      },
      { list: vi.fn(), fetchResponses: vi.fn() },
      { assertSelectable: vi.fn(), registration: vi.fn() }
    )
  }

  beforeEach(async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'birthday-collectible-'))
    file = path.join(directory, 'birthday-collectible.json')
  })

  afterEach(async () => {
    await fs.rm(directory, { recursive: true, force: true })
  })

  it('saves the first keepsake once and retrieves it after recreating the service', async () => {
    const gifts = service()
    expect(await gifts.get('birthday')).toBeNull()
    const [saved, second] = await Promise.all([
      gifts.save('birthday', greeting),
      gifts.save('birthday', { title: 'Another title', note: 'Another note' })
    ])
    expect(saved).toMatchObject(greeting)
    expect(saved.id).toMatch(/^PH-0801-[A-F0-9]{8}$/)
    expect(second).toEqual(saved)
    expect(await service().get('birthday')).toEqual(saved)
  })

  it('asks for Pi-Harness to bless the user on both occasions', () => {
    const birthday = giftInstructions('birthday', 'zh-CN')
    expect(birthday).toContain("Pi-Harness's birthday on August 1")
    expect(birthday).toContain("blessing for the user, not a birthday wish to Pi-Harness")
    expect(birthday).toContain("do not treat the day as the user's birthday")
    expect(birthday).toContain('简体中文 as the fallback')

    const christmas = giftInstructions('christmas', 'en-US')
    expect(christmas).toContain('December 25')
    expect(christmas).toContain('wish them a merry Christmas')
    expect(christmas).not.toContain('birthday')

    for (const instructions of [birthday, christmas]) {
      expect(instructions).toContain('Write as Pi-Harness in the first person')
      expect(instructions).toContain('warm note of one or two sentences that wishes the user well')
      expect(instructions).toContain('Return only a JSON object')
    }
  })

  it('returns no generated greeting with no model and preserves an unreadable collection', async () => {
    await fs.writeFile(file, '{', 'utf8')
    const gifts = service()
    expect(
      await gifts.generate({
        occasion: 'birthday',
        locale: 'en-US',
        message: 'Happy birthday. Can I have a gift?'
      })
    ).toBeNull()
    await expect(gifts.save('birthday', greeting)).rejects.toThrow('Configuration could not be read')
    expect(await fs.readFile(file, 'utf8')).toBe('{')
  })
})
