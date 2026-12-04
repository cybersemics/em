import SimplePath from '../@types/SimplePath'
import Thunk from '../@types/Thunk'
import { HOME_PATH, REGEX_NONFORMATTING_HTML } from '../constants'
import * as selection from '../device/selection'
import rootedParentOf from '../selectors/rootedParentOf'
import head from '../util/head'
import timestamp from '../util/timestamp'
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
  isClipboardInsert?: boolean
}

/** Matches a single line of content within a body tag. This is a special for copying small bits of text from PDF's. See more below at usage. */
const REGEX_HTML_SINGLE_LINE =
  /<body[^>]*>\s*(?:<p[^>]*>)?([^\n]*?)(?:<\/p>)?\s*<\/body>|^<meta charset=\'utf-8\'>([^\n]*)$/is

/**
 * Clipboard app quirk: Converts the HTML that a clipboard app inserts for plain text back to lines of text.
 * Each line after the first is a <div>, and a blank line is a <div> that contains only a <br>.
 *
 * @example
 * - a<div>  - b</div><div><br></div>
 */
const clipboardInsertToText = (html: string): string => {
  // A template's content is inert, so it does not run scripts or load images.
  const template = document.createElement('template')
  template.innerHTML = html
  template.content.querySelectorAll('div > br:only-child').forEach(br => br.remove())
  template.content.querySelectorAll('div').forEach(div => div.replaceWith('\n', ...div.childNodes))
  return template.innerHTML
}

/** Action-creator for importData. This is an action that handles importing content
 * into the application, choosing between importText and importFiles based on the content type.
 *
 * This action is primarily used when:
 * - Pasting content (plain text, formatted text, or HTML) into the application.
 * - Importing content from external sources.
 * - Handling clipboard data with mixed formats.
 *
 * Key features:
 * - Handles both single-line and multi-line content.
 * - Supports markdown content, which is converted to thoughts by the shared parse funnel (textToHtml).
 * - Can preserve or strip text formatting based on configuration.
 *
 * Differences from other import actions:
 * - importText: Used for single-line content. Handles inline text insertion and replacement.
 * - importFiles: Used for multi-line content, including markdown. Creates new thought structures for each line.
 *
 * @param payload - Configuration object for importing data.
 * @param payload.path - The path where the data should be imported. Defaults to HOME_PATH.
 * @param payload.text - The plain text content to be imported.
 * @param payload.html - HTML content to be imported, or null if importing plain text.
 * @param payload.rawDestValue - The untrimmed destination value to preserve whitespace when combining with existing content.
 * @param payload.transient - If true, creates a new empty thought before importing the text.
 * @param payload.isEmText - If true, the HTML was copied from em and its formatting is preserved. Otherwise, HTML that is inserted inside a thought is sanitized to basic formatting within the text. Default: false.
 * @param payload.isClipboardInsert - If true, text is the HTML that a clipboard app inserted into the thought for plain text, and is converted back to plain text. Default: false.
 *
 * @returns A Thunk that handles importing the data based on whether it is multiline.
 */
export const importDataActionCreator = ({
  path,
  text,
  html,
  rawDestValue,
  transient,
  // TODO: May need to be rewritten to avoid converting from HTML -> JSON -> text -> HTML. See commit.
  isEmText = false,
  isClipboardInsert = false,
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

    // When pasting from em, Chrome may inject a <meta charset='utf-8'> wrapper around the clipboard HTML.
    // Strip it so that REGEX_NONFORMATTING_HTML does not incorrectly detect the content as multiline.
    const cleanedHtml = isEmText ? html?.replace(/<meta[^>]*charset[^>]*>/i, '') || null : html

    // Copying a single word from a PDF on macOS results in text/html, which by default get processed as multiline.
    // In order to insert it directly at the caret offset of the cursor thought, we need a special case regex to match single-line content between the body tags. See importData tests for examples.
    // Otherwise it will be passed to importFiles and import as a child of the current thought.
    // Eventually importFiles should be modified to insert single-line content at the cursor offset.
    const match = cleanedHtml?.match(REGEX_HTML_SINGLE_LINE)
    // match <body>...</body> on Windows or <meta>... on Mac desktop Chrome
    const singleLineHtml = match ? match[1] || match[2] : null

    const plainText = (isClipboardInsert ? clipboardInsertToText(text ?? '') : text)?.trim() ?? ''
    const processedText = singleLineHtml ?? (cleanedHtml ? cleanedHtml.replace(/\n\s*\n+/g, '\n') : plainText)
    const multiline =
      !singleLineHtml &&
      (cleanedHtml ? REGEX_NONFORMATTING_HTML.test(cleanedHtml) : !!processedText?.trim().includes('\n'))

    // Resumable imports (via importFiles) import thoughts one at a time and can be resumed if the page is refreshed or there is another interruption. They have a progress bar and they allow duplicates pending descendants to be loaded and merged.
    // Non-resumable imports (via importText), in contrast, are atomic, fast, and preserve the browser selection. Due to the lack of support for duplicates pending descendants, they are only used for single line imports.
    if (!multiline) {
      // Measured against the destination editable so that the offsets index into its whole value rather than into the text node the selection starts in (#5154).
      const replaceRange = path ? selection.offsetRangeThought(head(path)) : null

      dispatch(
        importText({
          // use caret position to correctly track the last navigated point for caret
          // offsetThought returns the offset relative to the entire thought's text content, not just the current text node.
          // This is necessary because rawDestValue is stripped of HTML tags, so a plain text offset is needed.
          caretPosition: (selection.isText() ? selection.offsetThought() || 0 : state.cursorOffset) || 0,
          path,
          text: processedText,
          isEmText,
          isHtml: !!cleanedHtml,
          // text/plain may contain text that ultimately looks like html (contains <li>) and should be parsed as html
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
    } else {
      // importFiles passes preventSetCursor: true to newThought so the selection will stay disabled
      selection.clear()

      dispatch(
        importFiles({
          path,
          files: [
            {
              lastModified: timestamp(),
              name: 'from clipboard',
              size: processedText.length * 8,
              text: async () => processedText,
            },
          ],
        }),
      )
    }
  }
}

export default importDataActionCreator
