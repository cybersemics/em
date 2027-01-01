import { cleanup, fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { act } from 'react'
import { toggleCommandUniverseActionCreator as toggleCommandUniverse } from '../../actions/toggleCommandUniverse'
import { isMac } from '../../browser'
import store from '../../stores/app'
import commandUniverseSearchSortStore from '../../stores/commandUniverseSearchSortStore'
import storageModel from '../../stores/storageModel'
import { addMulticursorAtFirstMatchActionCreator as addMulticursor } from '../../test-helpers/addMulticursorAtFirstMatch'
import createTestApp, { cleanupTestApp } from '../../test-helpers/createTestApp'
import importToContext from '../../test-helpers/importToContext'
import getBulletByContext from '../../test-helpers/queries/getBulletByContext'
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

it('retains search and command selection for both unavailable Redo and thought-blocked Indent', async () => {
  await act(async () => {
    store.dispatch(importToContext('- a'))
    store.dispatch(setCursor(['a']))
    store.dispatch(toggleCommandUniverse({ value: true }))
    await vi.runAllTimersAsync()
  })
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  const search = screen.getByRole('textbox', { name: 'Search for a command' })
  await user.type(search, 'redo')
  await user.keyboard('{Enter}')
  await act(() => vi.advanceTimersByTimeAsync(durations.get('medium')))
  expect(screen.getByText("Redo isn't available right now")).toBeVisible()
  expect(search).toHaveValue('redo')
  expect(screen.getByRole('option', { selected: true })).toHaveAccessibleName('Redo')

  await user.clear(search)
  await user.type(search, 'indent')
  expect(screen.getByRole('option', { selected: true })).toHaveAccessibleName('Indent')

  await user.keyboard('{Enter}')
  await act(() => vi.advanceTimersByTimeAsync(durations.get('medium')))

  expect(screen.queryByRole('textbox', { name: 'Search for a command' })).toBeInTheDocument()
  expect(search).toHaveValue('indent')
  expect(search).toHaveFocus()
  expect(screen.getByRole('option', { selected: true })).toHaveAccessibleName('Indent')
  expect(screen.getByText('Indent cannot be executed on "a"')).toBeVisible()
})

it('retains selected thoughts and the command after a blocked row click', async () => {
  await act(async () => {
    store.dispatch(importToContext('- a\n- b'))
    store.dispatch(setCursor(['a']))
    store.dispatch(addMulticursor(['a']))
    store.dispatch(addMulticursor(['b']))
    store.dispatch(toggleCommandUniverse({ value: true }))
    await vi.runAllTimersAsync()
  })
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  await user.type(screen.getByRole('textbox', { name: 'Search for a command' }), 'new grandchild')
  expect(screen.getByRole('option', { selected: true })).toHaveAccessibleName('New Grandchild')

  await user.click(screen.getByRole('option', { name: 'New Grandchild' }))
  await act(() => vi.advanceTimersByTimeAsync(durations.get('medium')))

  expect(screen.queryByRole('textbox', { name: 'Search for a command' })).toBeInTheDocument()
  expect(screen.getByRole('textbox', { name: 'Search for a command' })).toHaveValue('new grandchild')
  expect(screen.getByText('New Grandchild cannot be executed on 2 of the selected thoughts: "a", "b"')).toBeVisible()
  expect(screen.getByRole('option', { selected: true })).toHaveAccessibleName('New Grandchild')
  expect(getBulletByContext(['a'])).toHaveAttribute('data-highlighted', 'true')
  expect(getBulletByContext(['b'])).toHaveAttribute('data-highlighted', 'true')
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
