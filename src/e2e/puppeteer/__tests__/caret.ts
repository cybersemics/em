import { KnownDevices } from 'puppeteer'
import categorizeCommand from '../../../commands/categorize'
import newThoughtCommand from '../../../commands/newThought'
import openCommandCenterCommand from '../../../commands/openCommandCenter'
import click from '../helpers/click'
import clickBullet from '../helpers/clickBullet'
import clickNote from '../helpers/clickNote'
import clickThought from '../helpers/clickThought'
import clickToolbar from '../helpers/clickToolbar'
import closeKeyboard from '../helpers/closeKeyboard'
import deviceEmulation from '../helpers/deviceEmulation'
import dismissAlert from '../helpers/dismissAlert'
import doubleTapWord from '../helpers/doubleTapWord'
import exportThoughts from '../helpers/exportThoughts'
import gesture from '../helpers/gesture'
import getCaretOffset from '../helpers/getCaretOffset'
import getEditingText from '../helpers/getEditingText'
import getSelection from '../helpers/getSelection'
import keyboard from '../helpers/keyboard'
import paste from '../helpers/paste'
import press from '../helpers/press'
import refresh from '../helpers/refresh'
import waitForAlert from '../helpers/waitForAlert'
import waitForEditable from '../helpers/waitForEditable'
import waitForHiddenEditable from '../helpers/waitForHiddenEditable'
import waitForSelector from '../helpers/waitForSelector'
import waitUntil from '../helpers/waitUntil'
import { page } from '../session'
import { usePersistentTreecrdtStorage } from '../setup'

vi.setConfig({ testTimeout: 20000, hookTimeout: 20000 })

describe('all platforms', () => {
  // TODO: Why is this failing?
  it.skip('caret should be at the beginning of thought after split on enter', async () => {
    const importText = `
    - puppeteer
      - web scraping
    - insomnia
      - rest api`
    await paste(importText)
    await clickThought('puppeteer')
    await clickThought('web scraping')

    const editableNodeHandle = await waitForEditable('web scraping')
    await click(editableNodeHandle, { offset: 3 })

    await press('Enter')

    const offset = await getSelection().focusOffset
    expect(offset).toBe(0)
  })

  it('clicking a bullet, the caret should move to the beginning of the parent thought', async () => {
    const importText = `
    - a
      - b
        - c`

    await paste(importText)

    const editableNodeHandle = await waitForEditable('b')
    await click(editableNodeHandle, { offset: 1 })

    await clickBullet('b')
    const offset = await getSelection().focusOffset
    expect(offset).toBe(0)
  })

  it('clicking on the left edge of a thought, the caret should move to the beginning of the thought.', async () => {
    const importText = `
    - Purple Rain`

    await paste(importText)

    const editableNodeHandle = await waitForEditable('Purple Rain')

    await click(editableNodeHandle, { offset: 5 })
    await waitUntil(() => window.getSelection()?.focusOffset === 5)
    await click(editableNodeHandle, { edge: 'left' })

    const offset = await getSelection().focusOffset
    expect(offset).toBe(0)
  })

  it('clicking on the right edge of a thought, the caret should move to the end of the thought.', async () => {
    const importText = `
    - Richard Feynman`

    await paste(importText)

    const editableNodeHandle = await waitForEditable('Richard Feynman')

    await click(editableNodeHandle, { edge: 'left' })
    await waitUntil(() => window.getSelection()?.focusOffset === 0)
    await click(editableNodeHandle, { edge: 'right' })

    // Manual caret placement may put the selection on the element (offset 1) or the text node (offset length)
    const nodeType = await getSelection().focusNode?.nodeType
    const offset = await getSelection().focusOffset
    expect(offset).toBe(nodeType === Node.TEXT_NODE ? 'Richard Feynman'.length : 1)
  })

  it('clicking in the middle of a thought, the caret should be set to the point that is clicked.', async () => {
    const importText = `
    - Freddie Mercury`

    await paste(importText)

    const editableNodeHandle = await waitForEditable('Freddie Mercury')

    // click on the given offset node of the editable using mouse click
    await click(editableNodeHandle, { offset: 7 })

    const offset = await getSelection().focusOffset
    expect(offset).toBe(7)
  })

  it('on cursorDown, the caret should move to the beginning of the new cursor.', async () => {
    const importText = `
    - Dogs
      - Husky
      - Labrador
      - Golden Retriever`

    await paste(importText)

    const editableNodeHandle = await waitForEditable('Husky')
    await click(editableNodeHandle, { edge: 'left' })

    await press('ArrowDown')

    // the focus must be in Dogs/Labrador after cursor down
    const textContext = await getSelection().focusNode?.textContent
    expect(textContext).toBe('Labrador')

    const offset = await getSelection().focusOffset
    expect(offset).toBe(0)
  })

  // https://github.com/cybersemics/em/issues/1568
  it('caret at the end of a thought should be preserved on indent and outdent', async () => {
    const importText = `
    - a
    - chicago`
    await paste(importText)
    await clickThought('chicago')

    await press('End')
    await press('Tab')
    await press('Tab', { shift: true })

    // offset at the end of the thought is value.length for TEXT_NODE and 1 for ELEMENT_NODE
    const nodeType = await getSelection().focusNode?.nodeType
    const offset = await getSelection().focusOffset
    expect(offset).toBe(nodeType === Node.TEXT_NODE ? 'chicago'.length : 1)
  })

  it('clicking backspace when the caret is at the beginning of a thought should merge it with the previous thought.', async () => {
    const importText = `
    - first
    - last`

    await paste(importText)

    const editableNodeHandle = await waitForEditable('last')

    await click(editableNodeHandle, { edge: 'left' })
    await press('Backspace')

    const textContext = await getSelection().focusNode?.textContent
    expect(textContext).toBe('firstlast')
  })

  it('backspace on empty thought should move caret to the end of the previous thought', async () => {
    const importText = `
    - first
    - last`

    await paste(importText)

    const editableNodeHandle = await waitForEditable('first')
    // click on the editable at the end of the thought
    await click(editableNodeHandle, { offset: 5 })

    // press enter to create a new empty thought
    await press('Enter')

    // verify that the new thought is empty
    expect(await getEditingText()).toBe('')

    // press backspace to delete the empty thought
    await press('Backspace')

    // The wait is the assertion. It times out well inside the 20s test timeout and reports what was rendered, so that
    // the intermittent CI failure (#6258) shows whether Backspace left the empty thought in place or deleted it without
    // placing the caret back in `first`.
    try {
      await waitUntil(
        () => {
          const selection = window.getSelection()
          // offset at the end of the thought is value.length for TEXT_NODE and 1 for ELEMENT_NODE
          const focusNodeType = selection?.focusNode?.nodeType
          return (
            selection &&
            selection.focusNode?.textContent === 'first' &&
            (Node.TEXT_NODE === focusNodeType ? selection.focusOffset === 'first'.length : selection.focusOffset === 1)
          )
        },
        { timeout: 10000 },
      )
    } catch {
      const rendered = await page.evaluate(() => {
        const selection = window.getSelection()
        const active = document.activeElement
        return {
          thoughts: Array.from(document.querySelectorAll('[data-editable]')).map(editable => ({
            value: editable.textContent,
            editing: !!editable.closest('[data-editing=true]'),
          })),
          selection: {
            focusNodeType: selection?.focusNode?.nodeType ?? null,
            focusNodeText: selection?.focusNode?.textContent ?? null,
            focusOffset: selection?.focusOffset ?? null,
            rangeCount: selection?.rangeCount ?? null,
          },
          activeElement: active
            ? { tagName: active.tagName, editable: active.hasAttribute('data-editable'), text: active.textContent }
            : null,
        }
      })
      throw new Error(
        `Expected the caret at the end of "first" after Backspace, but rendered ${JSON.stringify(rendered, null, 2)}`,
      )
    }
  })

  it('caret should move to editable after closing the desktop command universe, then executing a cursor down command', async () => {
    const importText = `
      - a`

    await paste(importText)

    await press('p', { meta: true })
    await press('Escape')
    await press('ArrowDown')

    // Wait for the caret to move to the editable
    // because the closing of desktop command universe is asynchronous and the caret may not be in the editable yet
    // otherwise the test intermittently fails in CI.
    await waitUntil(() => window.getSelection()?.focusNode?.textContent === 'a')

    // no assertions needed, the test will fail if the caret is not in the editable
    // If the waitUntil succeeds, the expect will always pass since we just confirmed that exact condition. If waitUntil times out, we never reach the expect anyway.
  })

  // https://github.com/cybersemics/em/issues/3956
  it('clicking a thought after editing a note should move the caret to the clicked thought', async () => {
    const importText = `
    - One
    - Two
      - =note
        - Note`

    await paste(importText)

    // click Two first so its note becomes active/enabled
    await clickThought('Two')

    // click the note to set the caret there
    await clickNote('Note')

    // click thought "One"
    await clickThought('One')

    // caret should be on "One", not "Two"
    await waitUntil(() => window.getSelection()?.focusNode?.textContent === 'One')

    const textContent = await getSelection().focusNode?.textContent
    expect(textContent).toBe('One')
  })

  // https://github.com/cybersemics/em/issues/4426
  it('clicking the end of a wrapped line whose next line begins with formatted text keeps the caret on that line', async () => {
    // Inline formatting splits the editable into sibling text nodes. The unformatted prefix fills the line and
    // the long bold word does not fit in the remaining space, so the soft wrap falls exactly on the boundary
    // between the two text nodes.
    const prefix =
      'Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea '
    const value = `${prefix}<b>commodoconsequatduisauteiruredolorinrepre</b> henderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur.`

    await paste(value)

    const editableNodeHandle = await waitForEditable(value)
    // Click the thought to make it the cursor, which activates manual caret positioning on subsequent clicks.
    await click(editableNodeHandle, { offset: 1 })

    // Measure the layout: the vertical center of the visual line on which the unformatted prefix ends,
    // relative to the editable's center, which is what the click helper's y option is added to.
    const { boldWrapsToNewLine, wrapLineY } = await page.evaluate(() => {
      const editable = document.querySelector('[data-editing=true] [data-editable]') as HTMLElement
      const editableRect = editable.getBoundingClientRect()
      const plainNode = editable.firstChild as Text
      const boldNode = editable.querySelector('b')!.firstChild as Text

      const prefixEndRange = document.createRange()
      prefixEndRange.setStart(plainNode, plainNode.length - 1)
      prefixEndRange.setEnd(plainNode, plainNode.length)
      const prefixEndRect = prefixEndRange.getBoundingClientRect()

      const boldStartRange = document.createRange()
      boldStartRange.setStart(boldNode, 0)
      boldStartRange.setEnd(boldNode, 1)
      const boldStartRect = boldStartRange.getBoundingClientRect()

      return {
        boldWrapsToNewLine: boldStartRect.top > prefixEndRect.top + prefixEndRect.height / 2,
        wrapLineY: Math.round(
          prefixEndRect.top + prefixEndRect.height / 2 - (editableRect.y + editableRect.height / 2),
        ),
      }
    })

    // Precondition: the bold text must begin a new visual line for this bug to manifest.
    expect(boldWrapsToNewLine).toBe(true)

    // Click past the end of the wrapped line.
    await click(editableNodeHandle, { edge: 'right', y: wrapLineY })

    // The caret must stay at the end of the wrapped line, before the trailing wrap space, rather than jump to
    // the start of the bold text on the next line.
    const focusText = await getSelection().focusNode?.textContent
    expect(focusText).toBe(prefix)

    const offset = await getSelection().focusOffset
    expect(offset).toBe(prefix.trimEnd().length)
  })

  // https://github.com/cybersemics/em/pull/4539#issuecomment-5178048205
  it('pasting a duplicate thought should leave the caret at the end of the pasted thought', async () => {
    await paste(`
      - AAA
      - BBB
      - CCC
    `)

    await clickThought('AAA')
    await press('c', { ctrl: true })

    const editableNodeHandle = await waitForEditable('CCC')
    await click(editableNodeHandle, { edge: 'right' })
    await press('Enter')
    await waitForEditable('')

    await press('v', { ctrl: true })

    // the import is asynchronous; it is complete when the empty thought has been replaced by the pasted thought
    await waitUntil(() => !Array.from(document.querySelectorAll('[data-editable]')).some(el => el.innerHTML === ''))

    await keyboard.type('x')

    const exported = await exportThoughts()
    expect(exported).toBe(`
- AAA
- BBB
- CCC
- AAAx
`)
  })

  // https://github.com/cybersemics/em/issues/6625
  it('the caret should not move when an edit to a =readonly thought is rejected', async () => {
    await paste(`
      - hello
        - =readonly
    `)

    const editableNodeHandle = await waitForEditable('hello')
    await click(editableNodeHandle, { edge: 'right' })
    await press('ArrowLeft')
    await press('ArrowLeft')

    await keyboard.type('x')
    await waitForAlert('"hello" is read-only and cannot be edited.')
    expect(await getCaretOffset()).toBe(3)

    await press('Backspace')
    expect(await getCaretOffset()).toBe(3)

    await press('Delete')
    expect(await getCaretOffset()).toBe(3)

    expect(await getEditingText()).toBe('hello')
  })
})

describe('persistent storage', () => {
  usePersistentTreecrdtStorage()

  it('when cursor is null, clicking on a thought after refreshing page, caret should be set on first click', async () => {
    const importText = `
    - a
    - b`

    await paste(importText)
    await clickThought('a')

    // Set cursor to null
    await click('#content')

    await refresh()

    await waitForEditable('b')
    await clickThought('b')

    const textContext = await getSelection().focusNode?.textContent
    expect(textContext).toBe('b')
  })
})

it('clicking backspace when the caret is at the end of a thought should delete a character.', async () => {
  const importText = `
  - first
  - last`

  await paste(importText)

  const editableNodeHandle = await waitForEditable('last')

  await click(editableNodeHandle, { edge: 'right' })
  await press('Backspace')

  const textContext = await getSelection().focusNode?.textContent
  expect(textContext).toBe('las')
})

describe('mobile only', () => {
  deviceEmulation.useForSuite(KnownDevices['iPhone 15 Pro'])

  it('After categorize, the caret should be on the new thought', async () => {
    const importText = `
    - a
      - b`

    await paste(importText)

    const editableHandle = await waitForEditable('b')
    await click(editableHandle, { edge: 'right' })

    // close keyboard
    await clickBullet('b')

    // perform a categorize gesture at thought b
    // previously this was done by waiting for categorize selector and clicking it from the toolbar
    // in CI and especially in mobile emulation sometimes the click was not registered due to which categorize operation was never performed, hence assertions were failing intermittently
    await gesture(categorizeCommand)

    const textContext = await getSelection().focusNode?.textContent
    expect(textContext).toBe('')

    const offset = await getSelection().focusOffset
    expect(offset).toBe(0)
  })

  // TODO: waitForHiddenEditable is broken after virtualizing thoughts
  it.skip('do nothing when a hidden uncle is clicked', async () => {
    const importText = `
    - a
      - b
        - c
    - d`

    await paste(importText)
    await clickThought('a')
    await clickThought('c')

    await waitForHiddenEditable('d')
    await clickThought('d')

    await waitForEditable('a')

    const cursorText = await getEditingText()
    expect(cursorText).toBe('c')
  })

  it.skip('edit mode should be disabled after opening a modal', async () => {
    const importText = `
    - a
      - b`

    await paste(importText)

    await clickThought('b')
    await clickThought('b')

    // TODO: Why is the selection on the breadcrumbs? Edit mode should be active on b.
    const textContext = await getSelection().focusNode?.textContent
    expect(textContext).toBe('b')

    // const focusNodeTypeBefore = await getSelection().focusNode?.nodeType
    // expect(focusNodeTypeBefore).toBe(Node.TEXT_NODE)

    await click('[aria-label="Export"]')
    await click('.popup-close-x')

    const focusNode = await getSelection().focusNode
    expect(focusNode).toBeUndefined()
  })

  it('edit mode should be enabled after deleting an empty favorited thought', async () => {
    const importText = `
    - a
    - 
      - =favorite`

    await paste(importText)

    await clickThought('')
    await clickThought('')

    await press('Backspace')

    const textContext = await getEditingText()
    expect(textContext).toBe('a')
  })

  it('tapping a thought after opening and closing Command Center via Done should not open the keyboard', async () => {
    // Step 1: create a thought
    await gesture(newThoughtCommand)
    await keyboard.type('a')

    // Step 2: open the Command Center with the ↑ gesture
    await gesture(openCommandCenterCommand)
    await waitForSelector('[data-testid=command-center-panel]')

    // Step 3: close the Command Center via the Done button
    await click('[data-testid="command-center-done"]')

    // The command center panel stays in the DOM when closed (transformed off-screen), so { hidden: true }
    // on the panel never resolves. Wait for the visible multiselect highlight to clear instead.
    await waitForSelector('[aria-label="bullet"][data-highlighted="true"]', { hidden: true })

    // Step 4: create a second thought
    await gesture(newThoughtCommand)

    // Step 5: close the keyboard via the native Done button (blur the active element)
    await closeKeyboard()

    // Step 6: tap the first thought — keyboard should NOT open
    await clickThought('a')

    // keyboard should not open, so the active element should be the body or null
    await waitUntil(() => !document.activeElement || document.activeElement === document.body)
  })

  // Regression test for https://github.com/cybersemics/em/issues/3958
  it('caret should be dismissed when the virtual keyboard is closed without blurring (e.g. Android Down Arrow)', async () => {
    await paste(`
    - One
    - Two
    - Three`)

    // tap thought One to put the caret on it (keyboard open)
    await clickThought('One')
    await clickThought('One')

    // precondition: the caret is on a thought with the keyboard open
    expect(await getSelection().focusNode).toBeTruthy()

    // Simulate dismissing the virtual keyboard with the Android Down Arrow button.
    // Because the app declares interactive-widget=overlays-content (index.html), the keyboard overlays
    // content and does not fire a visualViewport resize; instead the Chromium VirtualKeyboard API reports
    // the keyboard geometry. Unlike the Done button (which blurs the editable, see closeKeyboard), the Down
    // Arrow only hides the keyboard: its occluded height collapses to 0 with no blur event. Emulate that by
    // faking the keyboard geometry (open then dismissed) and firing the geometrychange event the app listens to.
    await page.evaluate(() => {
      // The VirtualKeyboard API is not in TypeScript's lib.dom; cast locally so this test compiles
      // independently of the ambient declaration in src/@types/VirtualKeyboard.d.ts.
      const virtualKeyboard = (navigator as unknown as { virtualKeyboard: EventTarget }).virtualKeyboard
      /** Overrides the reported keyboard occluded height to simulate the keyboard opening/closing. */
      const overrideHeight = (height: number) =>
        Object.defineProperty(virtualKeyboard, 'boundingRect', { configurable: true, get: () => ({ height }) })
      /** Fires a geometrychange event, as the browser does when the virtual keyboard shows/hides. */
      const fireGeometryChange = () => virtualKeyboard.dispatchEvent(new Event('geometrychange'))

      // keyboard open: it occludes part of the screen
      overrideHeight(300)
      fireGeometryChange()

      // Down Arrow pressed: keyboard hides, occluded height collapses to 0 (no blur)
      overrideHeight(0)
      fireGeometryChange()
    })

    // the caret should be dismissed along with the keyboard
    await waitUntil(() => !window.getSelection()?.focusNode)
    expect(await getSelection().focusNode).toBeFalsy()
  })

  // Regression test for https://github.com/cybersemics/em/issues/3996
  // .skip keeps normal CI green while the test is red; remove the .skip when the fix lands.
  it('tapping a text formatting button after the keyboard is manually dismissed should not open the keyboard', async () => {
    // Step 1: create a thought, and swipe away the gesture hint, which covers the toolbar
    await gesture(newThoughtCommand)
    await dismissAlert()
    await keyboard.type('One')
    await waitForEditable('One')

    // Step 2: manually dismiss the keyboard (blur the active element, as the native Done button does)
    await closeKeyboard()
    await waitUntil(() => !document.activeElement || document.activeElement === document.body)

    // Step 3: tap the Bold button on the toolbar
    await clickToolbar('Bold')

    // the formatting should still be applied to the whole thought
    await waitUntil(() => !!document.querySelector('[data-editable] b'))

    // the keyboard should NOT open, so the editable should not be re-focused (the active element should remain the body or null)
    const activeLabel = await page.evaluate(
      () => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName ?? null,
    )
    expect(activeLabel).not.toMatch(/^editable-/)
  })

  // https://github.com/cybersemics/em/issues/3626
  it('tapping a disabled toolbar button should not close the keyboard', async () => {
    await paste(`
    - a
      - b`)

    // tap thought a to put the caret on it with the keyboard open
    await clickThought('a')
    await clickThought('a')
    await waitUntil(() => !!document.activeElement?.getAttribute('aria-label')?.startsWith('editable-'))

    // Swap Parent is disabled on a top-level thought, which has no grandparent to swap with
    await clickToolbar('Swap Parent')

    // the disabled button should not execute, otherwise the keyboard would stay open for the wrong reason
    const exported = await exportThoughts()
    expect(exported).toBe(`
- a
  - b
`)

    // the keyboard should stay open, so the editable should still be focused
    const activeLabel = await page.evaluate(
      () => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName ?? null,
    )
    expect(activeLabel).toMatch(/^editable-/)
  })
})

describe('Android', () => {
  deviceEmulation.useForSuite(KnownDevices['Pixel 5'])

  // https://github.com/cybersemics/em/issues/6581
  it('double tapping a word in the thought being edited selects the word', async () => {
    await paste(`
      - Lorem ipsum dolor sit amet
    `)

    const thought = await waitForEditable('Lorem ipsum dolor sit amet')
    await clickThought('Lorem ipsum dolor sit amet')
    await clickThought('Lorem ipsum dolor sit amet')

    await doubleTapWord(thought, 'dolor')

    expect(await getSelection().toString()).toBe('dolor')
  })
})
