import { describe, expect, it } from 'vitest'
import { celebrationChatIntent } from './celebration-gift'

describe('birthday chat intent', () => {
  it.each([
    'Pi-Harness今天是你的生日，能给我一个神秘礼盒吗',
    '生日快乐！可以送我一份生日礼物吗？',
    'Pi-Harness，生日快樂！可以給我一個神祕禮盒嗎？',
    'Happy birthday, Pi-Harness! Can I open a mystery box?',
    'Pi-Harness、誕生日のギフトをもらえますか？'
  ])('recognizes the gift request %s', (prompt) => {
    expect(celebrationChatIntent(prompt)).toBe('birthday')
  })

  it.each([
    'Pi-Harness 你生日是哪一天',
    '你的生日是幾月幾號？',
    'When is your birthday?',
    "What's Pi-Harness's birthday, what date is it?",
    'Pi-Harnessの誕生日はいつ？'
  ])('recognizes the birthday question %s', (prompt) => {
    expect(celebrationChatIntent(prompt)).toBe('birthday-date')
  })

  it.each([
    '我朋友生日是哪一天？',
    '问一下，小林生日能给我一个礼盒吗',
    '请修复 Pi-Harness 生日礼盒打不开的问题',
    'Pi-Harness, can you fix the birthday gift?',
    '记录用户说“Pi-Harness今天是你的生日，能给我一个神秘礼盒吗”',
    '/skill:writer Pi-Harness今天是你的生日，能给我一个神秘礼盒吗',
    'Pi-Harness 今天是你的生日\n能给我一个神秘礼盒吗'
  ])('leaves the normal prompt %s alone', (prompt) => {
    expect(celebrationChatIntent(prompt)).toBeNull()
  })
})
