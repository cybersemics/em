import { EM_CLIPBOARD_TYPE } from '../../constants'
import copy, { copyDeferred } from '../copy'

// Take the mobile WebKit path, which writes through the async Clipboard API.
vi.mock('../../browser', async importOriginal => ({
  ...(await importOriginal<typeof import('../../browser')>()),
  isSafari: () => true,
  isTouch: true,
}))

/** The types of each ClipboardItem written, in order. */
let writes: string[][] = []

/** Stands in for ClipboardItem, which jsdom does not implement, recording the types it is given. */
class FakeClipboardItem {
  types: string[]
  // eslint-disable-next-line jsdoc/require-jsdoc
  constructor(items: Record<string, unknown>) {
    this.types = Object.keys(items)
  }
}

/** Stands in for navigator.clipboard.write, rejecting a write that includes a type in rejectedTypes. */
const fakeWrite = (rejectedTypes: string[]) =>
  vi.fn(async (items: FakeClipboardItem[]) => {
    const types = items.flatMap(item => item.types)
    writes.push(types)
    if (types.some(type => rejectedTypes.includes(type)))
      throw new DOMException('Type not supported', 'NotAllowedError')
  })

/** Lets the promise chain of a write settle. The writes involve no timers, only promises. */
const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

beforeEach(() => {
  writes = []
  vi.stubGlobal('ClipboardItem', FakeClipboardItem)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

/** Replaces navigator.clipboard with a fake whose write rejects the given types. */
const stubClipboard = (rejectedTypes: string[] = []) =>
  Object.defineProperty(navigator, 'clipboard', { value: { write: fakeWrite(rejectedTypes) }, configurable: true })

it('writes the em marker with the text and html through the async Clipboard API', async () => {
  stubClipboard()
  copy('a', { html: '<b>a</b>' })
  await settle()
  expect(writes).toHaveLength(1)
  expect(writes[0]).toEqual(['text/plain', 'text/html', EM_CLIPBOARD_TYPE])
})

it('writes again without the em marker if the write with it is rejected', async () => {
  stubClipboard([EM_CLIPBOARD_TYPE])
  copy('a', { html: '<b>a</b>' })
  await settle()
  expect(writes).toHaveLength(2)
  expect(writes[1]).toEqual(['text/plain', 'text/html'])
})

it('writes the em marker for a copy whose content is not known yet', async () => {
  stubClipboard()
  copyDeferred(Promise.resolve({ text: 'a', html: '<b>a</b>' }))
  await settle()
  expect(writes).toHaveLength(1)
  expect(writes[0]).toEqual(['text/plain', 'text/html', EM_CLIPBOARD_TYPE])
})

it('writes again without the em marker if a deferred write with it is rejected', async () => {
  stubClipboard([EM_CLIPBOARD_TYPE])
  copyDeferred(Promise.resolve({ text: 'a', html: '<b>a</b>' }))
  await settle()
  expect(writes).toHaveLength(2)
  expect(writes[1]).toEqual(['text/plain', 'text/html'])
})
