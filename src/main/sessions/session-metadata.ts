import { stripDeliveryMarker } from '@shared/workspace/session-input'
import type { SessionHeader } from '@earendil-works/pi-coding-agent'
import { createReadStream } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { formatSkillInvocationSummary } from '@shared/skills/skill-invocation'
import { SESSION_TITLE_INPUT_LIMIT, summarizeSessionTitle } from '@shared/workspace/session-title'
import type { PiCodingAgentModule, PiSessionInfoLike } from '../agent/pi-sdk'

type PiReader = Pick<PiCodingAgentModule, 'getAgentDir' | 'parseSessionEntries'>
type Metadata = PiSessionInfoLike & { mtimeMs: number }

// SessionManager.listAll retains allMessagesText for every session until the
// entire scan finishes. Use Pi's line parser and keep only list metadata and
// the prefix used for an unnamed session's title. Never open a writable session.
async function readMetadata(file: string, sdk: PiReader): Promise<Metadata | null> {
  const stats = await stat(file)
  if (!stats.isFile()) return null
  let header: SessionHeader | undefined
  let name: string | undefined
  let messageCount = 0
  let firstMessage = ''
  let preview = ''
  let latest = 0
  const stream = createReadStream(file, { encoding: 'utf8' })
  try {
    for await (const line of createInterface({ input: stream, crlfDelay: Infinity })) {
      const [entry] = sdk.parseSessionEntries(line)
      if (!entry) continue
      if (!header) {
        if (entry.type !== 'session' || typeof entry.id !== 'string') return null
        header = entry
        continue
      }
      if (entry.type === 'session_info') name = entry.name?.trim() || undefined
      if (entry.type !== 'message') continue
      messageCount++
      const message = entry.message
      if ((message.role !== 'user' && message.role !== 'assistant') || !('content' in message))
        continue
      const time =
        typeof message.timestamp === 'number'
          ? message.timestamp
          : new Date(entry.timestamp).getTime()
      if (time > latest && Number.isFinite(new Date(time).getTime())) latest = time
      // Pi keeps the complete first user text, including all text blocks.
      // Other messages only contribute a prefix, but malformed content still
      // has to be rejected even when the preview is already full.
      const firstUser = !firstMessage && message.role === 'user'
      const room = SESSION_TITLE_INPUT_LIMIT - preview.length
      const limit = firstUser ? Infinity : room
      let text = ''
      if (typeof message.content === 'string') {
        text = stripDeliveryMarker(message.content).slice(0, limit)
      } else {
        if (!Array.isArray(message.content)) return null
        let separator = ''
        for (const block of message.content) {
          if (!block) return null
          if (block.type !== 'text' || text.length >= limit) continue
          text += separator
          text += stripDeliveryMarker(String(block.text ?? '')).slice(0, limit - text.length)
          separator = ' '
        }
      }
      if (!text) continue
      if (firstUser) {
        firstMessage = text
        // An expanded skill can end beyond the cutoff. Summarize it before
        // clipping so its instructions cannot become the navigation title.
        if (!preview && text.length > room) text = formatSkillInvocationSummary(text)
      }
      if (room > 0) preview += preview ? ' ' + text.slice(0, room - 1) : text.slice(0, room)
    }
  } finally {
    stream.destroy()
  }
  if (!header) return null
  const headerDate = new Date(header.timestamp)
  // Pi uses mtime when there is no string header time or message activity.
  // The desktop additionally needs a serializable creation date for legacy files.
  const created = Number.isFinite(headerDate.getTime()) ? headerDate : stats.mtime
  firstMessage ||= '(no messages)'
  return {
    path: file,
    id: header.id,
    cwd: typeof header.cwd === 'string' ? header.cwd : '',
    parentSessionPath: typeof header.parentSession === 'string' ? header.parentSession : undefined,
    name,
    created,
    modified: latest
      ? new Date(latest)
      : typeof header.timestamp === 'string'
        ? created
        : stats.mtime,
    messageCount,
    firstMessage,
    suggestedTitle:
      !name && messageCount ? summarizeSessionTitle([firstMessage, preview]) : undefined,
    mtimeMs: stats.mtimeMs
  }
}

export async function listSessionMetadata(sdk: PiReader): Promise<PiSessionInfoLike[]> {
  const root = path.join(sdk.getAgentDir(), 'sessions')
  const files: string[] = []
  for (const directory of await readdir(root, { withFileTypes: true }).catch(() => [])) {
    if (!directory.isDirectory() && !directory.isSymbolicLink()) continue
    const dir = path.join(root, directory.name)
    for (const file of await readdir(dir).catch(() => [])) {
      if (file.endsWith('.jsonl')) files.push(path.join(dir, file))
    }
  }
  const sessions: Array<Metadata | null> = new Array(files.length)
  let cursor = 0
  async function scan() {
    while (cursor < files.length) {
      const index = cursor++
      sessions[index] = await readMetadata(files[index], sdk).catch(() => null)
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, files.length) }, scan))
  // Match Pi's discovery order for equal last-activity times.
  return sessions
    .filter((session) => session !== null)
    .sort(
      (a, b) =>
        b.modified.getTime() - a.modified.getTime() ||
        b.mtimeMs - a.mtimeMs ||
        path.basename(b.path).localeCompare(path.basename(a.path))
    )
    .map(({ mtimeMs: _, ...session }) => session)
}
