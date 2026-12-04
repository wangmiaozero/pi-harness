import type { MarkdownExitPlugin } from '@comark/vue/parse'
import type { markdownPlugins } from './message-markdown'

type MarkdownPlugin = (typeof markdownPlugins)[number]

interface InlineState {
  src: string
  pos: number
  posMax: number
  push(type: string, tag: string, nesting: 0): { content: string }
}

interface BlockState {
  src: string
  bMarks: number[]
  eMarks: number[]
  tShift: number[]
  sCount: number[]
  blkIndent: number
  line: number
  getLines(begin: number, end: number, indent: number, keepLastLF: boolean): string
  push(
    type: string,
    tag: string,
    nesting: 0
  ): {
    content: string
    block: boolean
    map: [number, number] | null
  }
}

function findClosingDelimiter(source: string, start: number, end: number, marker: string): number {
  for (let pos = start; pos < end; pos++) {
    if (source[pos] === '\n') break
    if (source.startsWith(marker, pos) && pos + marker.length <= end) return pos
    if (source[pos] === '\\') pos++
  }
  return -1
}

export const messageMath: MarkdownPlugin = {
  name: 'chat-math',
  markdownItPlugins: [
    (parser: Parameters<MarkdownExitPlugin>[0]) => {
      // Use Markdown tokens so code spans, fences, and Markdown escapes retain their meaning.
      parser.inline.ruler.before(
        'escape',
        'chat_math_inline',
        (state: InlineState, silent: boolean) => {
          const { src, pos, posMax } = state
          const isDollar = src[pos] === '$'
          const marker = isDollar ? '$' : '\\)'
          if (isDollar) {
            if (src[pos - 1] === '$' || /[\s$]/.test(src[pos + 1] ?? ' ')) return false
          } else if (!src.startsWith('\\(', pos)) {
            return false
          }

          const start = pos + marker.length
          const end = findClosingDelimiter(src, start, posMax, marker)
          if (end === -1) return false
          const content = src.slice(start, end)
          if (!content.trim()) return false
          if (isDollar) {
            if (/\s/.test(src[end - 1]) || /[\d$]/.test(src[end + 1] ?? '')) return false
            // A sentence ending in a price can precede another dollar sign on the same line.
            if (/^\d+(?:[.,]\d+)*[.!?;:]\s/.test(content)) return false
          }
          if (!silent)
            state.push('math_inline', 'math', 0).content = src.slice(pos, end + marker.length)
          state.pos = end + marker.length
          return true
        }
      )

      parser.block.ruler.before(
        'fence',
        'chat_math_block',
        (state: BlockState, startLine: number, endLine: number, silent: boolean) => {
          const start = state.bMarks[startLine] + state.tShift[startLine]
          const opener = state.src.slice(start, start + 2)
          if (opener !== '$$' && opener !== '\\[') return false
          const closer = opener === '$$' ? '$$' : '\\]'

          for (let line = startLine; line < endLine; line++) {
            const lineStart = state.bMarks[line] + state.tShift[line]
            const lineEnd = state.eMarks[line]
            if (lineStart < lineEnd && state.sCount[line] < state.blkIndent) return false
            const searchStart = line === startLine ? start + opener.length : lineStart
            const close = findClosingDelimiter(state.src, searchStart, lineEnd, closer)
            if (close === -1) continue
            if (state.src.slice(close + closer.length, lineEnd).trim()) return false

            const source = state.getLines(startLine, line + 1, state.blkIndent, false).trim()
            if (!source.slice(opener.length, -closer.length).trim()) return false
            if (silent) return true
            const token = state.push('math_block', 'math', 0)
            token.content = source
            token.block = true
            token.map = [startLine, line + 1]
            state.line = line + 1
            return true
          }
          return false
        },
        { alt: ['paragraph', 'reference', 'blockquote', 'list'] }
      )
    }
  ]
}
