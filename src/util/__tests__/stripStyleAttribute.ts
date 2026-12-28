import stripStyleAttribute from '../stripStyleAttribute'

it('only allow font weight, font-style, color, background-color and text-decoration', () => {
  expect(
    stripStyleAttribute(
      'color: red; background-color: white; font-weight: bold; font-size: 14px; font-style: italic; text-decoration: underline;',
    ),
  ).toBe('color: red;background-color: white;font-weight: bold;font-style: italic;text-decoration: underline;')
})

it('strip text-decoration: none', () => {
  expect(stripStyleAttribute('font-weight: bold; text-decoration: none')).toBe('font-weight: bold;')
})

it('strip font-weight: normal or 300', () => {
  expect(stripStyleAttribute('color: red; font-weight: normal')).toBe('color: red;')
  expect(stripStyleAttribute('color: red; font-weight: 300')).toBe('color: red;')
})

// https://github.com/cybersemics/em/issues/6567
it('strip a property whose value contains a quote or angle bracket', () => {
  expect(stripStyleAttribute('color: x" onmouseover="alert(1); font-weight: bold')).toBe('font-weight: bold;')
  expect(stripStyleAttribute('color: red; background-color: x><img src=x>')).toBe('color: red;')
})
