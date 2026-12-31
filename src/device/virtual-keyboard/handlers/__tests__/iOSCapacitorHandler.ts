import iOSCapacitorHandler from '../iOSCapacitorHandler'

// https://github.com/cybersemics/em/issues/4869
it('focuses the editable so WKWebView can keep the keyboard open after undo', () => {
  const editable = document.createElement('div')
  editable.setAttribute('contenteditable', 'true')
  document.body.appendChild(editable)

  expect(document.activeElement).not.toBe(editable)

  iOSCapacitorHandler.show!(editable)

  expect(document.activeElement).toBe(editable)
})

// https://github.com/cybersemics/em/issues/6645
it('focuses the editable without letting iOS scroll the page to it', () => {
  const editable = document.createElement('div')
  editable.setAttribute('contenteditable', 'true')
  document.body.appendChild(editable)
  const focus = vi.spyOn(editable, 'focus')

  iOSCapacitorHandler.show!(editable)

  expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true })
})
