import composeAlert from '../../util/composeAlert'
import getAlertPlainText from '../../util/getAlertPlainText'

it('joins the pieces into plain text', () => {
  expect(getAlertPlainText(composeAlert`Drop to remove ${{ thought: 'a' }} from favorites`)).toBe(
    'Drop to remove a from favorites',
  )
})

it('converts thought values to visible text', () => {
  expect(getAlertPlainText(composeAlert`Removed ${{ thought: '<b>Tom</b> &amp; Jerry' }} from favorites`)).toBe(
    'Removed Tom & Jerry from favorites',
  )
})
