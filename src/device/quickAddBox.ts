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
    const text = input.value
    input.value = ''
    invoke('submit_quick_add', { text })
  } else if (e.key === 'Escape') {
    e.preventDefault()
    input.value = ''
    invoke('close_quick_add')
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
