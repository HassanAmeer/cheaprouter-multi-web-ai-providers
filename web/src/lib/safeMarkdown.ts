import { marked } from 'marked'

const SCRIPT_URL = /\s(href|src)\s*=\s*(["'])\s*(?:javascript|vbscript|data):[^"']*\2/gi

/**
 * Renders untrusted markdown to HTML without trusting it as HTML.
 *
 * marked does not sanitize its output, so raw HTML in the source is escaped
 * before parsing, and script-bearing URLs that markdown links or images can
 * still generate are stripped afterwards. Formatting (emphasis, lists, code,
 * tables) keeps working; embedded HTML shows up as text.
 */
export function renderSafeMarkdown(source: string): string {
  const escaped = source.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const html = marked.parse(escaped, { async: false, gfm: true, breaks: true }) as string
  return html.replace(SCRIPT_URL, '')
}
