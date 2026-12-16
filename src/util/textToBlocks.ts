import { escape as escapeHtml } from 'html-escaper'
import Block from '../@types/Block'
import htmlToJson from './htmlToJson'
import roamJsonToBlocks, { RoamPage } from './roamJsonToBlocks'
import textToHtml from './textToHtml'
import validateRoam from './validateRoam'

/** The elements that only style the text they wrap. Unlike a paragraph, a list item or a line break, none of them starts a new line. */
const WRAPPER_TAGS = ['span', 'font']

/** Returns the text of a node and its descendants, with each <br> read as a line break. */
const textWithLineBreaks = (node: Node): string =>
  node.nodeType === Node.TEXT_NODE
    ? (node.textContent ?? '')
    : node.nodeType === Node.ELEMENT_NODE && (node as Element).localName === 'br'
      ? '\n'
      : [...node.childNodes].map(textWithLineBreaks).join('')

/**
 * Returns the text of HTML that only wraps lines of text, or null if the HTML has markup of its own. The text is
 * escaped, since the text path reads the value of each line as HTML. There are two shapes of wrapper:
 *
 * - Inline elements around all of the text, such as a <span> around multiline plain text (#3067). A browser shows a
 * line break in text as a space, so the lines come from the text rather than the markup, and they would be joined if
 * the HTML were parsed as HTML. Any other element, such as a paragraph, a list item, a line break or a formatting tag,
 * leaves it as HTML, and so does text outside the wrappers, such as an outline whose lines contain a colored <span>.
 * - A single <pre> that is all of the HTML, such as a code editor copies, with each <br> in it read as a line break.
 * Elements inside it, such as the <span>s of syntax highlighting, are read for their text. A <pre> that is one of
 * several blocks is left as HTML, so its lines are joined, since a thought is a single line.
 *
 * A wrapper whose text is a single line is left as HTML, so that it keeps its formatting.
 */
const wrappedText = (text: string): string | null => {
  const template = document.createElement('template')
  template.innerHTML = text
  template.content.querySelectorAll('meta, title, style, script').forEach(element => element.remove())
  const elements = [...template.content.querySelectorAll('*')]
  // the nodes of the HTML other than comments and the whitespace between its elements
  const nodes = [...template.content.childNodes].filter(
    node => node.nodeType === Node.ELEMENT_NODE || (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()),
  )
  const isInlineWrapper =
    elements.length > 0 &&
    elements.every(element => WRAPPER_TAGS.includes(element.localName)) &&
    nodes.every(node => node.nodeType === Node.ELEMENT_NODE)
  const isPre = nodes.length === 1 && (nodes[0] as Element).localName === 'pre'
  if (!isInlineWrapper && !isPre) return null
  // The text runs from the first node to the last. The whitespace around them, such as the indentation of the tags of a
  // whole document that a template drops, would otherwise be read as lines of the outline.
  const childNodes = [...template.content.childNodes]
  const content = childNodes
    .slice(childNodes.indexOf(nodes[0]), childNodes.indexOf(nodes[nodes.length - 1]) + 1)
    .map(textWithLineBreaks)
    .join('')
  return content.trim().includes('\n') ? escapeHtml(content) : null
}

/** Parses plain text, markdown, HTML, or a Roam JSON export into Blocks through the shared parse funnel. HTML that only wraps lines of text, such as a <span> around them or a single <pre>, is parsed as text (see wrappedText). The router (importData) parses with it and hands the Blocks to the executor, so that content is routed by the same tree it is imported as. The resumable import (importFiles) parses with it when it is not given Blocks: content too large for the router to parse, a resumed import, or a dropped file. The other executor (importText) parses with it only when it is called without Blocks. */
const textToBlocks = (text: string): Block[] =>
  validateRoam(text)
    ? roamJsonToBlocks(JSON.parse(text) as RoamPage[])
    : htmlToJson(textToHtml(wrappedText(text) ?? text))

export default textToBlocks
