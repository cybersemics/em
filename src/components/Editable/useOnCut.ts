import React, { useCallback } from 'react'
import { EM_CLIPBOARD_TYPE } from '../../constants'
import * as selection from '../../device/selection'

/** Returns an onCopy handler that cuts the selection text, sets EM_CLIPBOARD_TYPE in the clipboard data so that a paste can tell the cut came from em, and removes the current selection. */
const useOnCut = () => {
  const onCut = useCallback((event: React.ClipboardEvent) => {
    event.preventDefault()

    const currentText = selection.text()
    const currentHtml = selection.html()
    const clipboardData = event.clipboardData
    clipboardData.setData('text/plain', currentText!)
    clipboardData.setData(EM_CLIPBOARD_TYPE, 'true')
    clipboardData.setData('text/html', currentHtml!)
    selection.removeCurrentSelection()
  }, [])

  return onCut
}

export default useOnCut
