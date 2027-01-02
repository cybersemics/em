import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { act } from 'react'
import { importTextActionCreator as importText } from '../../actions/importText'
import { toggleCommandUniverseActionCreator as toggleCommandUniverse } from '../../actions/toggleCommandUniverse'
import { isMac } from '../../browser'
import store from '../../stores/app'
import commandUniverseSearchSortStore from '../../stores/commandUniverseSearchSortStore'
import storageModel from '../../stores/storageModel'
import click from '../../test-helpers/click'
import createTestApp, { cleanupTestApp } from '../../test-helpers/createTestApp'
import dispatch from '../../test-helpers/dispatch'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import durations from '../../util/durations'

// Real Motion retains its lifecycle while page transitions complete immediately in these interaction tests.
vi.mock('../CommandUniverse/commandUniverseMotion', () => ({ default: { duration: 0, ease: 'linear' } }))

beforeEach(async () => {
  const matchMedia = window.matchMedia
  vi.spyOn(window, 'matchMedia').mockImplementation(query => ({
    ...matchMedia(query),
    matches: query === '(min-width: 600px)',
  }))
  await createTestApp()
  // The platform default sort order is read once when the ministore loads, before this stub exists. Start where an app
  // loaded at the desktop width would.
  commandUniverseSearchSortStore.update({ sortOrder: 'recent' })
})
afterEach(async () => {
  await act(async () => {
    store.dispatch(toggleCommandUniverse({ value: false }))
  })
  cleanup()
  await cleanupTestApp()
  vi.restoreAllMocks()
})

it('opens with the desktop shortcut and navigates a disabled command to details, and retains search on Back', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  await act(async () => {
    fireEvent.keyDown(window, { key: 'p', [isMac ? 'metaKey' : 'ctrlKey']: true })
    await vi.runAllTimersAsync()
  })
  const search = screen.getByRole('textbox', { name: 'Search for a command' })
  expect(search).toHaveFocus()
  await user.type(search, 'indent')
  await user.click(screen.getByRole('option', { name: 'Indent' }))
  // The alert fades in from transparent.
  await act(() => vi.advanceTimersByTimeAsync(durations.get('medium')))
  expect(screen.getByText("Indent isn't available right now")).toBeVisible()
  await user.click(search)
  await user.keyboard('{Tab}')
  await act(vi.runAllTimersAsync)
  expect(screen.getByRole('heading', { name: 'Indent' })).toBeVisible()
  await user.keyboard('{Shift>}{Tab}{/Shift}')
  await act(vi.runAllTimersAsync)
  expect(screen.getByRole('textbox', { name: 'Search for a command' })).toHaveValue('indent')
  expect(screen.getByRole('textbox', { name: 'Search for a command' })).toHaveFocus()
})

it('executes a command from the list and refreshes recent commands on a fresh open', async () => {
  await act(async () => {
    store.dispatch(toggleCommandUniverse({ value: true }))
    await vi.runAllTimersAsync()
  })
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const search = screen.getByRole('textbox', { name: 'Search for a command' })
  await user.type(search, 'new thought')
  await user.click(screen.getByRole('option', { name: 'New Thought' }))
  await act(vi.runAllTimersAsync)
  expect(screen.queryByRole('listbox', { name: 'Commands' })).not.toBeInTheDocument()
  await act(async () => {
    store.dispatch(toggleCommandUniverse({ value: true }))
    await vi.runAllTimersAsync()
  })
  expect(screen.getByRole('textbox', { name: 'Search for a command' })).toHaveValue('')
  expect(screen.getByRole('option', { selected: true })).toHaveAccessibleName('New Thought')
})

it('moves between recent commands with arrows, preserves caret keys, and closes with Escape', async () => {
  storageModel.set('recentCommands', ['newThought', 'settings'])
  await act(async () => {
    store.dispatch(toggleCommandUniverse({ value: true }))
    await vi.runAllTimersAsync()
  })
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  expect(screen.getByRole('option', { selected: true })).toHaveAccessibleName('New Thought')
  await user.keyboard('{ArrowDown}')
  expect(screen.getByRole('option', { name: 'Settings', selected: true })).toBeVisible()
  await user.keyboard('{ArrowUp}')
  expect(screen.getByRole('option', { selected: true })).toHaveAccessibleName('New Thought')
  await user.keyboard('new{ArrowLeft}')
  expect(screen.getByRole('textbox', { name: 'Search for a command' })).toHaveFocus()
  await user.keyboard('{Escape}')
  await act(vi.runAllTimersAsync)
  expect(screen.queryByRole('listbox', { name: 'Commands' })).not.toBeInTheDocument()
})

it('keeps sorting controlled, restores search focus, and handles empty results and composition', async () => {
  await act(async () => {
    store.dispatch(toggleCommandUniverse({ value: true }))
    await vi.runAllTimersAsync()
  })
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  await user.click(screen.getByRole('button', { name: 'Group commands' }))
  expect(screen.getByRole('radio', { name: 'Recently used' })).toBeChecked()
  await user.click(screen.getByRole('radio', { name: 'Type' }))
  expect(screen.getByRole('heading', { name: 'Creating Thoughts' })).toBeVisible()
  const search = screen.getByRole('textbox', { name: 'Search for a command' })
  expect(search).toHaveFocus()
  await user.type(search, 'qzxqzxqzxqzxqzx')
  expect(screen.getByRole('status')).toHaveTextContent('No matching commands')
  await user.clear(search)
  expect(screen.getByRole('heading', { name: 'Creating Thoughts' })).toBeVisible()
  fireEvent.keyDown(search, { key: 'Enter', isComposing: true })
  expect(screen.getByRole('listbox', { name: 'Commands' })).toBeVisible()
})

it('moves focus by page with PageDown and PageUp', async () => {
  storageModel.set('recentCommands', ['newThought', 'settings'])
  await act(async () => {
    store.dispatch(toggleCommandUniverse({ value: true }))
    await vi.runAllTimersAsync()
  })
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  expect(screen.getByRole('option', { selected: true })).toHaveAccessibleName('New Thought')
  await user.keyboard('{PageDown}')
  expect(screen.getByRole('option', { selected: true })).not.toHaveAccessibleName('New Thought')
  await user.keyboard('{PageUp}')
  expect(screen.getByRole('option', { selected: true })).toHaveAccessibleName('New Thought')
})

it('keeps arrow keys on the list when focus is on the sort button, closing its dropdown', async () => {
  storageModel.set('recentCommands', ['newThought', 'settings'])
  await act(async () => {
    store.dispatch(toggleCommandUniverse({ value: true }))
    await vi.runAllTimersAsync()
  })
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  await user.click(screen.getByRole('button', { name: 'Group commands' }))
  expect(screen.getByRole('radio', { name: 'Recently used' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Group commands' })).toHaveFocus()
  await user.keyboard('{ArrowDown}')
  await act(vi.runAllTimersAsync)
  expect(screen.getByRole('option', { selected: true })).toHaveAccessibleName('Settings')
  expect(screen.getByRole('textbox', { name: 'Search for a command' })).toHaveFocus()
  expect(screen.queryByRole('radio', { name: 'Recently used' })).not.toBeInTheDocument()
})

it('finds commands without keyboard shortcuts by name and in recently used commands', async () => {
  storageModel.set('recentCommands', ['defineTerm'])
  await act(async () => {
    store.dispatch(toggleCommandUniverse({ value: true }))
    await vi.runAllTimersAsync()
  })
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const search = screen.getByRole('textbox', { name: 'Search for a command' })

  await user.paste('define term')
  expect(screen.queryByRole('option', { name: 'Define Term' })).toBeInTheDocument()

  await user.clear(search)
  expect(screen.queryByRole('option', { name: 'Define Term' })).toBeInTheDocument()
  expect(screen.queryByRole('option', { name: 'Open Command Center' })).not.toBeInTheDocument()
})

it.each(['Type', 'Alphabetical'])('finds commands without keyboard shortcuts when sorting by %s', async sort => {
  await act(async () => {
    store.dispatch(toggleCommandUniverse({ value: true }))
    await vi.runAllTimersAsync()
  })
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })

  await user.click(screen.getByRole('button', { name: 'Group commands' }))
  await user.click(screen.getByRole('radio', { name: sort }))
  await act(vi.runAllTimersAsync)
  expect(screen.queryByRole('option', { name: 'Define Term' })).toBeInTheDocument()
  expect(screen.queryByRole('option', { name: 'Open Command Center' })).not.toBeInTheDocument()
})

it.each([
  { label: 'Text Color', pickerLabel: 'text color swatches' },
  { label: 'Letter Case', pickerLabel: 'letter case swatches' },
])('keeps the $label picker under the toolbar and out of the Command Universe list', async ({ label, pickerLabel }) => {
  await dispatch([importText({ text: '- a' }), setCursor(['a'])])
  await click(`[data-testid="toolbar-icon"][aria-label="${label}"]`)
  expect(within(screen.getByTestId('toolbar')).getByLabelText(pickerLabel)).toBeInTheDocument()

  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  await act(async () => {
    fireEvent.keyDown(window, { key: 'p', [isMac ? 'metaKey' : 'ctrlKey']: true })
    await vi.runAllTimersAsync()
  })
  const search = screen.getByRole('textbox', { name: 'Search for a command' })
  await user.type(search, label)

  const row = screen.getByRole('option', { name: label })
  expect(within(row).queryByLabelText(pickerLabel)).not.toBeInTheDocument()
  expect(screen.getAllByLabelText(pickerLabel)).toHaveLength(1)
  expect(within(screen.getByTestId('toolbar')).getByLabelText(pickerLabel)).toBeInTheDocument()
})
