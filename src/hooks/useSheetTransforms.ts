import { useTransform } from 'motion/react'
import { RefObject, useEffect, useState } from 'react'
import { SheetRef } from 'react-modal-sheet'

/** The height of a bottom sheet as it slides, its progress from closed to open, and the height of the blur that rises above it. */
const useSheetTransforms = (ref: RefObject<SheetRef | null>) => {
  /*
   * Force a re-render once the Sheet ref is attached so that the motion transforms below re-run
   * their compute functions while ref.current is set, allowing them to subscribe to the sheet's
   * motion values (e.g. yInverted). On the first render after the sheet (re)mounts,
   * ref.current is still null, so the compute functions read no motion values and the overlay
   * opacity stays stuck at 0 (transparent). This is most visible when the Command Center remounts
   * after a modal (Export/Share, Devices, Settings) is closed while it is still open.
   */
  const [, setSheetReady] = useState(false)
  useEffect(() => {
    if (ref.current) setSheetReady(true)
  }, [ref])

  const height = useTransform(() => {
    return ref.current?.yInverted.get() ?? 0
  })

  const sheetProgress = useTransform(() => {
    const y = ref.current?.yInverted.get() ?? 0
    const height = ref.current?.height ?? 0
    if (height === 0) return 0
    return Math.min(Math.max(y / height, 0), 1)
  })

  const blurHeight = useTransform(height, height => {
    // Start at 0, then smoothly grow with progress
    return height + 110 * sheetProgress.get()
  })

  return { height, opacity: sheetProgress, blurHeight }
}

export default useSheetTransforms
