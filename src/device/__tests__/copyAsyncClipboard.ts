import { EM_CLIPBOARD_TYPE } from '../../constants'
import { writeAsyncClipboard } from '../copy'

// A browser that rejects the marker as a ClipboardItem type would otherwise copy only plain text. No browser em
// supports rejects it today, so the retry is tested with a write that does.
it('writes again without the em marker if the write with it is rejected', async () => {
  const writes: string[][] = []
  const fallback = vi.fn()

  /** Records the types of each write, and rejects one that includes the em marker. */
  const writeItem = async (data: Record<string, unknown>) => {
    writes.push(Object.keys(data))
    if (EM_CLIPBOARD_TYPE in data) throw new DOMException('Type not supported', 'NotAllowedError')
  }

  await writeAsyncClipboard(new Blob(['a']), new Blob(['<b>a</b>']), fallback, writeItem)

  expect(writes).toEqual([
    ['text/plain', 'text/html', EM_CLIPBOARD_TYPE],
    ['text/plain', 'text/html'],
  ])
  expect(fallback).not.toHaveBeenCalled()
})
