import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { useEffect, useRef, useState } from 'react'
import { css, cx } from '../../styled-system/css'
import { dialogRecipe } from '../../styled-system/recipes'

/**
 * The desktop app's Global Quick Add box, the whole page of the `quick-add` window that desktop/src/quick_add.rs shows
 * over whatever app is frontmost (see quick-add.html and globalQuickAddBox.tsx). One text input in the liminal glass of
 * em's dialogs, and none of the em interface or its state. Enter captures the text and Escape discards it. The box
 * closes in both cases, and also when it loses the keyboard, which discards the text as well. It opens empty every time.
 */
const GlobalQuickAddBox = () => {
  const [value, setValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const dialog = dialogRecipe()

  useEffect(() => {
    /** Discards what was typed when the box loses the keyboard, which closes it, including when the shortcut closes it. */
    const clear = () => setValue('')
    window.addEventListener('blur', clear)

    const shown = listen('quick-add-box-shown', () => {
      setValue('')
      inputRef.current?.focus()
    })

    return () => {
      window.removeEventListener('blur', clear)
      shown.then(unlisten => unlisten()).catch(() => {})
    }
  }, [])

  /** Captures the text on Enter and discards it on Escape. */
  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // Enter that confirms an IME composition belongs to the composition.
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault()
      // The box closes once the text is captured, which clears it (see the blur listener). If the capture fails, the box
      // stays open with the text, so that the user can try again.
      invoke('submit_quick_add', { text: value }).catch(error =>
        console.error('Failed to capture the Quick Add text', error),
      )
    } else if (e.key === 'Escape') {
      e.preventDefault()
      setValue('')
      invoke('close_quick_add').catch(error => console.error('Failed to close the Quick Add box', error))
    }
  }

  return (
    // The glass sheet fills the window, whose corners quick_add.rs rounds natively to the sheet's radius (RADIUS).
    // It clips rather than hides its overflow, so that it can never be scrolled. Its rainbow layer is wider than the
    // window, and with overflow hidden, WebKit would scroll the whole sheet sideways to reveal the input's caret, and it
    // would stay scrolled for the next time the box opens.
    <div className={cx(dialog.glassSheet, css({ position: 'fixed', inset: 0, maxHeight: 'none', overflow: 'clip' }))}>
      {/* Soft color glow behind the glass. */}
      <div className={dialog.backgroundGlow} />
      {/* Muted-purple radial fill concentrated near the top of the glass. */}
      <div className={dialog.containerBackground} />
      {/* Rounded clip region containing the highlights "trapped" inside the glass. */}
      <div className={dialog.glassClipWrapper}>
        <div className={dialog.highlightClipped} />
        <div className={dialog.rainbowClipped} />
      </div>
      {/* Gradient border simulating light refracting through the glass edge, fading off toward the bottom. */}
      <div className={dialog.glassStrokeMask}>
        <div className={dialog.glassStrokeBorder} />
      </div>
      <input
        ref={inputRef}
        aria-label='Quick Add'
        placeholder='Quick Add'
        autoComplete='off'
        autoFocus
        value={value}
        onChange={e => setValue(e.target.value)}
        onKeyDown={onKeyDown}
        className={css({
          position: 'relative',
          // Fits the padding inside the window's width, so that long text scrolls within the input itself.
          boxSizing: 'border-box',
          width: '100%',
          height: '100%',
          paddingInline: '28px',
          border: 'none',
          outline: 'none',
          backgroundColor: 'transparent',
          color: 'fg',
          caretColor: 'fg',
          fontFamily: 'radioCanada',
          fontSize: '22px',
          fontWeight: 400,
          _placeholder: { color: 'fg', opacity: 0.4 },
        })}
      />
    </div>
  )
}

export default GlobalQuickAddBox
