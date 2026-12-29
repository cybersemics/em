import { Element, HimalayaNode, Text, parse, parseDefaults } from 'himalaya'
import _ from 'lodash'
import Block from '../@types/Block'
import { BLOCK_TAGS, REGEX_PLAINTEXT_BULLET } from '../constants'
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

/** Returns true if the node is a WorkFlowy note. */
const isWorkflowyNote = (node: HimalayaNode) => node.type === 'element' && getAttribute('aria-label', node) === 'note'

/** Returns true if the node is a paragraph of a ChatGPT list, whose class (p1, p2, …) gives its depth. */
const isChatGptParagraph = (node: HimalayaNode) =>
  node.type === 'element' && node.tagName === 'p' && /^p\d+$/.test(getAttribute('class', node) ?? '')

/** Returns true if the node is a list, list item or line break, which himalayaToBlock reads as structure. */
const isList = (node: HimalayaNode) => node.type === 'element' && ['ul', 'ol', 'li', 'br'].includes(node.tagName)

/** Returns true if the node is read as structure: a list, a ChatGPT paragraph, or a WorkFlowy note. */
const isStructure = (node: HimalayaNode) => isList(node) || isChatGptParagraph(node) || isWorkflowyNote(node)

/** Returns true if the node is a block element that only contains other content, such as a <p>, <div> or table cell. */
const isBlockContainer = (node: HimalayaNode) =>
  node.type === 'element' && BLOCK_TAGS.includes(node.tagName) && !isStructure(node)

/** Returns true if the node is a <b> or <strong> that sets a normal font weight, such as the one Google Docs wraps around every copy. It is not bold, so it is not formatting. */
const isPlainWrapper = (node: HimalayaNode) =>
  node.type === 'element' &&
  ['b', 'strong'].includes(node.tagName) &&
  /font-weight:\s*(normal|[1-4]00)\b/i.test(getAttribute('style', node) ?? '')

/** Returns true if the node is a formatting tag that formats its text. */
const isFormatting = (node: HimalayaNode) => isFormattingTag(node) && !isPlainWrapper(node)

/** Returns true if the node holds blocks, so its content is more than one thought. */
const hasBlocks = (node: HimalayaNode): boolean =>
  node.type === 'element' &&
  node.children.some(child => isBlockContainer(child) || isStructure(child) || hasBlocks(child))

/** Returns true if the node is inline content, which joins the text around it in one thought: text, or an element that is neither a block nor structure, nor holds any. A browser shows unknown elements inline too. */
const isInline = (node: HimalayaNode): boolean =>
  node.type === 'text' ||
  (node.type === 'element' && !isIgnored(node) && !isBlockContainer(node) && !isStructure(node) && !hasBlocks(node))

/** Returns the formatting tags that a style sets, such as the font-weight that Google Docs writes for bold, as em writes them. */
const styleToTags = (style: string): string[] => {
  const declarations = style
    .toLowerCase()
    .split(';')
    .map(declaration => declaration.split(':').map(part => part.trim()))
  /** Returns the value of a property, or an empty string if it is not set. */
  const value = (name: string) => declarations.find(([property]) => property === name)?.[1] ?? ''
  const weight = value('font-weight')
  const decoration = `${value('text-decoration')} ${value('text-decoration-line')}`
  return [
    ...(weight === 'bold' || weight === 'bolder' || +weight >= 500 ? ['b'] : []),
    ...(/italic|oblique/.test(value('font-style')) ? ['i'] : []),
    ...(decoration.includes('underline') ? ['u'] : []),
    ...(decoration.includes('line-through') ? ['strike'] : []),
  ]
}

/**
 * Drops the attributes of HTML pasted from outside em, such as the colors of a web page, which suit that page rather
 * than em (#2467). A <span> or <font> is replaced by the formatting tags its style sets, such as <b> for a bold
 * font-weight, or by its content if it sets none. Other formatting tags are written without their attributes anyway
 * (see formattingNodeToHtml). The attributes that structure is read from, such as ChatGPT's classes and WorkFlowy's
 * notes, are read before anything is written, so they are unaffected.
 */
const dropExternalAttributes = (nodes: HimalayaNode[]): HimalayaNode[] =>
  nodes.flatMap((node): HimalayaNode[] => {
    if (node.type !== 'element') return [node]
    const children = dropExternalAttributes(node.children)
    if (!isFormattingTag(node) || !['span', 'font'].includes(node.tagName)) return [{ ...node, children }]
    return styleToTags(getAttribute('style', node) ?? '').reduceRight<HimalayaNode[]>(
      (content, tagName) => [{ type: 'element', tagName, attributes: [], children: content } as Element],
      children,
    )
  })

/** Returns true if the node is a <br> tag. */
const isBr = (node: HimalayaNode): boolean => node.type === 'element' && node.tagName === 'br'

/** Returns the text of a node and its descendants, treating line breaks as spaces. */
const textContent = (node: HimalayaNode): string => {
  if (node.type === 'text') return node.content
  if (isBr(node)) return ' '
  return node.type === 'element' ? node.children.map(textContent).join('') : ''
}

/**
 * Prepares inline content to be merged into a thought's text. Comments and ignored tags are removed, a line break
 * becomes a space, and an inline element that is not formatting, such as a link, is replaced by its content.
 * Whitespace-only text is collapsed to one space as the browser displays it, or removed where the text before it is
 * empty or already ends in whitespace, and so is the whitespace at the start of other text after such text. A line
 * break in text, with the whitespace around it, is also collapsed to one space, since a thought is a single line. Other
 * whitespace inside inline content, such as the spaces typed in a thought that em copies, is kept.
 *
 * @param textBefore The text that comes before the nodes in the same run, when they are the children of an element.
 */
const cleanInline = (nodes: HimalayaNode[], textBefore = ''): HimalayaNode[] =>
  nodes
    .filter(node => !isIgnored(node))
    .reduce<HimalayaNode[]>((accum, node) => {
      const previous = _.findLast(accum, node => !!textContent(node))
      const before = previous ? textContent(previous) : textBefore

      if (node.type === 'text' ? isEmpty(node) : isBr(node)) {
        return !before || /\s$/.test(before) ? accum : [...accum, { type: 'text', content: ' ' } as Text]
      }

      if (node.type === 'text') {
        const joined = node.content.replace(/\s*\n\s*/g, ' ')
        const content = /\s$/.test(before) ? joined.trimStart() : joined
        return content ? [...accum, { ...node, content }] : accum
      }

      if (node.type !== 'element') return accum

      const children = cleanInline(node.children, before)
      return !isFormatting(node)
        ? [...accum, ...children]
        : // A formatting tag that held only redundant whitespace is removed with it.
          node.children.length > 0 && children.length === 0
          ? accum
          : [...accum, { ...node, children }]
    }, [])

/** Applies a formatting tag that wraps blocks, such as the <i> that Notes puts around several paragraphs, to the text of each block inside it, so that each block keeps the formatting as a thought of its own. */
const distributeFormatting = (formatting: Element, node: HimalayaNode): HimalayaNode =>
  node.type === 'element' && (isBlockContainer(node) || isStructure(node) || hasBlocks(node))
    ? { ...node, children: node.children.map(child => distributeFormatting(formatting, child)) }
    : node.type === 'comment' || isIgnored(node) || (node.type === 'element' && node.tagName === 'br')
      ? node
      : { ...formatting, children: [node] }

/** The text of a block element that holds no blocks of its own, such as a paragraph or heading. A list after it stays beside it rather than nesting under it. */
type ParagraphText = Text & { paragraph: true }

/** Returns true if the node is the text of a paragraph, heading or other block element. */
const isParagraphText = (node: HimalayaNode | undefined): node is ParagraphText =>
  node?.type === 'text' && (node as ParagraphText).paragraph === true

/**
 * Splits an inline element, such as a formatting tag, around each line break inside it, as in one <b>two<br>three</b>
 * four. The break then separates the text around it into thoughts as it does in unformatted text, while the text on
 * each side stays with its own formatting. An element that holds blocks is left whole, since its formatting is applied
 * to each block inside it.
 */
const splitAtBreaks = (nodes: HimalayaNode[]): HimalayaNode[] =>
  nodes.flatMap((node): HimalayaNode[] => {
    if (node.type !== 'element' || isBr(node) || isIgnored(node) || isBlockContainer(node) || isStructure(node)) {
      return [node]
    }
    const children = splitAtBreaks(node.children)
    if (
      !children.some(isBr) ||
      children.some(child => !isBr(child) && (isBlockContainer(child) || isStructure(child) || hasBlocks(child)))
    ) {
      return [{ ...node, children }]
    }
    return children
      .reduce<HimalayaNode[][]>(
        (groups, child) => (isBr(child) ? [...groups, []] : [...groups.slice(0, -1), [..._.last(groups)!, child]]),
        [[]],
      )
      .flatMap((group, index): HimalayaNode[] => [
        ...(index > 0 ? [{ type: 'element', tagName: 'br', attributes: [], children: [] } as Element] : []),
        ...(group.length > 0 ? [{ ...node, children: group }] : []),
      ])
  })

/**
 * Removes empty nodes and comments from himalaya's JSON output, and builds the structure that himalayaToBlock reads
 * from the parsed nodes alone, so that an element parses the same way with or without attributes (#6451).
 *
 * Each run of consecutive inline nodes is merged into one text node, with formatting tags written as HTML. A run is
 * the text of one thought. Whitespace inside a run separates words, as in <b>a</b> <i>b</i> or the <span> </span>
 * that Chrome copies between words, so it is kept (#6450). A run that is only whitespace, such as the indentation
 * between <li>s, is markup formatting and is removed.
 *
 * A block element, such as a <p>, heading or table cell, is replaced by its content. Its runs become text nodes of
 * their own, so each block becomes its own thought (#6375). When it holds no blocks of its own, its text is marked as a
 * paragraph's, so that a list after it stays beside it.
 *
 * Lists, ChatGPT paragraphs and WorkFlowy notes are kept as elements for himalayaToBlock. An <ol> is read as a list,
 * like a <ul>.
 */
const removeEmptyNodesAndComments = (nodes: HimalayaNode[]): HimalayaNode[] => {
  const runs = splitAtBreaks(nodes)
    .filter(node => !isIgnored(node))
    .reduce<HimalayaNode[][]>((accum, node) => {
      const run = accum[accum.length - 1]
      if (run && isInline(node) && isInline(run[run.length - 1])) run.push(node)
      else accum.push([node])
      return accum
    }, [])

  return runs.flatMap((run): HimalayaNode[] => {
    const [node] = run
    if (!isInline(node)) {
      if (node.type !== 'element') return []
      if (isStructure(node)) {
        const children = removeEmptyNodesAndComments(node.children)
        return [
          {
            ...node,
            tagName: node.tagName === 'ol' ? 'ul' : node.tagName,
            // Inside a list item, the text of a paragraph is the item's own text, and a list after it is the item's
            // children, as in Google Docs' <li><p>.
            children:
              node.tagName === 'li'
                ? children.map(child => (isParagraphText(child) ? _.omit(child, 'paragraph') : child))
                : children,
          },
        ]
      }
      if (isFormatting(node)) {
        return removeEmptyNodesAndComments(node.children.map(child => distributeFormatting(node, child)))
      }
      const content = removeEmptyNodesAndComments(node.children)
      return hasBlocks({ ...node, children: node.children.filter(child => !isBr(child)) })
        ? content
        : content.map(child => (child.type === 'text' ? ({ ...child, paragraph: true } as ParagraphText) : child))
    }
    const inline = cleanInline(run)
    if (!inline.map(textContent).join('').trim()) return []
    const content = inline
      .map(node => (node.type === 'text' ? node.content : node.type === 'element' ? formattingNodeToHtml(node) : ''))
      .join('')
    return [{ type: 'text', content } as Text]
  })
}

/** Retrieve content of Text element, optionally wrapped in a tag, and return Block. */
const textNodeToBlock = (node: Text): Block => ({
  scope: node.content.trim(),
  children: [],
})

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
  // handle <br> tag (which may be a WorkFlowy note or a normal line break)
  const brIndex = nodes.findIndex(isBr)

  if (brIndex !== -1) {
    const himalayaToBlocks = himalayaToBlock(handleBr(nodes, brIndex))
    return Array.isArray(himalayaToBlocks) && himalayaToBlocks.length === 1 ? himalayaToBlocks[0] : himalayaToBlocks
  }

  // ChatGPT renders nested lists as sibling <p> elements with class p1, p2, p3, etc.
  // Therefore, we need to build up the hierarchy based on the class rather than the indentation level.
  // A list right after the paragraphs nests under the last of them, as a list does after a list item, and other content
  // after them is converted as it would be without them (#6683).
  if (nodes[0] && isChatGptParagraph(nodes[0]) && getAttribute('class', nodes[0] as Element) === 'p1') {
    const paragraphs = _.takeWhile(nodes, isChatGptParagraph) as Element[]
    const [next, ...rest] = nodes.slice(paragraphs.length)
    const list = next?.type === 'element' && next.tagName === 'ul' ? next : undefined
    let currentIndent = 0

    // the start block is a dummy block that will be removed at the end
    const stack: Block[] = [
      {
        scope: 'DUMMY',
        children: [],
      },
    ]

    paragraphs.forEach(node => {
      const indent = parseInt(getAttribute('class', node)?.replace('p', '') ?? '0', 10)
      // The paragraph's inline content is merged into one text node, with its formatting tags written as HTML.
      const text = node.children
        .map(child => (child.type === 'text' ? child.content : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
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

    if (list) _.last(stack)!.children.push(...(ulToBlock(list, _.last(paragraphs)!) as Block[]))

    return [...stack[0].children, ..._.castArray(himalayaToBlock(list ? rest : nodes.slice(paragraphs.length)))]
  }

  const converted = nodes.map((node, index) =>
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

  // A list after the text of a paragraph, heading or other block element stays beside it, with its own hierarchy, and
  // so does a list right after that one. A list after plain text nests under it (#1554).
  const blocks = converted.reduce<{ blocks: (Block | Block[])[]; beside: boolean }>(
    (accum, block, index) => {
      const node = nodes[index]
      const previous = nodes[index - 1]
      const beside =
        Array.isArray(block) &&
        node.type === 'element' &&
        node.tagName === 'ul' &&
        (isParagraphText(previous) || (accum.beside && previous?.type === 'element' && previous.tagName === 'ul'))
      return { blocks: beside ? [...accum.blocks, ...block] : [...accum.blocks, block], beside }
    },
    { blocks: [], beside: false },
  ).blocks

  if (Array.isArray(blocks[0])) return blocks.flat()

  // The blocks converted from a list, as opposed to other content that converts to several blocks, such as a list item
  // whose own items himalaya nests directly inside it.
  const lists = new Set(
    converted.filter((block, index) => {
      const node = nodes[index]
      return Array.isArray(block) && node.type === 'element' && node.tagName === 'ul'
    }),
  )

  // retrieve first chunk, if the first element is Block and the second is Block[], join children (Block[]) with parent (Block).
  const [first, rest] = blocks
  const result =
    !Array.isArray(first) && Array.isArray(rest)
      ? joinChildren(blocks)
      : // Otherwise a list nests under the block right before it, as it does after plain text (#1554), even when other
        // text comes first, as in a list item whose text a line break splits. Other content that converts to several
        // blocks keeps its first block as the parent of the rest.
        blocks.reduce<Block[]>((accum, blockOrArray) => {
          if (!Array.isArray(blockOrArray)) return [...accum, blockOrArray]
          const previous = _.last(accum)
          if (lists.has(blockOrArray) && previous) {
            return [...accum.slice(0, -1), { ...previous, children: [...previous.children, ...blockOrArray] }]
          }
          const [head, ...tail] = blockOrArray
          return [...accum, { ...head, children: [...head.children, ...tail] }]
        }, [])

  return result
}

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

/**
 * Parses input HTML and saves in JSON array using Himalaya.
 *
 * @param html The HTML to parse.
 * @param options.external The HTML was pasted from outside em, so its colors and other attributes are dropped, and the formatting its styles set is kept as formatting tags. HTML that em wrote itself keeps them.
 */
const htmlToJson = (html: string, { external = false }: { external?: boolean } = {}) => {
  const parsed = parse(html, { ...parseDefaults, includePositions: true })
  const nodes = removeEmptyNodesAndComments(external ? dropExternalAttributes(parsed) : parsed)
  const blocks = himalayaToBlock(removeStrayFirstLi(nodes, html))
  return Array.isArray(blocks) ? blocks : [blocks]
}

export default htmlToJson
