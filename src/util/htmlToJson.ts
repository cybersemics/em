import { Element, HimalayaNode, Text, parse, parseDefaults } from 'himalaya'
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

/** Returns true if the text node is only whitespace. */
const isEmpty = (node: Text) => /^\s*$/g.test(node.content)

/** Returns true if the node is a comment or an ignored tag, which are not imported. */
const isIgnored = (node: HimalayaNode): boolean =>
  node.type === 'comment' || (node.type === 'element' && IGNORED_TAGS.includes(node.tagName))

/** Returns true if the node is inline content: text, or a formatting tag. The same test groups the content that handleFormattingTags merges into one thought. */
const isInline = (node: HimalayaNode): boolean => node.type === 'text' || isFormattingTag(node)

/** Returns true if the node is a <br> tag. */
const isBr = (node: HimalayaNode): boolean => node.type === 'element' && node.tagName === 'br'

/** Returns the text of a node and its descendants, treating line breaks as spaces. */
const textContent = (node: HimalayaNode): string => {
  if (node.type === 'text') return node.content
  if (isBr(node)) return ' '
  return node.type === 'element' ? node.children.map(textContent).join('') : ''
}

/**
 * Removes comments and ignored tags from inline content, and joins the text nodes that they separated. Whitespace-only
 * text is collapsed to one space as the browser displays it, or removed where the text before it is empty or already
 * ends in whitespace. Remove leading whitespace from the next text node if a separator is already present.
 *
 * @param textBefore The text that comes before the nodes in the same run, when they are the children of a formatting tag.
 */
const cleanInline = (nodes: HimalayaNode[], textBefore = ''): HimalayaNode[] =>
  nodes
    .filter(node => !isIgnored(node))
    .reduce<HimalayaNode[]>((accum, node) => {
      const last = _.last(accum)
      const previous = _.findLast(accum, node => !!textContent(node))
      const before = previous ? textContent(previous) : textBefore

      if (node.type === 'text') {
        const text = isEmpty(node) ? (before ? ' ' : '') : node.content
        const content = /\s$/.test(before) ? text.trimStart() : text
        return !content
          ? accum
          : last?.type === 'text'
            ? [...accum.slice(0, -1), { ...last, content: last.content + content }]
            : [...accum, { ...node, content }]
      }

      if (node.type !== 'element') return [...accum, node]

      const children = cleanInline(node.children, before)
      // A formatting tag that held only redundant whitespace is removed with it.
      return node.children.length > 0 && children.length === 0 ? accum : [...accum, { ...node, children }]
    }, [])

/**
 * Removes empty nodes and comments from himalaya's JSON output. Consecutive inline nodes form a run of text, which
 * becomes a thought. Whitespace inside a run separates words, as in <b>a</b> <i>b</i> or the <span> </span> that
 * Chrome copies between words, so it is kept (#6450). A run that is only whitespace, such as the indentation between
 * <li>s, is markup formatting and is removed.
 */
const removeEmptyNodesAndComments = (nodes: HimalayaNode[]): HimalayaNode[] => {
  const runs = nodes
    .filter(node => !isIgnored(node))
    .reduce<HimalayaNode[][]>((accum, node) => {
      const run = accum[accum.length - 1]
      if (run && isInline(node) && isInline(run[run.length - 1])) run.push(node)
      else accum.push([node])
      return accum
    }, [])

  return runs.flatMap(run => {
    if (!isInline(run[0])) {
      const node = run[0] as Element
      return [node.children.length > 0 ? { ...node, children: removeEmptyNodesAndComments(node.children) } : node]
    }
    const inline = cleanInline(run)
    return inline.map(textContent).join('').trim() ? inline : []
  })
}

/** Retrieve content of Text element, optionally wrapped in a tag, and return Block. */
const textNodeToBlock = (node: Text): Block => ({
  scope: node.content.trim(),
  children: [],
})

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
      const text = textContent(node)
        .replace(/\s+/g, ' ')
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
              // An <li> that contains only <br> is also empty, since <br> is otherwise filtered out (#2826).
              node.tagName === 'li' && node.children.every(isBr)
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

/** Returns true if an <li> has a closing tag in the HTML it was parsed from. HTML allows the closing tag to be omitted, and himalaya parses the <li> the same way with or without it, so only the source tells them apart. */
const isClosedLi = (node: Element, html: string): boolean =>
  html.slice(node.position!.start.index, node.position!.end.index).toLowerCase().endsWith('</li>')

/**
 * Chrome quirk: Removes the stray <li> that Chrome adds to the start of a copied list whose last bullet is empty.
 * The stray <li> is empty and has no closing tag, and the last <li> is closed and contains only a <br>.
 * A list written that way on purpose loses its empty first bullet, since the two are identical.
 *
 * @example
 * <ul><li><li>a</li><li><br></li></ul>
 *
 * @param nodes Nodes parsed with includePositions, without empty nodes and comments.
 * @param html The HTML that the nodes were parsed from.
 */
const removeStrayFirstLi = (nodes: HimalayaNode[], html: string): HimalayaNode[] =>
  nodes.map(node => {
    if (node.type !== 'element') return node
    const children = removeStrayFirstLi(node.children, html)
    const first = children[0]
    const last = children[children.length - 1]
    const hasStrayFirstLi =
      (node.tagName === 'ul' || node.tagName === 'ol') &&
      first?.type === 'element' &&
      first.tagName === 'li' &&
      first.children.length === 0 &&
      !isClosedLi(first, html) &&
      last.type === 'element' &&
      last.tagName === 'li' &&
      last.children.length > 0 &&
      last.children.every(isBr) &&
      isClosedLi(last, html)
    return { ...node, children: hasStrayFirstLi ? children.slice(1) : children }
  })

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
  const regex = generateRegexToMatchTags(tagsToBeStripped)
  const strippedHtml = html.replace(regex, '')
  const strippedNodes = removeEmptyNodesAndComments(parse(strippedHtml, { ...parseDefaults, includePositions: true }))
  const blocks = himalayaToBlock(removeStrayFirstLi(strippedNodes, strippedHtml))
  return Array.isArray(blocks) ? blocks : [blocks]
}

export default htmlToJson
