import { escape as escapeHtml } from 'html-escaper'
import Block from '../@types/Block'
import SimplePath from '../@types/SimplePath'
import Thunk from '../@types/Thunk'
import { HOME_PATH, IMPORT_RESUMABLE_THRESHOLD } from '../constants'
import getTextContentFromHTML from '../device/getTextContentFromHTML'
import * as selection from '../device/selection'
import testFlags from '../e2e/testFlags'
import rootedParentOf from '../selectors/rootedParentOf'
import head from '../util/head'
import isAttribute from '../util/isAttribute'
import numBlocks from '../util/numBlocks'
import pathToContext from '../util/pathToContext'
import textToBlocks from '../util/textToBlocks'
import timestamp from '../util/timestamp'
import validateRoam from '../util/validateRoam'
import { importFilesActionCreator as importFiles } from './importFiles'
import { importTextActionCreator as importText } from './importText'
import { newThoughtActionCreator as newThought } from './newThought'

interface ImportDataPayload {
  path?: SimplePath
  text?: string
  html?: string | null
  rawDestValue?: string
  transient?: boolean
  isEmText?: boolean
}

/** Returns true if any of the blocks or their descendants is a metaprogramming attribute. */
const hasAttribute = (blocks: Block[]): boolean =>
  blocks.some(block => isAttribute(block.scope) || hasAttribute(block.children))

/** Removes the comments in a node and its descendants, such as the <!--StartFragment--> markers of a Windows clipboard. */
const removeComments = (node: Node): void =>
  [...node.childNodes].forEach(child => (child.nodeType === Node.COMMENT_NODE ? child.remove() : removeComments(child)))

/** Returns true if a node is the comment that Chrome on Windows puts at the start or end of the content it copies. */
const isFragmentMarker = (node: Node, marker: 'StartFragment' | 'EndFragment'): boolean =>
  node.nodeType === Node.COMMENT_NODE && (node as Comment).data === marker

/** Returns the content of an HTML document or fragment without the document wrappers, metadata, and comments that browsers add to clipboard HTML, such as the <meta charset> that Chrome prepends on macOS and the <html><body><!--StartFragment--> that it wraps around a copy on Windows. The content is what is inserted inside a thought. */
const htmlContent = (html: string): string => {
  // A template's parser drops <html>, <head>, and <body> tags and keeps their contents, and does not run scripts or load images.
  const template = document.createElement('template')
  template.innerHTML = html
  template.content.querySelectorAll('meta, title, style').forEach(element => element.remove())

  // Chrome on Windows marks the copied content with <!--StartFragment--> and <!--EndFragment-->. The newlines it puts
  // around them, between the document's tags, are not part of the copy, and would otherwise be inserted inside the
  // thought (#6289).
  const nodes = [...template.content.childNodes]
  const start = nodes.findIndex(node => isFragmentMarker(node, 'StartFragment'))
  const end = nodes.findIndex(node => isFragmentMarker(node, 'EndFragment'))
  if (start !== -1 && end > start) {
    nodes.forEach((node, i) => (i < start || i > end) && node.remove())
  }

  removeComments(template.content)
  return template.innerHTML
}

/** Action-creator for importData. Imports pasted content, choosing how by its size and by the tree it parses to.
 *
 * - Content at least IMPORT_RESUMABLE_THRESHOLD characters long is imported by importFiles without being parsed first. It is imported one thought at a time, and the import is resumed if the page is refreshed or the app is closed.
 * - Shorter content is parsed once. A single thought is inserted inside the destination thought at the caret by importText. A tree is committed atomically by importText, as a single undoable change that preserves the selection.
 * - A tree that contains a metaprogramming attribute, or is pasted inside one, is imported by importFiles whatever its size, since attributes are merged into an existing attribute of the same name, and only importFiles loads the destination's descendants to find it.
 *
 * When the clipboard has both HTML and plain text, the HTML is used, since it carries formatting, unless its text is the multiline plain text. Some sources, such as the iOS share sheet, wrap multiline plain text in HTML that adds no markup of its own (#3067).
 *
 * @param payload - Configuration object for importing data.
 * @param payload.path - The path where the data should be imported. Defaults to HOME_PATH.
 * @param payload.text - The plain text to be imported, as it is rather than HTML-escaped. It is escaped here, unless it is a Roam JSON export.
 * @param payload.html - HTML content to be imported, or null if importing plain text.
 * @param payload.rawDestValue - The untrimmed destination value to preserve whitespace when combining with existing content.
 * @param payload.transient - If true, creates a new empty thought before importing the text.
 * @param payload.isEmText - If true, the HTML was copied from em and its formatting is preserved. Otherwise, HTML that is inserted inside a thought is sanitized to basic formatting within the text. Default: false.
 *
 * @returns A Thunk that imports the data.
 */
export const importDataActionCreator = ({
  path,
  text,
  html,
  rawDestValue,
  transient,
  // TODO: May need to be rewritten to avoid converting from HTML -> JSON -> text -> HTML. See commit.
  isEmText = false,
}: ImportDataPayload): Thunk => {
  return (dispatch, getState) => {
    const state = getState()

    // If transient first add new thought and then import the text
    if (transient) {
      dispatch(
        newThought({
          at: path ? rootedParentOf(state, path) : HOME_PATH,
          value: '',
        }),
      )
    }

    const plainText = text?.trim() ?? ''
    // Callers pass the plain text as it is. It is HTML-escaped here, since it is text rather than markup, except for a
    // Roam JSON export, whose quotes the escaping would break (#6514).
    const plainTextContent = validateRoam(plainText) ? plainText : escapeHtml(plainText)
    const threshold = testFlags.importResumableThreshold ?? IMPORT_RESUMABLE_THRESHOLD

    // The HTML flavor is used when there is one, since it carries formatting, unless its text is the multiline plain
    // text, i.e. it wraps the plain text without adding any markup of its own (#3067). The escaped plain text is
    // compared as text too. HTML too large to parse is not compared, and is imported as is.
    const usePlainText =
      !html ||
      (html.length < threshold &&
        plainText.includes('\n') &&
        getTextContentFromHTML(html).trim() === getTextContentFromHTML(plainTextContent).trim())
    const content = usePlainText ? plainTextContent : html.replace(/\n\s*\n+/g, '\n')
    // Content too large to parse in one pass is imported resumably, unparsed.
    const blocks = content.length < threshold ? textToBlocks(content) : null

    // A single thought is inserted inside the destination thought, even a metaprogramming attribute, as it is typed. A
    // Roam export of a single empty page is a page to import as a thought, not text to insert at the caret.
    if (blocks && numBlocks(blocks) <= 1 && !validateRoam(content)) {
      // Measured against the destination editable so that the offsets index into its whole value rather than into the text node the selection starts in (#5154).
      const replaceRange = path ? selection.offsetRangeThought(head(path)) : null

      dispatch(
        importText({
          // use caret position to correctly track the last navigated point for caret
          // offsetThought returns the offset relative to the entire thought's text content, not just the current text node.
          // This is necessary because rawDestValue is stripped of HTML tags, so a plain text offset is needed.
          caretPosition: (selection.isText() ? selection.offsetThought() || 0 : state.cursorOffset) || 0,
          path,
          text: usePlainText ? plainTextContent : htmlContent(html!),
          isEmText,
          isHtml: !usePlainText,
          // pass the untrimmed old value to importText so that the whitespace is not loss when combining the existing value with the pasted value
          rawDestValue,
          // use selection start and end for importText to replace (if the imported thoughts are one line)
          ...(replaceRange && replaceRange.start !== replaceRange.end
            ? {
                replaceStart: replaceRange.start,
                replaceEnd: replaceRange.end,
              }
            : null),
        }),
      )
    } else if (!blocks || hasAttribute(blocks) || pathToContext(state, path ?? HOME_PATH).some(isAttribute)) {
      // importFiles passes preventSetCursor: true to newThought so the selection will stay disabled
      selection.clear()

      dispatch(
        importFiles({
          path,
          files: [
            {
              ...(blocks ? { blocks } : null),
              lastModified: timestamp(),
              name: 'from clipboard',
              size: content.length * 8,
              text: async () => content,
            },
          ],
        }),
      )
    } else {
      dispatch(importText({ path, text: content, blocks }))
    }
  }
}

export default importDataActionCreator
