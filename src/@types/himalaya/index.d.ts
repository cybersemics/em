declare module 'himalaya' {
  import Index from '../../@types/IndexType'

  export interface Position {
    /** The zero-based offset in the parsed string. */
    index: number
    line: number
    column: number
  }

  export interface Node {
    type: string
    /** Where the node is in the parsed string. Only set when parsed with includePositions. */
    position?: { start: Position; end: Position }
  }

  export interface ParseOptions {
    voidTags: string[]
    closingTags: string[]
    childlessTags: string[]
    closingTagAncestorBreakers: Index<string[]>
    includePositions: boolean
  }

  /** The options that parse uses by default. They are replaced, not merged, by the options passed to parse. */
  export const parseDefaults: ParseOptions

  export interface Element extends Node {
    type: 'element'
    tagName: string
    attributes: Index<string>[]
    children: HimalayaNode[]
  }

  export interface Comment extends Node {
    type: 'comment'
    content: string
  }

  export interface Text extends Node {
    type: 'text'
    content: string
  }

  export type HimalayaNode = Element | Comment | Text

  // eslint-disable-next-line
  export function parse(str: String, options?: ParseOptions): HimalayaNode[]
}
