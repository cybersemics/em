import { screen } from '@testing-library/dom'
import { act } from 'react'
import { importTextActionCreator as importText } from '../../actions/importText'
import createTestApp, { cleanupTestApp } from '../../test-helpers/createTestApp'
import dispatch from '../../test-helpers/dispatch'

beforeEach(createTestApp)
afterEach(cleanupTestApp)

it('renders the email annotation on a plain email address', async () => {
  await dispatch([
    importText({
      text: `
        - a
          - foo@bar.com
      `,
    }),
  ])

  await act(vi.runOnlyPendingTimersAsync)

  expect(screen.getByLabelText('email-link')).toHaveAttribute('href', 'mailto:foo@bar.com')
})

it('renders the email annotation when a foreColor is applied', async () => {
  await dispatch([
    importText({
      text: `
        - a
          - <font color="#ff573d">foo@bar.com</font>
      `,
    }),
  ])

  await act(vi.runOnlyPendingTimersAsync)

  expect(screen.getByLabelText('email-link')).toHaveAttribute('href', 'mailto:foo@bar.com')
})

it('renders the email annotation when a backColor is applied', async () => {
  await dispatch([
    importText({
      text: `
        - a
          - <span style="background-color: rgb(223, 122, 1);">foo@bar.com</span>
      `,
    }),
  ])

  await act(vi.runOnlyPendingTimersAsync)

  expect(screen.getByLabelText('email-link')).toHaveAttribute('href', 'mailto:foo@bar.com')
})

it('renders the url annotation on a thought that is exactly a url', async () => {
  await dispatch([
    importText({
      text: `
        - https://test.com
      `,
    }),
  ])

  await act(vi.runOnlyPendingTimersAsync)

  expect(screen.getByLabelText('url-link')).toHaveAttribute('href', 'https://test.com')
})

it('renders the url annotation on a thought that contains a url, linking only the url', async () => {
  await dispatch([
    importText({
      text: `
        - Read and make sense of https://github.com/cybersemics/em/blob/main/docs/import-pipeline.md today
      `,
    }),
  ])

  await act(vi.runOnlyPendingTimersAsync)

  expect(screen.getByLabelText('url-link')).toHaveAttribute(
    'href',
    'https://github.com/cybersemics/em/blob/main/docs/import-pipeline.md',
  )
})

it('renders the url annotation on a thought that contains multiple urls, linking the last one', async () => {
  await dispatch([
    importText({
      text: `
        - compare https://first.com with https://second.com before deciding
      `,
    }),
  ])

  await act(vi.runOnlyPendingTimersAsync)

  expect(screen.getByLabelText('url-link')).toHaveAttribute('href', 'https://second.com')
})

it('does not render the url annotation on a thought without a url', async () => {
  await dispatch([
    importText({
      text: `
        - this thought has no link in it
      `,
    }),
  ])

  await act(vi.runOnlyPendingTimersAsync)

  expect(screen.queryByLabelText('url-link')).toBeNull()
})

it('does not render the email annotation on a non-email thought', async () => {
  await dispatch([
    importText({
      text: `
        - a
          - <font color="#ff573d">b</font>
      `,
    }),
  ])

  await act(vi.runOnlyPendingTimersAsync)

  expect(screen.queryByLabelText('email-link')).toBeNull()
})

// Parity with main for the first #5491 PR. Remove when notes show link icons and superscripts (#6530).
it('does not render the url annotation on a note that contains a url', async () => {
  await dispatch([
    importText({
      text: `
        - a
          - =note
            - https://test.com
      `,
    }),
  ])

  await act(vi.runOnlyPendingTimersAsync)

  expect(screen.queryByLabelText('url-link')).toBeNull()
})

// Parity with main for the first #5491 PR. Remove when notes show link icons and superscripts (#6530).
it('does not render the email annotation on a note that is an email address', async () => {
  await dispatch([
    importText({
      text: `
        - a
          - =note
            - foo@bar.com
      `,
    }),
  ])

  await act(vi.runOnlyPendingTimersAsync)

  expect(screen.queryByLabelText('email-link')).toBeNull()
})
