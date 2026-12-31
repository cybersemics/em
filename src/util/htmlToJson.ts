import { Element, HimalayaNode, Text, parse } from 'himalaya'
import _ from 'lodash'
import Block from '../@types/Block'
import { ALLOWED_TAGS, REGEX_PLAINTEXT_BULLET, SEPARATING_TAGS } from '../constants'
import formattingNodeToHtml from './formattingNodeToHtml'
import isFormattingTag from './isFormattingTag'
import stripTags from './stripTags'

/** Always ignore these tags and their content. */
const IGNORED_TAGS = ['head', 'meta', 'style', 'script']

/** A <br> element, which separates the thoughts on either side of it. */
const BR: Element = { type: 'element', tagName: 'br', attributes: [], children: [] }

/** Retrieve attribute from Element node by key. */
const getAttribute = (key: string, node: Element) => {
  const { attributes } = node
  if (!attributes) return
  return attributes.find(attr => attr.key === key)?.value
}

/** Returns true if the text node is only whitespace. */
const isEmpty = (node: Text) => /^\s*$/g.test(node.content)

/** Removes empty nodes and comments from himalaya's JSON output. Whitespace that separates inline content, such as the space in <span> </span> or between <b>a</b> <i>b</i>, is kept so that the words on either side of it do not run together. Whitespace at either end of a formatting tag's content is removed. */
const removeEmptyNodesAndComments = (nodes: HimalayaNode[], { inFormattingTag = false } = {}): HimalayaNode[] => {
  const filteredNodes = nodes.filter((node, index) =>
    node.type === 'comment'
      ? false
      : node.type === 'text'
        ? !isEmpty(node) ||
          // the only content of a formatting tag, such as the space in <span> </span>
          (inFormattingTag && nodes.length === 1) ||
          // text or formatting tags on both sides, which would otherwise run together
          [nodes[index - 1], nodes[index + 1]].every(
            sibling => !!sibling && (sibling.type === 'text' || isFormattingTag(sibling)),
          )
        : !IGNORED_TAGS.includes(node.tagName),
  )
  return filteredNodes.map(node =>
    node.type === 'element' && node.children.length > 0
      ? { ...node, children: removeEmptyNodesAndComments(node.children, { inFormattingTag: isFormattingTag(node) }) }
      : node,
  )
}

/** Retrieve content of Text element, optionally wrapped in a tag, and return Block. */
const textNodeToBlock = (node: Text): Block => ({
  scope: node.content.trim(),
  children: [],
})

/** Returns true if the node is a <br> tag. */
const isBr = (node: HimalayaNode): boolean => node.type === 'element' && node.tagName === 'br'

/** Returns true if the node is a WorkFlowy note. */
const isWorkflowyNote = (node: HimalayaNode) => node.type === 'element' && getAttribute('aria-label', node) === 'note'

/** Convert Workflowy tag to Block. */
const workflowyNoteToBlock = (node: Element): Block => {
  const workflowyContent = (_.head(node.children) as Text).content
  return {
    scope: '=note',
    children: [
      {
        scope: workflowyContent,
        children: [],
      },
    ],
  }
}

/** Merge formatting tags content together if it's necessary. */
const handleFormattingTags = (nodes: HimalayaNode[]): HimalayaNode[] => {
  if (nodes.length === 0) return []

  const beforeFormattingTags = _.takeWhile(nodes, node => !(isFormattingTag(node) || node.type === 'text'))
  if (beforeFormattingTags.length !== 0)
    return [...beforeFormattingTags, ...handleFormattingTags(nodes.slice(beforeFormattingTags.length))]

  const tagsToMerge = _.takeWhile(nodes, node => isFormattingTag(node) || node.type === 'text')
  const mergedContent = tagsToMerge.reduce((accum: string, current: HimalayaNode) => {
    const appendContent =
      current.type === 'text' ? current.content : current.type === 'comment' ? '' : formattingNodeToHtml(current)
    return accum + appendContent
  }, '')

  const mergedBlock = {
    type: 'text',
    content: mergedContent,
  } as Text

  // A run with no text, such as the <b><br></b> of a blank line copied from Notes, holds no thought. Kept, it would
  // be saved as a thought whose value is only markup.
  const hasText = !!stripTags(mergedContent)
    .replace(/&nbsp;|\u00a0/g, '')
    .trim()

  const afterFormattingTags = nodes.slice(tagsToMerge.length)
  return [...(hasText ? [mergedBlock] : []), ...handleFormattingTags(afterFormattingTags)]
}

/** Create new <ul> Element instead of <br> element and put all nodes after <br> as children of <ul>. */
const handleBr = (nodes: HimalayaNode[], brIndex: number): HimalayaNode[] => {
  const nextNode = nodes[brIndex + 1]

  // if the child <br> is not part of a WorkFlowy note, filter out all <br>
  if (!nextNode || !isWorkflowyNote(nextNode)) return nodes.filter(node => !isBr(node))

  // otherwise add ul element with note
  const beforeBr = nodes.slice(0, brIndex)
  const afterBr = nodes.slice(brIndex + 1)
  const ul = {
    type: 'element',
    tagName: 'ul',
    children: afterBr,
  } as Element

  return [...beforeBr, ul]
}

/** Append children to parent as children property if it's necessary. */
const joinChildren = (nodes: (Block | Block[])[]) => {
  // filters out empty array in the nodes if exist
  const filteredNodes = nodes.filter(node => (Array.isArray(node) ? node.length : node))

  // split by chunk with size of filteredNodes, first element in chunk is Block - parent, the rest is Block[] - children
  const chunks = _.chunk(nodes, filteredNodes.length <= 1 ? 2 : filteredNodes.length)
  const parentsWithChildren = chunks.map(chunk =>
    chunk.flat().reduce((accum, node, index) => {
      if (index === 0) return node
      return {
        ...accum,
        children: [...(accum.children || []), ...(Array.isArray(node) ? (node as Block[]) : [node])],
      }
    }),
  )

  return parentsWithChildren.length === 1 ? parentsWithChildren[0] : parentsWithChildren
}

/** Apple Notes places each sublist beside its parent bullet. Pair them only within the same <ul>. */
const nestSiblingLists = (children: HimalayaNode[]): HimalayaNode[] =>
  children.flatMap((child, index) => {
    const next = children[index + 1]
    if (child.type === 'element' && child.tagName === 'li' && next?.type === 'element' && next.tagName === 'ul') {
      return [{ ...child, children: [...child.children, next] }]
    }

    const previous = children[index - 1]
    const paired =
      child.type === 'element' && child.tagName === 'ul' && previous?.type === 'element' && previous.tagName === 'li'
    return paired ? [] : [child]
  })

/** Converts an <li> element to a Block. */
const liToBlock = (node: Element): Block | Block[] => {
  const [firstChild] = node.children
  return firstChild.type === 'text'
    ? {
        scope: firstChild.content.trim(),
        children: [],
      }
    : // only add empty parent if the li node is empty and has nested list
      firstChild.type === 'element' && firstChild.tagName === 'ul'
      ? {
          scope: '',
          // eslint-disable-next-line @typescript-eslint/no-use-before-define
          children: himalayaToBlock(nestSiblingLists(firstChild.children)) as Block[],
        }
      : (himalayaToBlock(node.children) as Block[]) // eslint-disable-line @typescript-eslint/no-use-before-define
}

/** Converts a <ul> element to a Block. */
const ulToBlock = (node: Element, prevNode: Element) => {
  // eslint-disable-next-line @typescript-eslint/no-use-before-define
  const converted = himalayaToBlock(nestSiblingLists(node.children)) as Block[]
  return prevNode && prevNode.type === 'element' && getAttribute('aria-label', prevNode) === 'note'
    ? converted[0]
    : converted
}

/** Converts array of HimalayaNodes to Block or array of Blocks. */
const himalayaToBlock = (nodes: HimalayaNode[]): Block | Block[] => {
  // check if nodes have formatting tag nodes. in this case merge formatting tags together.
  if (nodes.some(isFormattingTag)) {
    const merged = handleFormattingTags(nodes)
    return merged.length === 1 && merged[0].type === 'text' ? textNodeToBlock(merged[0]) : himalayaToBlock(merged)
  }

  // handle <br> tag (which may be a WorkFlowy note or a normal line break)
  // A <br> before a WorkFlowy note is handled first, since a <p> or <div> unwrapped by unwrapSeparatingElements may add another <br> before it.
  const noteBrIndex = nodes.findIndex(
    (node, index) => isBr(node) && !!nodes[index + 1] && isWorkflowyNote(nodes[index + 1]),
  )
  const brIndex = noteBrIndex !== -1 ? noteBrIndex : nodes.findIndex(isBr)

  if (brIndex !== -1) {
    const himalayaToBlocks = himalayaToBlock(handleBr(nodes, brIndex))
    return Array.isArray(himalayaToBlocks) && himalayaToBlocks.length === 1 ? himalayaToBlocks[0] : himalayaToBlocks
  }

  // ChatGPT renders nested lists as sibling <p> elements with class p1, p2, p3, etc.
  // Therefore, we need to build up the hierarchy based on the class rather than the indentation level.
  if (nodes[0]?.type === 'element' && nodes[0].tagName === 'p' && getAttribute('class', nodes[0]) === 'p1') {
    let currentIndent = 0

    // the start block is a dummy block that will be removed at the end
    const stack: Block[] = [
      {
        scope: 'DUMMY',
        children: [],
      },
    ]

    nodes.forEach((node, i) => {
      const indent = parseInt(getAttribute('class', node as Element)?.replace('p', '') ?? '0', 10)
      const parentNodes = (node as Element).children as Element[]
      const text = parentNodes
        .map(el => el.children.map(child => (child as Text).content?.trim() ?? '').join(' '))
        .join(' ')
        // TODO: There must be a better place to remove bullet chars
        .replace(REGEX_PLAINTEXT_BULLET, '')
        .trim()

      const newBlock: Block = {
        scope: text,
        children: [],
      }

      if (indent === currentIndent) {
        stack.pop()
        stack[stack.length - 1].children.push(newBlock)
      } else if (indent > currentIndent) {
        stack[stack.length - 1].children.push(newBlock)
      } else if (indent < currentIndent) {
        stack.pop()
        while (currentIndent > indent) {
          stack.pop()
          currentIndent--
        }
        stack[stack.length - 1].children.push(newBlock)
      }

      stack.push(newBlock)
      currentIndent = indent
    })

    return stack[0].children
  }

  const blocks = nodes
    .map((node, index) =>
      node.type === 'comment'
        ? []
        : node.type === 'text'
          ? textNodeToBlock(node)
          : isWorkflowyNote(node)
            ? workflowyNoteToBlock(node)
            : node.tagName === 'ul'
              ? ulToBlock(node, nodes[index - 1] as Element)
              : // Preserve an empty <li> (e.g. an empty thought in a copied series) as an empty Block rather than
                // dropping it. Also avoids a crash when a bare empty array breaks the sibling join below.
                // See https://github.com/cybersemics/em/issues/4448.
                node.tagName === 'li' && node.children.length === 0
                ? { scope: '', children: [] }
                : node.tagName === 'li' && node.children.length === 1
                  ? liToBlock(node)
                  : himalayaToBlock(node.children),
    )
    // An element that holds no thought, such as the <p><br></p> of a blank line, yields an empty array. Dropped here,
    // since the join below would otherwise take it as the children of the block before it.
    .filter(block => !Array.isArray(block) || block.length > 0)

  if (Array.isArray(blocks[0])) return blocks.flat()

  // retrieve first chunk, if the first element is Block and the second is Block[], join children (Block[]) with parent (Block).
  const [first, rest] = blocks
  const result =
    !Array.isArray(first) && Array.isArray(rest)
      ? joinChildren(blocks)
      : /* It is still possible for blocks to contain nested arrays, so we must flatten them into Block[].
           This occurs when a child comes after a <br> tag, such as in the following example.

        e.g.
          - a
          - b
          - c<br><span aria-label="note">This is c!</span>

          This should be import as:

          - a
          - b
          - c
            - =note
              - This is c!
      */
        blocks.map(blockOrArray =>
          Array.isArray(blockOrArray)
            ? {
                scope: blockOrArray[0].scope,
                children: blockOrArray.slice(1),
              }
            : blockOrArray,
        )

  return result
}

/** Replaces each separating element without attributes that em does not keep, such as a bare <p> or <div>, with its children between two <br> tags, so that its text is imported as a thought of its own rather than run together with the text of its siblings (#6375). An element with attributes is left as it is, since it is already converted to a block of its own, and some sources rely on its attributes, such as the <p class="p1"> that ChatGPT uses for indentation. */
const unwrapSeparatingElements = (nodes: HimalayaNode[]): HimalayaNode[] =>
  nodes.flatMap(node =>
    node.type !== 'element'
      ? [node]
      : SEPARATING_TAGS.includes(node.tagName) && !ALLOWED_TAGS.includes(node.tagName) && node.attributes.length === 0
        ? [BR, ...unwrapSeparatingElements(node.children), BR]
        : [{ ...node, children: unwrapSeparatingElements(node.children) }],
  )

/** Returns true if the node is a block element, such as a <p> or <div>, whose text is a thought of its own. A <br> only breaks a line, so it is not one. */
const isBlock = (node: HimalayaNode): node is Element =>
  node.type === 'element' && node.tagName !== 'br' && SEPARATING_TAGS.includes(node.tagName)

/** Returns true if a formatting tag only resets the weight, such as the <b style="font-weight:normal"> that Google Docs wraps around every copy. */
const resetsWeight = (node: Element): boolean =>
  ['b', 'strong'].includes(node.tagName) &&
  /font-weight\s*:\s*(normal|[1-4]00)\b/i.test(getAttribute('style', node) ?? '')

/** Moves a formatting tag that wraps block elements into each of them, so that each block is imported as a thought of its own with the formatting, rather than the formatting tag merging them into one thought (#6375). For example, <i><p>a</p><p>b</p></i> becomes <p><i>a</i></p><p><i>b</i></p>, and the text between the blocks is wrapped as well. Safari wraps paragraphs copied from Notes in this way. A formatting tag that only resets the weight is removed instead, since moving it into each block would make every block bold. */
const distributeFormatting = (nodes: HimalayaNode[]): HimalayaNode[] =>
  nodes.flatMap(node => {
    const children = node.type === 'element' ? distributeFormatting(node.children) : []
    return node.type !== 'element'
      ? [node]
      : !isFormattingTag(node) || !children.some(isBlock)
        ? [{ ...node, children }]
        : resetsWeight(node)
          ? children
          : children.map(child =>
              isBlock(child)
                ? { ...child, children: distributeFormatting([{ ...node, children: child.children }]) }
                : child.type === 'text' && isEmpty(child)
                  ? child
                  : { ...node, children: [child] },
            )
  })

/** Gets all unique tag lists that is included in the text that we import. */
const findUniqueTags = (nodes: Element[]): string[] => {
  const tagLists = nodes.reduce((accum, current) => {
    return current?.children?.length
      ? [...accum, current.tagName, ...findUniqueTags(current.children as Element[])]
      : current.tagName
        ? [...accum, current.tagName]
        : [...accum]
  }, [] as string[])
  return _.uniq(tagLists)
}

/** Generates dynamic regex expression. */
const generateRegexToMatchTags = (tags: string[]): RegExp => new RegExp(`</?(?:${tags.join('|')})>`, 'gim')

/** Parses input HTML and saves in JSON array using Himalaya. */
const htmlToJson = (html: string) => {
  const nodes = parse(html) as Element[]

  const tags = findUniqueTags(nodes)
  const tagsToBeStripped = tags.filter(
    (tag: string) =>
      !ALLOWED_TAGS.includes(tag) &&
      // Do not remove <style> tags without removing their content.
      // They will be removed later in removeEmptyNodesAndComments.
      tag !== 'style',
  )
  // Separating tags are unwrapped on the parsed nodes by unwrapSeparatingElements rather than stripped here, so that their text is not run together with that of their siblings.
  const regex = generateRegexToMatchTags(tagsToBeStripped.filter(tag => !SEPARATING_TAGS.includes(tag)))
  const strippedHtml = html.replace(regex, '')
  const blocks = himalayaToBlock(
    removeEmptyNodesAndComments(unwrapSeparatingElements(distributeFormatting(parse(strippedHtml)))),
  )
  return Array.isArray(blocks) ? blocks : [blocks]
}

export default htmlToJson
