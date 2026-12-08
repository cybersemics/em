import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'

/**
 * The page of the desktop app's Global Quick Add box (quick-add.html), which desktop/src/quick_add.rs shows over
 * whatever app is frontmost. Enter captures the text and Escape discards it. The box closes in both cases, and also
 * when it loses the keyboard, which discards the text as well. It opens empty every time.
 */

const input = document.querySelector('input')!

input.addEventListener('keydown', e => {
  // Enter that confirms an IME composition belongs to the composition.
  if (e.key === 'Enter' && !e.isComposing) {
    e.preventDefault()
    // The box closes once the text is captured, which clears it (see the blur handler). If the capture fails, the box
    // stays open with the text, so that the user can try again.
    invoke('submit_quick_add', { text: input.value }).catch(error =>
      console.error('Failed to capture the Quick Add text', error),
    )
  } else if (e.key === 'Escape') {
    e.preventDefault()
    input.value = ''
    invoke('close_quick_add').catch(error => console.error('Failed to close the Quick Add box', error))
  }
})

// The box closes when it loses the keyboard, including when the shortcut closes it, and what was typed is discarded.
window.addEventListener('blur', () => {
  input.value = ''
})

listen('quick-add-box-shown', () => {
  input.value = ''
  input.focus()
})
