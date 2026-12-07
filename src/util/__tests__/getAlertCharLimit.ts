import getAlertCharLimit from '../getAlertCharLimit'

it('keeps the ellipsize default on a phone', () => {
  expect(getAlertCharLimit({ innerWidth: 375, fontSize: 18 })).toBe(16)
})

it('grows with the screen width', () => {
  expect(getAlertCharLimit({ innerWidth: 768, fontSize: 18 })).toBe(23)
  expect(getAlertCharLimit({ innerWidth: 1280, fontSize: 18 })).toBe(38)
  expect(getAlertCharLimit({ innerWidth: 1920, fontSize: 18 })).toBe(57)
})

it('shrinks as the font size grows, since each character is wider', () => {
  expect(getAlertCharLimit({ innerWidth: 1280, fontSize: 24 })).toBe(28)
})
