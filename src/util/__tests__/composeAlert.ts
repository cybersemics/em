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
