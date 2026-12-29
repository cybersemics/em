import Block from '../../@types/Block'
import htmlToJson from '../htmlToJson'

/** Parses HTML with htmlToJson, and returns the scopes of the blocks as an outline. */
const parseOutline = (html: string, { external }: { external?: boolean } = {}) => {
  /** Writes the blocks as an outline, indented by depth. */
  const outline = (blocks: Block[], depth = 0): string =>
    blocks.map(block => `${'  '.repeat(depth)}- ${block.scope}\n${outline(block.children, depth + 1)}`).join('')
  return outline(htmlToJson(html, { external }))
}

// https://github.com/cybersemics/em/issues/6451
describe('block elements', () => {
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

// https://github.com/cybersemics/em/issues/6451
describe('structure from parsed nodes', () => {
  it('keep a link in the text around it', () => {
    expect(parseOutline('<p>Some <a href="https://example.com">link</a> text</p>')).toBe(`- Some link text
`)
  })

  it('read a page wrapped in html and body', () => {
    expect(parseOutline('<html><body><p>a</p><p>b</p></body></html>')).toBe(`- a
- b
`)
  })

  it('nest an ordered list inside a list item', () => {
    expect(parseOutline('<ul><li>a<ol><li>b</li><li>c</li></ol></li></ul>')).toBe(`- a
  - b
  - c
`)
  })

  it('read a paragraph inside a list item as the text of the item', () => {
    expect(parseOutline('<ul><li><p>a</p><ul><li><p>b</p></li></ul></li></ul>')).toBe(`- a
  - b
`)
  })

  it('apply a formatting tag that wraps several paragraphs to each one', () => {
    expect(parseOutline('<i><p>a</p><p>b</p></i>')).toBe(`- <i>a</i>
- <i>b</i>
`)
  })

  it('drop the plain bold wrapper that Google Docs puts around a copy', () => {
    expect(parseOutline('<b style="font-weight:normal;" id="docs-internal-guid-1"><p>a</p><p>b</p></b>')).toBe(`- a
- b
`)
  })

  // https://github.com/cybersemics/em/pull/6557#discussion_r5041164078
  it('split formatted text at a line break, as unformatted text is, keeping the text around it', () => {
    expect(parseOutline('<p>a <b>b<br>c</b> d</p>')).toBe(`- a <b>b</b>
- <b>c</b> d
`)
  })

  // https://github.com/cybersemics/em/pull/6557#discussion_r5041152487
  it('keep a list beside the paragraphs before it, with its own hierarchy', () => {
    expect(parseOutline('<p>a</p><p>b</p><ul><li>c<ul><li>d</li></ul></li><li>e</li></ul>')).toBe(`- a
- b
- c
  - d
- e
`)
  })

  it('keep a list beside a heading before it', () => {
    expect(parseOutline('<h2>a</h2><ul><li>b</li><li>c</li></ul>')).toBe(`- a
- b
- c
`)
  })

  it('nest a list under the text before it in the same block, after another block', () => {
    expect(parseOutline('<p>a</p><div>b<ul><li>c<ul><li>d</li></ul></li><li>e</li></ul></div>')).toBe(`- a
- b
  - c
    - d
  - e
`)
  })

  it('nest a list in a list item under the last line of the item', () => {
    expect(parseOutline('<ul><li><b>a<br>b</b><ul><li>c<ul><li>d</li></ul></li><li>e</li></ul></li></ul>'))
      .toBe(`- <b>a</b>
- <b>b</b>
  - c
    - d
  - e
`)
  })

  it('keep the formatting of a ChatGPT paragraph', () => {
    expect(
      parseOutline(`<p class="p1">a <b>b</b> c</p>
<p class="p2"><span>d</span> <span>e</span></p>`),
    ).toBe(`- a <b>b</b> c
  - d e
`)
  })

  it('import nothing from blank lines', () => {
    expect(parseOutline('<p><b><br></b></p><p><b><br></b></p><p><b><br></b></p>')).toBe('')
  })
})

// https://github.com/cybersemics/em/issues/6451
// https://github.com/cybersemics/em/issues/2467
describe('attributes of external HTML', () => {
  it('drop the color of a font tag', () => {
    expect(
      parseOutline('<ul><li><b style="color: red" class="x">a</b> <font color="blue">b</font></li></ul>', {
        external: true,
      }),
    ).toBe(`- <b>a</b> b
`)
  })

  it('keep bold set by a style, as a bold tag', () => {
    expect(
      parseOutline('<ul><li><span style="font-weight: 700; color: rgb(10, 20, 30)">bold</span> text</li></ul>', {
        external: true,
      }),
    ).toBe(`- <b>bold</b> text
`)
  })

  it('keep italic set by a style, without its background color', () => {
    expect(
      parseOutline('<ul><li><span style="font-style: italic; background-color: yellow">a</span></li></ul>', {
        external: true,
      }),
    ).toBe(`- <i>a</i>
`)
  })

  it('keep underline and strikethrough set by a style, as tags', () => {
    expect(
      parseOutline(
        '<ul><li><span style="text-decoration: underline">a</span> <span style="text-decoration: line-through">b</span></li></ul>',
        { external: true },
      ),
    ).toBe(`- <u>a</u> <strike>b</strike>
`)
  })
})

// https://github.com/cybersemics/em/issues/6571
// The parser joins the lines of the text of HTML as the browser does, since its source is not read line by line.
describe('line breaks in the text of HTML', () => {
  it('join the text of a block that wraps across lines of the source', () => {
    expect(parseOutline('<p>hello\n\t\tworld</p>')).toBe(`- hello world
`)
  })

  it('join the lines of a pre that is one of several blocks', () => {
    expect(parseOutline('<ul><li>a</li><li><pre>b\nc</pre></li></ul>')).toBe(`- a
- b c
`)
  })
})

// https://github.com/cybersemics/em/issues/6683
describe('content after ChatGPT paragraphs', () => {
  it('nest a list after a ChatGPT paragraph under it', () => {
    expect(
      parseOutline(`<p class="p1">a</p>
<ul>
  <li>b</li>
</ul>`),
    ).toBe(`- a
  - b
`)
  })

  it('nest a list under the last of the ChatGPT paragraphs before it', () => {
    expect(parseOutline('<p class="p1">a</p><p class="p2">b</p><ul><li>c</li></ul>')).toBe(`- a
  - b
    - c
`)
  })

  // The list is written as Notes on iOS writes lists to the clipboard (#6509).
  it('nest a list with classes under the ChatGPT paragraph before it', () => {
    expect(
      parseOutline(
        '<head><meta charset="UTF-8"></head><p class="p1"><span class="s1">a</span></p><ul class="ul1"><li class="li1"><span class="s1">b</span></li></ul>',
      ),
    ).toBe(`- a
  - b
`)
  })

  it('import other content after ChatGPT paragraphs as it would be without them', () => {
    expect(parseOutline('<p class="p1">a</p><p>b</p><ul><li>c</li></ul>')).toBe(`- a
- b
- c
`)
  })
})
