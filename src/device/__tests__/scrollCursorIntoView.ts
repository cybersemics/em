import viewportStore from '../../stores/viewportStore'
import scrollCursorIntoView from '../scrollCursorIntoView'

afterEach(() => {
  Reflect.deleteProperty(window, 'visualViewport')
  Reflect.deleteProperty(window, 'scrollY')
  document.documentElement.style.removeProperty('--safe-area-inset-top')
  document.getElementById('toolbar')?.remove()
  vi.restoreAllMocks()
})

// https://github.com/cybersemics/em/issues/5972
it('does not scroll to a cursor that is on screen when the visual viewport has a negative height after an app switch', () => {
  // after the app switcher's landscape snapshot, iOS reports innerHeight minus the landscape width (793 - 852) for the rest of the session
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: { height: -59 } })
  Object.defineProperty(window, 'scrollY', { configurable: true, value: 795 })
  window.innerHeight = 793
  viewportStore.update({ layoutTreeTop: -193 })
  const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})

  // the cursor sits 243px from the top of the 793px screen
  scrollCursorIntoView(1231, 22.5)

  expect(scrollTo).not.toHaveBeenCalled()
})

// https://github.com/cybersemics/em/issues/6645
it('scrolls a cursor above the viewport to below the toolbar on a screen with a safe-area inset at the top', () => {
  document.documentElement.style.setProperty('--safe-area-inset-top', '47px')
  // the toolbar is pinned below the inset, so its bottom is at 97px
  const toolbar = document.createElement('div')
  toolbar.id = 'toolbar'
  toolbar.getBoundingClientRect = () => new DOMRect(0, 47, 390, 50)
  document.body.appendChild(toolbar)
  Object.defineProperty(window, 'scrollY', { configurable: true, value: 1000 })
  window.innerHeight = 844
  viewportStore.update({ layoutTreeTop: 135 })
  const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})

  // the cursor is 635px down the document, 365px above the top of the screen
  scrollCursorIntoView(500, 30)

  // the cursor comes to rest half its height below the toolbar: 635 - 523 = 97 + 15
  expect(scrollTo).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ top: 523 }))
})
