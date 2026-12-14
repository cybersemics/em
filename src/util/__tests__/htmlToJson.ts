import Block from '../../@types/Block'
import htmlToJson from '../htmlToJson'
import textToHtml from '../textToHtml'

/** Parses HTML as every import does, and returns the scopes of the blocks as an outline. */
const parseOutline = (html: string) => {
  /** Writes the blocks as an outline, indented by depth. */
  const outline = (blocks: Block[], depth = 0): string =>
    blocks.map(block => `${'  '.repeat(depth)}- ${block.scope}\n${outline(block.children, depth + 1)}`).join('')
  return outline(htmlToJson(textToHtml(html)))
}

// https://github.com/cybersemics/em/issues/6451
describe.skip('block elements', () => {
  it('parse a heading and a paragraph as siblings', () => {
    expect(parseOutline('<h2>Heading</h2><p>Some text</p>')).toBe(`- Heading
- Some text
`)
  })

  it('parse a heading and a paragraph with attributes as siblings', () => {
    expect(parseOutline('<h2 style="color: red">Heading</h2><p style="color: red">Some text</p>')).toBe(`- Heading
- Some text
`)
  })

  it('keep the formatting of a paragraph with attributes', () => {
    expect(parseOutline('<h2 style="color: red">Heading</h2><p style="color: red">Some <b>bold</b> text</p>'))
      .toBe(`- Heading
- Some <b>bold</b> text
`)
  })

  it('parse table cells as siblings', () => {
    expect(parseOutline('<table><tr><td>Name</td><td>Value</td></tr></table>')).toBe(`- Name
- Value
`)
  })

  it('parse table cells with attributes as siblings', () => {
    expect(
      parseOutline('<table><tr><td style="padding: 6px">Name</td><td style="padding: 6px">Value</td></tr></table>'),
    ).toBe(`- Name
- Value
`)
  })

  // https://github.com/cybersemics/em/issues/6375
  it('parse each paragraph as its own block', () => {
    expect(parseOutline('<p>a</p>\n<p>b</p>\n<p>c</p>')).toBe(`- a
- b
- c
`)
  })
})
