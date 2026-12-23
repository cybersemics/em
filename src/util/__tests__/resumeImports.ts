import * as idb from 'idb-keyval'
import ResumeImport from '../../@types/ResumeImport'
import { HOME_PATH } from '../../constants'
import resumeImports from '../resumeImports'

vi.mock('idb-keyval')

/** Returns an unfinished import with the given id. */
const unfinishedImport = (id: string): ResumeImport => ({
  id,
  lastModified: 0,
  name: id,
  path: HOME_PATH,
  size: 0,
  thoughtsImported: 0,
})

it('reads the other unfinished imports when the raw text of one cannot be read', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(idb.get).mockImplementation(async key => {
    if (key === 'resume-imports-a') throw new Error('Read failed')
    return '- x'
  })

  const files = await resumeImports.withText([unfinishedImport('a'), unfinishedImport('b')])

  expect(files).toEqual([{ ...unfinishedImport('b'), text: '- x' }])
})
