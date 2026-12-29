import { Element, HimalayaNode, Text, parse } from 'himalaya'
import _ from 'lodash'
import Block from '../@types/Block'
import { ALLOWED_TAGS, REGEX_PLAINTEXT_BULLET } from '../constants'
import formattingNodeToHtml from './formattingNodeToHtml'
import isFormattingTag from './isFormattingTag'

/** Always ignore these tags and their content. */
const IGNORED_TAGS = ['head', 'meta', 'style', 'script']

/** Retrieve attribute from Element node by key. */
const getAttribute = (key: string, node: Element) => {
  const { attributes } = node
  if (!attributes) return
  return attributes.find(attr => attr.key === key)?.value
}

/** Classes of the spans that Apple's HTML writers (Notes, Cocoa HTML Writer) use to hold whitespace that would otherwise collapse. */
const APPLE_WHITESPACE_CLASSES = ['Apple-converted-space', 'Apple-tab-span']

/** Attribute that markParagraphIndent adds to each <p> to record its leading indentation, which is lost once whitespace-only text nodes are removed. */
const INDENT_ATTRIBUTE = 'data-em-indent'

/** Counts the significant whitespace characters before the first visible text of the given nodes: non-breaking spaces, and any whitespace inside an Apple whitespace span. Whitespace that HTML collapses, such as the newlines and spaces of pretty-printed markup, is not counted. Returns done: true once visible text has been reached. */
const leadingIndent = (nodes: HimalayaNode[], inWhitespaceSpan = false): { width: number; done: boolean } =>
  nodes.reduce<{ width: number; done: boolean }>(
    (accum, node) => {
      if (accum.done || node.type === 'comment') return accum
      if (node.type === 'element') {
        const inner = leadingIndent(
          node.children,
          inWhitespaceSpan || APPLE_WHITESPACE_CLASSES.includes(getAttribute('class', node) ?? ''),
        )
        return { width: accum.width + inner.width, done: inner.done }
      }
      const leading = node.content.match(/^\s*/)![0]
      const width = [...leading].filter(char => inWhitespaceSpan || char === '\u00a0').length
      return { width: accum.width + width, done: leading.length < node.content.length }
    },
    { width: 0, done: false },
  )

/** Records the leading indentation of every <p> in the INDENT_ATTRIBUTE attribute, and removes blank paragraphs. Notes writes each line of a plain-text note as its own <p class="p1">, with the indentation as non-breaking spaces in Apple-converted-space spans, and each blank line as a <p> holding only a <br>. Blank lines are dropped, as they are when plain text is imported. See https://github.com/cybersemics/em/issues/6512. */
const markParagraphIndent = (nodes: HimalayaNode[]): HimalayaNode[] =>
  nodes.flatMap((node): HimalayaNode[] => {
    if (node.type !== 'element') return [node]
    if (node.tagName !== 'p') return [{ ...node, children: markParagraphIndent(node.children) }]
    const { width, done } = leadingIndent(node.children)
    // done is false when the paragraph has no visible text
    return done
      ? [{ ...node, attributes: [...node.attributes, { key: INDENT_ATTRIBUTE, value: width.toString() }] }]
      : []
  })

/** Returns true if the text node is only whitespace. */
const isEmpty = (node: Text) => /^\s*$/g.test(node.content)

/** Removes empty nodes and comments from himalaya's JSON output. */
const removeEmptyNodesAndComments = (nodes: HimalayaNode[]): HimalayaNode[] => {
  const filteredNodes = nodes.filter(
    node => node.type !== 'comment' && (node.type === 'text' ? !isEmpty(node) : !IGNORED_TAGS.includes(node.tagName)),
  )
  return filteredNodes.map(node =>
    node.type === 'element' && node.children.length > 0
      ? { ...node, children: removeEmptyNodesAndComments(node.children) }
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

  const afterFormattingTags = nodes.slice(tagsToMerge.length)
  return afterFormattingTags.length === 0 ? [mergedBlock] : [mergedBlock, ...handleFormattingTags(afterFormattingTags)]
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

/** Returns true if the node is a paragraph written by one of Apple's HTML writers, which give each paragraph style a class p1, p2, p3, etc. */
const isAppleParagraph = (node: HimalayaNode | undefined): boolean =>
  node?.type === 'element' && node.tagName === 'p' && /^p\d+$/.test(getAttribute('class', node) ?? '')

/** Checks whether Apple's paragraph boundaries are needed anywhere in the pasted HTML. */
const containsAppleParagraph = (nodes: HimalayaNode[]): boolean =>
  nodes.some(node => isAppleParagraph(node) || (node.type === 'element' && containsAppleParagraph(node.children)))

/** Converts a run of sibling <p> lines from one of Apple's HTML writers into nested Blocks. A nested list copied from ChatGPT gets a class per level (p1, p2, p3, etc.). A plain-text note copied from Notes is all p1, with the indentation written as leading whitespace (see markParagraphIndent). So a paragraph's level is its class, then its indentation. */
const paragraphsToBlocks = (paragraphs: Element[]): Block[] => {
  const root: Block = { scope: '', children: [] }

  // the stack holds the most recent paragraph at each open level, from the root down
  paragraphs.reduce<{ level: number[]; block: Block }[]>(
    (stack, paragraph) => {
      const level = [
        parseInt(getAttribute('class', paragraph)?.replace('p', '') ?? '0', 10),
        parseInt(getAttribute(INDENT_ATTRIBUTE, paragraph) ?? '0', 10),
      ]
      const parentNodes = paragraph.children as Element[]
      const text = parentNodes
        .map(el => el.children.map(child => (child as Text).content?.trim() ?? '').join(' '))
        .join(' ')
        // TODO: There must be a better place to remove bullet chars
        .replace(REGEX_PLAINTEXT_BULLET, '')
        .trim()

      // A line holding only a bullet is an empty thought, as in plain text (#4451). A lone * is not matched by
      // REGEX_PLAINTEXT_BULLET, which requires whitespace after it, because its trailing space was trimmed above.
      const block: Block = { scope: text === '*' ? '' : text, children: [] }

      // close every open paragraph that this one is not nested under
      const ancestors = _.dropRightWhile(
        stack,
        entry => entry.level[0] > level[0] || (entry.level[0] === level[0] && entry.level[1] >= level[1]),
      )
      _.last(ancestors)!.block.children.push(block)
      return [...ancestors, { level, block }]
    },
    [{ level: [-Infinity, -Infinity], block: root }],
  )

  return root.children
}

/** Converts array of HimalayaNodes to Block or array of Blocks. */
const himalayaToBlock = (nodes: HimalayaNode[]): Block | Block[] => {
  // check if nodes have formatting tag nodes. in this case merge formatting tags together.
  if (nodes.some(isFormattingTag)) {
    const merged = handleFormattingTags(nodes)
    return merged.length === 1 ? textNodeToBlock(_.head(merged) as Text) : himalayaToBlock(merged)
  }

  // handle <br> tag (which may be a WorkFlowy note or a normal line break)
  const brIndex = nodes.findIndex(isBr)

  if (brIndex !== -1) {
    const himalayaToBlocks = himalayaToBlock(handleBr(nodes, brIndex))
    return Array.isArray(himalayaToBlocks) && himalayaToBlocks.length === 1 ? himalayaToBlocks[0] : himalayaToBlocks
  }

  // A list copied from an Apple HTML writer starts with a run of <p> lines. Notes can follow it with real <ul> lists
  // (for lines it turned into a bulleted list), so only the runs of <p> lines are nested by paragraphsToBlocks, and
  // the nodes between them are converted as usual.
  if (isAppleParagraph(nodes[0]) && getAttribute('class', nodes[0] as Element) === 'p1') {
    const runs = nodes.reduce<HimalayaNode[][]>(
      (accum, node, i) =>
        i > 0 && isAppleParagraph(node) === isAppleParagraph(nodes[i - 1])
          ? [...accum.slice(0, -1), [..._.last(accum)!, node]]
          : [...accum, [node]],
      [],
    )
    return runs.flatMap(run =>
      isAppleParagraph(run[0]) ? paragraphsToBlocks(run as Element[]) : _.castArray(himalayaToBlock(run)),
    )
  }

  const blocks = nodes.map((node, index) =>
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
  const hasAppleParagraphs = tags.includes('p') && containsAppleParagraph(nodes)
  const tagsToBeStripped = tags.filter(
    (tag: string) =>
      !ALLOWED_TAGS.includes(tag) &&
      // Do not remove <style> tags without removing their content.
      // They will be removed later in removeEmptyNodesAndComments.
      tag !== 'style' &&
      // Apple paragraphs need their closing tags so a following list stays outside the paragraph.
      // Otherwise strip paragraph wrappers as usual so a list item's label stays attached to its nested list.
      (tag !== 'p' || !hasAppleParagraphs),
  )
  const regex = generateRegexToMatchTags(tagsToBeStripped)
  const strippedHtml = html.replace(regex, '')
  const strippedNodes = parse(strippedHtml)
  const blocks = himalayaToBlock(
    removeEmptyNodesAndComments(hasAppleParagraphs ? markParagraphIndent(strippedNodes) : strippedNodes),
  )
  return Array.isArray(blocks) ? blocks : [blocks]
}

export default htmlToJson
