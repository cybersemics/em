import { Element } from 'himalaya'
import _ from 'lodash'
import stripStyleAttribute from './stripStyleAttribute'

/**
 * Escapes an attribute value for writing between double quotes. The himalaya parser keeps a value as it appears in the
 * source, with its entities intact, so only a literal double quote needs escaping. A value written in single quotes can
 * contain one, which would otherwise end the attribute and let the rest of the value be read as attributes of its own,
 * such as an event handler (#6567).
 */
const escapeAttributeValue = (value: string): string => value.replaceAll('"', '&quot;')

/** Replace font to span return a new object with attributes. */
const replaceFontToSpan = (node: Element) => {
  if (node.tagName === 'font') {
    const newAttributes = node.attributes.map(attr => {
      return attr.key === 'style'
        ? { key: attr.key, value: attr.value }
        : {
            key: 'style',
            value: `${attr.key}: ${attr.value}`,
          }
    })

    // Return a new object that represents the updated node
    return {
      ...node,
      tagName: 'span',
      attributes: newAttributes,
    }
  }
  return node
}

/** Converts a formatting node to HTML. */
const formattingNodeToHtml = (node: Element) => {
  const content: string = node.children.reduce((acc, child) => {
    return acc + (child.type === 'text' ? child.content : child.type === 'comment' ? '' : formattingNodeToHtml(child))
  }, '')
  const newNode = replaceFontToSpan(node)
  if (newNode.tagName === 'span') {
    const styleAttributes = _.filter(newNode.attributes, { key: 'style' })

    const strippedStyleAttribute = stripStyleAttribute(
      styleAttributes
        .filter(obj => obj.key === 'style')
        .map(obj => obj.value.trim().replace(/;$/, ''))
        .join('; '),
    )

    return strippedStyleAttribute.length > 0
      ? `<${newNode.tagName} style="${escapeAttributeValue(strippedStyleAttribute)}">${content}</${newNode.tagName}>`
      : content
  }

  return `<${newNode.tagName}>${content}</${newNode.tagName}>`
}

export default formattingNodeToHtml
