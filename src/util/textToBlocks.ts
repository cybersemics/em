import Block from '../@types/Block'
import htmlToJson from './htmlToJson'
import textToHtml from './textToHtml'

/** Parses plain text, markdown, or HTML into Blocks through the shared parse funnel. The router (importData) and the resumable import (importFiles) both parse with it, so that content is routed by the same tree it is imported as. */
const textToBlocks = (text: string): Block[] => htmlToJson(textToHtml(text))

export default textToBlocks
