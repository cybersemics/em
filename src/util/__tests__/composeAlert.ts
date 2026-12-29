import type SimplePath from '../../@types/SimplePath'
import composeAlert from '../../util/composeAlert'

it('splits the message into text pieces and thought pieces', () => {
  expect(composeAlert`Drop to remove ${{ thought: 'a' }} from favorites`).toEqual([
    'Drop to remove ',
    { thought: 'a' },
    ' from favorites',
  ])
})

it('merges interpolated text into the surrounding text', () => {
  const action = 'delete'
  expect(composeAlert`Drop to ${action} ${{ thought: 'a' }}`).toEqual(['Drop to delete ', { thought: 'a' }])
})

it('drops empty text between and around thought pieces', () => {
  expect(composeAlert`${{ thought: 'a' }}${{ thought: 'b' }}`).toEqual([{ thought: 'a' }, { thought: 'b' }])
})

it('keeps the thought value as stored, without converting it to visible text', () => {
  expect(composeAlert`Removed ${{ thought: '<b>a</b>' }}`).toEqual(['Removed ', { thought: '<b>a</b>' }])
})

it('splices an interpolated array of pieces into the message', () => {
  const label = composeAlert`note ${{ thought: 'a' }}`
  expect(composeAlert`Deleted ${label} from ${{ thought: 'b' }}`).toEqual([
    'Deleted note ',
    { thought: 'a' },
    ' from ',
    { thought: 'b' },
  ])
})

it('shows a missing thought value as Unknown Thought', () => {
  expect(composeAlert`${{ thought: undefined }} is immovable.`).toEqual([
    { thought: 'Unknown Thought' },
    ' is immovable.',
  ])
})

it('shows an empty thought as empty thought, without the quotes around it', () => {
  expect(composeAlert`Added "${{ thought: '' }}" to favorites`).toEqual(['Added empty thought to favorites'])
})

it('keeps a quote that is not paired on the other side of an empty thought', () => {
  expect(composeAlert`Deleted ${{ thought: '' }}"`).toEqual(['Deleted empty thought"'])
})

it('keeps an empty thought with a simplePath as a link piece, without the quotes around it', () => {
  const simplePath = ['a'] as unknown as SimplePath
  expect(composeAlert`Moved to "${{ thought: '', simplePath }}".`).toEqual([
    'Moved to ',
    { thought: '', simplePath },
    '.',
  ])
})

it('names an empty thought inside a spliced composeAlert', () => {
  const label = composeAlert`"${{ thought: '' }}"`
  expect(composeAlert`Removed ${label} from favorites`).toEqual(['Removed empty thought from favorites'])
})
