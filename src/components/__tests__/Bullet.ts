import { screen } from '@testing-library/dom'
import { fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { act } from 'react'
import { importTextActionCreator as importText } from '../../actions/importText'
import { newThoughtActionCreator as newThought } from '../../actions/newThought'
import { redoActionCreator as redo } from '../../actions/redo'
import { toggleContextViewActionCreator as toggleContextView } from '../../actions/toggleContextView'
import { toggleHiddenThoughtsActionCreator as toggleHiddenThoughts } from '../../actions/toggleHiddenThoughts'
import { undoActionCreator as undo } from '../../actions/undo'
import { isMac } from '../../browser'
import { HOME_TOKEN, TIMEOUT_LONG_PRESS_THOUGHT } from '../../constants'
import contextToPath from '../../selectors/contextToPath'
import { exportContext } from '../../selectors/exportContext'
import store from '../../stores/app'
import { addMulticursorAtFirstMatchActionCreator as addMulticursor } from '../../test-helpers/addMulticursorAtFirstMatch'
import createTestApp, { cleanupTestApp } from '../../test-helpers/createTestApp'
import dispatch from '../../test-helpers/dispatch'
import findCursor from '../../test-helpers/queries/findCursor'
import findThoughtByText from '../../test-helpers/queries/findThoughtByText'
import getBulletByContext from '../../test-helpers/queries/getBulletByContext'
import queryThoughtByText from '../../test-helpers/queries/queryThoughtByText'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import hashPath from '../../util/hashPath'

beforeEach(createTestApp)
afterEach(cleanupTestApp)

describe('render', () => {
  it('render a bullet next to each thought', async () => {
    await dispatch([
      importText({
        text: `
        - a
          - b
            - c
      `,
      }),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    const bullets = document.querySelectorAll('[aria-label="bullet"]')
    expect(bullets.length).toBe(3)
  })

  it('do not render a bullet with =bullet/None', async () => {
    await dispatch([
      importText({
        text: `
        - a
          - =bullet
            - None
      `,
      }),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    // =bullet is hidden so only a is shown
    // a should not have a bullet
    const bullets = document.querySelectorAll('[aria-label="bullet"]')
    expect(bullets.length).toBe(0)
  })

  it('do not render a bullet on a thought with value "..."', async () => {
    await dispatch([
      importText({
        text: `
        - ...
      `,
      }),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    const bullets = document.querySelectorAll('[aria-label="bullet"]')
    expect(bullets.length).toBe(0)
  })

  it('do not render a bullet on a thought with UTF-8 ellipsis character "…"', async () => {
    await dispatch([
      importText({
        text: `
        - …
      `,
      }),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    const bullets = document.querySelectorAll('[aria-label="bullet"]')
    expect(bullets.length).toBe(0)
  })

  it('do not render a bullet on a formatted thought with value "..."', async () => {
    await dispatch([
      importText({
        text: `
        - **...**
      `,
      }),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    const bullets = document.querySelectorAll('[aria-label="bullet"]')
    expect(bullets.length).toBe(0)
  })

  it('render a bullet on an ellipsis thought with =bullet', async () => {
    await dispatch([
      importText({
        text: `
        - ...
          - =bullet
      `,
      }),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    const bullets = document.querySelectorAll('[aria-label="bullet"]')
    expect(bullets.length).toBe(1)
  })

  it('do not render bullets on a child of a thought with =children/=bullet/None', async () => {
    await dispatch([
      importText({
        text: `
        - a
          - =children
            - =bullet
              - None
          - b
          - c
      `,
      }),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    // =bullet is hidden so only a, b, c are shown
    // only a should have a bullet
    const bullets = document.querySelectorAll('[aria-label="bullet"]')
    expect(bullets.length).toBe(1)
  })

  // this is in contrast to how =children/=style works
  // it seems visually disruptive to have inconsistent bullets within a context
  it('do not render bullet of =children itself since it is one of the children', async () => {
    await dispatch([
      importText({
        text: `
        - a
          - =children
            - =bullet
              - None
      `,
      }),
      toggleHiddenThoughts(),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    // =children should not have a bullet since =bullet/None is applied
    const bullets = document.querySelectorAll('[aria-label="bullet"]')
    expect(bullets.length).toBe(3)
  })

  it('do not render bullets on a grandchild of a thought with =grandchildren/=bullet/None', async () => {
    await dispatch([
      importText({
        text: `
        - a
          - =grandchildren
            - =bullet
              - None
          - b
            - c
            - d
            - e
            - f
      `,
      }),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    // only a and b should have bullets
    const bullets = document.querySelectorAll('[aria-label="bullet"]')
    expect(bullets.length).toBe(2)
  })

  // in contrast to =children/=bullet, =grandchildren/=bullet does not naturally apply to =grandchildren, so we need to prevent the normal behavior of =bullet being applied to its parent
  it('render bullet of =grandchildren itself', async () => {
    await dispatch([
      importText({
        text: `
        - a
          - =grandchildren
            - =bullet
              - None
      `,
      }),
      toggleHiddenThoughts(),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    const bullets = document.querySelectorAll('[aria-label="bullet"]')
    expect(bullets.length).toBe(4)
  })

  it('renders a parent bullet on the parent of a visible meta attribute', async () => {
    await dispatch([
      importText({
        text: `
        - A
          - =test
      `,
      }),
      toggleHiddenThoughts(),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    const bullets = document.querySelectorAll('[data-bullet="parent"]')
    expect(bullets.length).toBe(1)
  })

  it('render bullets in context view entries even when parent has =view/Table', async () => {
    await dispatch([
      importText({
        text: `
        - a
          - a1
            - m
              - x
        - b
          - =view
            - Table
          - b1
            - m
              - y
      `,
      }),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    // Set cursor to a/a1/m
    await dispatch([setCursor(['a', 'a1', 'm'])])

    // Activate context view
    await dispatch([toggleContextView()])

    await act(vi.runOnlyPendingTimersAsync)
    const path = hashPath(contextToPath(store.getState(), ['a', 'a1', 'm', 'b1']))
    const bullet = document.querySelector(`[data-testid="bullet-${path}"]`)
    expect(bullet).toBeInTheDocument()
  })

  // https://github.com/cybersemics/em/issues/3062
  it('render an ordered number instead of a bullet for =children/=bullet/Ordered', async () => {
    await dispatch([
      importText({
        text: `
        - x
          - =children
            - =bullet
              - Ordered
          - a
          - =custom
          - b
          - c
      `,
      }),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    // a, b, c should render numbered glyphs 1, 2, 3 instead of leaf bullets
    const ordered = document.querySelectorAll('[data-bullet="ordered"]')
    expect(Array.from(ordered).map(el => el.textContent)).toEqual(['1.', '2.', '3.'])

    // the ordered children should not render a leaf bullet glyph
    const leaves = document.querySelectorAll('[data-bullet="leaf"]')
    expect(leaves.length).toBe(0)

    await dispatch(toggleHiddenThoughts())
    await act(vi.runOnlyPendingTimersAsync)

    // Visible attributes before and between ordinary siblings must not consume an ordinal.
    expect(await findThoughtByText('=custom')).toBeInTheDocument()
    const orderedWithAttributes = document.querySelectorAll('[data-bullet="ordered"]')
    expect(Array.from(orderedWithAttributes).map(el => el.textContent)).toEqual(['1.', '2.', '3.'])
  })

  it('render a lettered glyph instead of a bullet for =children/=bullet/Alpha', async () => {
    await dispatch([
      importText({
        text: `
        - x
          - =children
            - =bullet
              - Alpha
          - a
          - b
          - c
      `,
      }),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    // a, b, c should render lettered glyphs a, b, c instead of leaf bullets
    const lettered = document.querySelectorAll('[data-bullet="alpha"]')
    expect(Array.from(lettered).map(el => el.textContent)).toEqual(['a.', 'b.', 'c.'])

    // the lettered children should not render a leaf bullet glyph
    const leaves = document.querySelectorAll('[data-bullet="leaf"]')
    expect(leaves.length).toBe(0)
  })

  // https://github.com/cybersemics/em/issues/4956
  it('do not apply =children/=bullet to context view entries', async () => {
    await dispatch([
      importText({
        text: `
        - a
          - m
            - x
        - b
          - =children
            - =bullet
              - Ordered
          - c
            - m
              - y
      `,
      }),
      setCursor(['a', 'm']),
      toggleContextView(),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    // c is a context of m, so b's =children/=bullet/Ordered should not number it
    const ordered = document.querySelectorAll('[data-bullet="ordered"]')
    expect(ordered.length).toBe(0)
  })

  // https://github.com/cybersemics/em/issues/4956
  it('do not apply =children/=bullet/None to context view entries', async () => {
    await dispatch([
      importText({
        text: `
        - a
          - m
            - x
        - b
          - =children
            - =bullet
              - None
          - c
            - m
              - y
      `,
      }),
      setCursor(['a', 'm']),
      toggleContextView(),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    // c is a context of m, so b's =children/=bullet/None should not hide its bullet
    const path = hashPath(contextToPath(store.getState(), ['a', 'm', 'c']))
    expect(document.querySelector(`[data-testid="bullet-${path}"]`)).toBeInTheDocument()
  })
})

describe('expansion', () => {
  it('tapping an expanded cursor bullet should collapse the thought by moving the cursor up', async () => {
    await dispatch([
      importText({
        text: `
        - a
          - b
            - c
          - d
      `,
      }),
      setCursor(['a', 'b']),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    const bulletOfThoughtB = getBulletByContext(['a', 'b'])

    const user = userEvent.setup({ delay: null })
    await user.click(bulletOfThoughtB)

    await act(vi.runOnlyPendingTimersAsync)

    const thoughtCursor = await findCursor()
    expect(thoughtCursor).toHaveTextContent('a')
  })

  it('tapping the cursor bullet on an ancestor should collapse all descendants', async () => {
    await dispatch([
      importText({
        text: `
        - x
          - a
            - b
              - c
          - d
      `,
      }),
      setCursor(['x', 'a', 'b', 'c']),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    const bulletOfThoughtA = getBulletByContext(['x', 'a'])

    const user = userEvent.setup({ delay: null })
    await user.click(bulletOfThoughtA)

    await act(vi.runOnlyPendingTimersAsync)

    const thoughtCursor = await findCursor()
    expect(thoughtCursor).toHaveTextContent('x')
  })

  it('tapping an expanded root thought bullet should set the cursor to null', async () => {
    await dispatch([
      importText({
        text: `
        - a
          - b
            - c
          - d
      `,
      }),
      setCursor(['a', 'b', 'c']),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    const bulletOfThoughtA = getBulletByContext(['a'])

    const user = userEvent.setup({ delay: null })
    await user.click(bulletOfThoughtA)

    await act(vi.runOnlyPendingTimersAsync)

    const thoughtCursor = await findCursor()
    expect(thoughtCursor).toBeNull()
  })

  it('tapping on a collapsed non-cursor bullet should move the cursor to that thought', async () => {
    await dispatch([
      importText({
        text: `
        - a
          - b
            - c
          - d
      `,
      }),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    const bulletOfThoughtB = getBulletByContext(['a', 'b'])

    const user = userEvent.setup({ delay: null })
    await user.click(bulletOfThoughtB)

    await act(vi.runOnlyPendingTimersAsync)

    const thoughtCursor = await findCursor()
    expect(thoughtCursor).toHaveTextContent('b')
  })

  it('tapping on the bullet of a pinned thought should unpin it', async () => {
    await dispatch([
      importText({
        text: `
        - a
          - b
            - =pin
              - true
            - c
          - d
            - e
      `,
      }),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    const bulletOfThoughtB = getBulletByContext(['a', 'b'])

    const user = userEvent.setup({ delay: null })
    await user.click(bulletOfThoughtB)

    await act(vi.runOnlyPendingTimersAsync)

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toEqual(`- ${HOME_TOKEN}
  - a
    - b
      - c
    - d
      - e`)
  })

  it('tapping on the bullet of an expanded only child should unpin it', async () => {
    await dispatch([
      importText({
        text: `
        - a
          - b
            - c
      `,
      }),
    ])

    const bulletOfThoughtB = getBulletByContext(['a', 'b'])

    const user = userEvent.setup({ delay: null })
    await user.click(bulletOfThoughtB)

    await act(() => vi.runAllTimersAsync())

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toEqual(`- ${HOME_TOKEN}
  - a
    - b
      - =pin
        - false
      - c`)
  })

  it('tapping on the bullet of a thought expanded by =children should unpin it', async () => {
    await dispatch([
      importText({
        text: `
        - a
          - =children
            - =pin
              - true
          - b
            - c
          - d
            - e
      `,
      }),
    ])

    const bulletOfThoughtB = getBulletByContext(['a', 'b'])

    const user = userEvent.setup({ delay: null })
    await user.click(bulletOfThoughtB)

    await act(() => vi.runAllTimersAsync())

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toEqual(`- ${HOME_TOKEN}
  - a
    - =children
      - =pin
        - true
    - b
      - =pin
        - false
      - c
    - d
      - e`)
  })

  it('tapping on the bullet of a thought expanded by =descendants on an ancestor should unpin it', async () => {
    await dispatch([
      importText({
        text: `
        - a
          - =descendants
            - =pin
              - true
          - b
            - c
              - d
      `,
      }),
    ])

    const bulletOfThoughtC = getBulletByContext(['a', 'b', 'c'])

    const user = userEvent.setup({ delay: null })
    await user.click(bulletOfThoughtC)

    await act(() => vi.runAllTimersAsync())

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toEqual(`- ${HOME_TOKEN}
  - a
    - =descendants
      - =pin
        - true
    - b
      - c
        - =pin
          - false
        - d`)
  })
})

describe('multiselect', () => {
  /** Clicks an element with modifier keys held down, optionally holding the mouse down long enough to activate a long press first. */
  const clickWithModifiers = async (
    el: HTMLElement,
    { hold, ...modifiers }: { hold?: boolean; shiftKey?: boolean; metaKey?: boolean; ctrlKey?: boolean } = {},
  ) => {
    await act(async () => {
      fireEvent.mouseDown(el)
    })

    if (hold) {
      await act(() => vi.advanceTimersByTimeAsync(TIMEOUT_LONG_PRESS_THOUGHT))
    }

    await act(async () => {
      fireEvent.mouseUp(el, modifiers)
      fireEvent.click(el, modifiers)
    })

    await act(vi.runAllTimersAsync)
  }

  it('shift + click selects the thoughts between the clicked thought and the previously selected thought', async () => {
    await dispatch([
      importText({
        text: `
        - a
        - b
        - c
        - d
        - e
      `,
      }),
      addMulticursor(['b']),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    await clickWithModifiers(getBulletByContext(['d']), { shiftKey: true })

    expect(getBulletByContext(['a'])).toHaveAttribute('data-highlighted', 'false')
    expect(getBulletByContext(['b'])).toHaveAttribute('data-highlighted', 'true')
    expect(getBulletByContext(['c'])).toHaveAttribute('data-highlighted', 'true')
    expect(getBulletByContext(['d'])).toHaveAttribute('data-highlighted', 'true')
    expect(getBulletByContext(['e'])).toHaveAttribute('data-highlighted', 'false')
  })

  it('shift + long press selects between the thoughts without deselecting the pressed thought', async () => {
    await dispatch([
      importText({
        text: `
        - a
        - b
        - c
        - d
        - e
        - f
      `,
      }),
      addMulticursor(['b']),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    await clickWithModifiers(getBulletByContext(['e']), { shiftKey: true, hold: true })

    expect(getBulletByContext(['a'])).toHaveAttribute('data-highlighted', 'false')
    expect(getBulletByContext(['b'])).toHaveAttribute('data-highlighted', 'true')
    expect(getBulletByContext(['c'])).toHaveAttribute('data-highlighted', 'true')
    expect(getBulletByContext(['d'])).toHaveAttribute('data-highlighted', 'true')
    expect(getBulletByContext(['e'])).toHaveAttribute('data-highlighted', 'true')
    expect(getBulletByContext(['f'])).toHaveAttribute('data-highlighted', 'false')
  })

  it('cmd + long press toggles the pressed thought without deselecting it', async () => {
    await dispatch([
      importText({
        text: `
        - a
        - b
        - c
      `,
      }),
      addMulticursor(['a']),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    await clickWithModifiers(getBulletByContext(['c']), {
      ...(isMac ? { metaKey: true } : { ctrlKey: true }),
      hold: true,
    })

    expect(getBulletByContext(['a'])).toHaveAttribute('data-highlighted', 'true')
    expect(getBulletByContext(['b'])).toHaveAttribute('data-highlighted', 'false')
    expect(getBulletByContext(['c'])).toHaveAttribute('data-highlighted', 'true')
  })

  it('shift + click on an expanded thought selects it without collapsing it', async () => {
    await dispatch([
      importText({
        text: `
        - a
        - b
          - c
      `,
      }),
      setCursor(['b']),
      addMulticursor(['a']),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    await clickWithModifiers(getBulletByContext(['b']), { shiftKey: true })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toEqual(`- ${HOME_TOKEN}
  - a
  - b
    - c`)
  })

  // https://github.com/cybersemics/em/issues/3528
  it('click on a bullet toggles the clicked thought while a multiselect is active, without expanding or collapsing it', async () => {
    await dispatch([
      importText({
        text: `
        - a
        - b
          - c
      `,
      }),
      setCursor(['b']),
      addMulticursor(['a']),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    const user = userEvent.setup({ delay: null })
    await user.click(getBulletByContext(['b']))
    await act(() => vi.runAllTimersAsync())

    expect(getBulletByContext(['a'])).toHaveAttribute('data-highlighted', 'true')
    expect(getBulletByContext(['b'])).toHaveAttribute('data-highlighted', 'true')

    // expansion is determined by the selected thoughts during a multiselect, so =pin is not set
    const exportedAfterSelect = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exportedAfterSelect).toEqual(`- ${HOME_TOKEN}
  - a
  - b
    - c`)

    await user.click(getBulletByContext(['b']))
    await act(() => vi.runAllTimersAsync())

    expect(getBulletByContext(['a'])).toHaveAttribute('data-highlighted', 'true')
    expect(getBulletByContext(['b'])).toHaveAttribute('data-highlighted', 'false')
  })

  // https://github.com/cybersemics/em/issues/3528
  it('click on a thought toggles the clicked thought while a multiselect is active', async () => {
    await dispatch([
      importText({
        text: `
        - a
        - b
      `,
      }),
      addMulticursor(['a']),
    ])

    await act(vi.runOnlyPendingTimersAsync)

    const user = userEvent.setup({ delay: null })
    await user.click((await findThoughtByText('b'))!)
    await act(() => vi.runAllTimersAsync())

    expect(getBulletByContext(['a'])).toHaveAttribute('data-highlighted', 'true')
    expect(getBulletByContext(['b'])).toHaveAttribute('data-highlighted', 'true')

    await user.click((await findThoughtByText('b'))!)
    await act(() => vi.runAllTimersAsync())

    expect(getBulletByContext(['a'])).toHaveAttribute('data-highlighted', 'true')
    expect(getBulletByContext(['b'])).toHaveAttribute('data-highlighted', 'false')
  })
})

// https://github.com/cybersemics/em/issues/4609
describe('undo and redo alerts', () => {
  it('names pinning an expanded thought closed', async () => {
    await dispatch([
      importText({
        text: `
          - a
            - b
              - c
        `,
      }),
      setCursor(null),
    ])
    await act(vi.runOnlyPendingTimersAsync)

    await userEvent.setup({ delay: null }).click(getBulletByContext(['a', 'b']))
    await act(vi.runOnlyPendingTimersAsync)
    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toContain('=pin')

    await dispatch(undo())
    expect(screen.getByTestId('alert-content').textContent).toBe('Undo: Pin Closed')

    await dispatch(redo())
    expect(screen.getByTestId('alert-content').textContent).toBe('Redo: Pin Closed')
  })

  it.each(['true', 'false'])('names removing =pin/%s', async value => {
    await dispatch([
      importText({
        text: `
          - x
            - a
              - =pin
                - ${value}
              - b
            - c
        `,
      }),
      setCursor(['x']),
    ])
    await act(vi.runOnlyPendingTimersAsync)

    await userEvent.setup({ delay: null }).click(getBulletByContext(['x', 'a']))
    await act(vi.runOnlyPendingTimersAsync)
    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).not.toContain('=pin')

    await dispatch(undo())
    expect(screen.getByTestId('alert-content').textContent).toBe('Undo: Unpin')

    await dispatch(redo())
    expect(screen.getByTestId('alert-content').textContent).toBe('Redo: Unpin')
  })

  it.each([[['a', 'b']], [['a', 'b', 'c']]])(
    'redo collapses a thought pinned closed while the cursor is on %s',
    async cursor => {
      await dispatch([
        importText({
          text: `
          - a
            - b
              - c
        `,
        }),
        setCursor(cursor),
      ])
      await act(vi.runAllTimersAsync)

      await userEvent.setup({ delay: null }).click(getBulletByContext(['a', 'b']))
      await act(vi.runAllTimersAsync)
      expect(await queryThoughtByText('c')).toBeNull()

      await dispatch(undo())
      await act(vi.runAllTimersAsync)
      expect(await queryThoughtByText('c')).not.toBeNull()
      expect(await findCursor()).toHaveTextContent(cursor[cursor.length - 1])

      await dispatch(redo())
      await act(vi.runAllTimersAsync)
      expect(await queryThoughtByText('c')).toBeNull()
      expect(await findCursor()).toHaveTextContent('a')

      // the thought is collapsed, so the next tap opens it
      await userEvent.setup({ delay: null }).click(getBulletByContext(['a', 'b']))
      await act(vi.runAllTimersAsync)
      expect(await queryThoughtByText('c')).not.toBeNull()

      await dispatch(undo())
      expect(screen.getByTestId('alert-content').textContent).toBe('Undo: Unpin')
      await act(vi.runAllTimersAsync)
      expect(await queryThoughtByText('c')).toBeNull()
    },
  )

  it('undoes a change made after tapping a bullet on its own', async () => {
    await dispatch([
      importText({
        text: `
          - a
            - b
              - c
        `,
      }),
      setCursor(['a']),
    ])
    await act(vi.runAllTimersAsync)

    // the cursor is already where the tap moves it
    await userEvent.setup({ delay: null }).click(getBulletByContext(['a', 'b']))
    await act(vi.runAllTimersAsync)

    await dispatch(newThought({ value: 'd' }))
    await dispatch(undo())

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a
    - b
      - =pin
        - false
      - c`)
  })

  it('undoes a tap without the thought that was created before it, e.g. by pasting', async () => {
    await dispatch([
      importText({ text: '- a\n  - b' }),
      setCursor(['a', 'b']),
      newThought({ value: 'c', insertNewSubthought: true, preventSetCursor: true }),
    ])
    await act(vi.runAllTimersAsync)

    await userEvent.setup({ delay: null }).click(getBulletByContext(['a', 'b']))
    await act(vi.runAllTimersAsync)

    await dispatch(undo())
    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a
    - b
      - c`)

    // redoing the creation of the thought does not redo the tap
    await dispatch([undo(), redo()])
    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a
    - b
      - c`)

    await dispatch(redo())
    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a
    - b
      - =pin
        - false
      - c`)
  })
})
