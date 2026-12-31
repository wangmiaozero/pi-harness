import path from 'node:path'
import { z } from 'zod'
import { withFileLease } from './file-lease'
import { atomicWriteJson, readJsonFile } from './storage'

const DAILY_LIMIT = 3
const recordSchema = z.object({
  day: z.string(),
  attempts: z.record(z.string(), z.number().int().min(0).max(DAILY_LIMIT))
})

export function nextLocalMidnight(now: Date): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime()
}

/** Reserve before starting I/O so restarts cannot reset an unfinished download. */
export async function reservePrefetch(
  directory: string,
  resource: string,
  now: Date
): Promise<'allowed' | 'last' | 'exhausted'> {
  const file = path.join(directory, 'prefetch-attempts.json')
  const day = now.toDateString()
  return withFileLease(file, async () => {
    const stored = await readJsonFile(file)
    const record = stored === null ? null : recordSchema.parse(stored)
    const attempts = record?.day === day ? record.attempts : {}
    const count = attempts[resource] ?? 0
    if (count >= DAILY_LIMIT) return 'exhausted'
    attempts[resource] = count + 1
    await atomicWriteJson(file, { day, attempts })
    return count + 1 === DAILY_LIMIT ? 'last' : 'allowed'
  })
}
