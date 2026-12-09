import Block from '../@types/Block'
import htmlToJson from './htmlToJson'
import roamJsonToBlocks, { RoamPage } from './roamJsonToBlocks'
import textToHtml from './textToHtml'
import validateRoam from './validateRoam'

/** Parses plain text, markdown, HTML, or a Roam JSON export into Blocks through the shared parse funnel. The router (importData) parses with it and hands the Blocks to the executor, so that content is routed by the same tree it is imported as. The resumable import (importFiles) parses with it when it is not given Blocks: content too large for the router to parse, a resumed import, or a dropped file. The other executor (importText) parses with it only when it is called without Blocks. */
const textToBlocks = (text: string): Block[] =>
  validateRoam(text) ? roamJsonToBlocks(JSON.parse(text) as RoamPage[]) : htmlToJson(textToHtml(text))

export default textToBlocks
