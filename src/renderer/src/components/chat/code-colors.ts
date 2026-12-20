import { LanguageDescription } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { classHighlighter, highlightTree } from '@lezer/highlight'

export interface CodeSpan {
  text: string
  classes: string
}

/** Use the file viewer's lazy grammars, preserving the exact source as text nodes. */
export async function codeColors(source: string, language: string) {
  const description = LanguageDescription.matchLanguageName(languages, language, false)
  if (!description || source.length > 24000) return
  const { language: grammar } = await description.load()
  const spans: CodeSpan[] = []
  let end = 0
  highlightTree(grammar.parser.parse(source), classHighlighter, (from, to, classes) => {
    if (from > end) spans.push({ text: source.slice(end, from), classes: '' })
    spans.push({ text: source.slice(from, to), classes })
    end = to
  })
  if (end < source.length) spans.push({ text: source.slice(end), classes: '' })
  return spans
}
