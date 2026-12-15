import { Capacitor } from '@capacitor/core'
import { isTauri } from '@tauri-apps/api/core'
import _ from 'lodash'
import { FocusEvent, FormEvent, MouseEvent, useCallback, useEffect, useRef, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import pkg from '../../../package.json'
import FeedbackPayload from '../../../packages/feedback/shared/FeedbackPayload'
import feedbackConfig from '../../../packages/feedback/shared/feedbackConfig'
import { css } from '../../../styled-system/css'
import { anchorButtonRecipe } from '../../../styled-system/recipes'
import { alertActionCreator as alert } from '../../actions/alert'
import { closeModalActionCreator as closeModal } from '../../actions/closeModal'
import { isAndroid, isCapacitor, isIOS, isSafari, isTouch } from '../../browser'
import replicateTree from '../../data-providers/data-helpers/replicateTree'
import { thoughtspaceRuntime } from '../../data-providers/thoughtspace'
import getSafeAreaBottom from '../../device/virtual-keyboard/getSafeAreaBottom'
import documentSort from '../../selectors/documentSort'
import exportContext from '../../selectors/exportContext'
import hasMulticursor from '../../selectors/hasMulticursor'
import simplifyPath from '../../selectors/simplifyPath'
import storageModel from '../../stores/storageModel'
import viewportStore from '../../stores/viewportStore'
import virtualKeyboardStore from '../../stores/virtualKeyboardStore'
import debugLog from '../../util/debugLog'
import head from '../../util/head'
import CircleButton from '../dialog/CircleButton'
import Dialog from '../dialog/Dialog'
import DialogContent from '../dialog/DialogContent'
import DialogGlass from '../dialog/DialogGlass'
import DeleteIcon from '../icons/DeleteIcon'

/** Identifies controls that open a text keyboard in the feedback form. */
const isFeedbackTextField = (target: EventTarget | null): target is HTMLInputElement | HTMLTextAreaElement =>
  target instanceof HTMLTextAreaElement ||
  (target instanceof HTMLInputElement && (target.type === 'text' || target.type === 'email'))

/** A feedback form with explicit previews for optional private data. */
const Feedback = () => {
  const dispatch = useDispatch()
  const nodeRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const emailRef = useRef<HTMLInputElement>(null)
  const messageGroupRef = useRef<HTMLDivElement>(null)
  const messageRef = useRef<HTMLTextAreaElement>(null)
  const blurFrame = useRef<number | null>(null)
  const busyRef = useRef(false)
  const attemptRef = useRef<{ id: string; token: string; key: string } | null>(null)
  const hasSelection = useSelector(state => !!state.cursor || hasMulticursor(state))
  const [name, setName] = useState(() => {
    try {
      return storageModel.get('feedbackName')
    } catch {
      return ''
    }
  })
  const [email, setEmail] = useState(() => {
    try {
      return storageModel.get('feedbackEmail')
    } catch {
      return ''
    }
  })
  const [message, setMessage] = useState('')
  const [messageMissing, setMessageMissing] = useState(false)
  const [files, setFiles] = useState<File[]>([])
  const [includeThoughts, setIncludeThoughts] = useState(false)
  const [thoughts, setThoughts] = useState<string | null>(null)
  const [log, setLog] = useState<string | null>(null)
  const [resolution, setResolution] = useState<FeedbackPayload['metadata']['resolution']>()
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [availableHeight, setAvailableHeight] = useState<number>()
  const [keyboardDismissed, setKeyboardDismissed] = useState(false)
  const iosKeyboard = isIOS || (isTouch && !isCapacitor() && isSafari())
  const dialogHeight = keyboardDismissed ? undefined : availableHeight
  const keyboardVisible = dialogHeight !== undefined

  /** Brings the focused text field toward the middle of the form while the keyboard is visible. */
  const scrollToField = useCallback(
    (behavior: ScrollBehavior = 'instant') => {
      const field = document.activeElement
      const scroller = scrollRef.current
      if (!isFeedbackTextField(field) || !scroller?.contains(field)) return

      const viewport = scroller.getBoundingClientRect()
      const group =
        messageMissing && field === messageRef.current ? messageGroupRef.current?.getBoundingClientRect() : null
      const bounds = group && group.height <= viewport.height - 16 ? group : field.getBoundingClientRect()
      const offset =
        keyboardVisible && bounds.height <= viewport.height - 16
          ? (bounds.top + bounds.bottom - viewport.top - viewport.bottom) / 2
          : bounds.top < viewport.top + 8
            ? bounds.top - viewport.top - 8
            : Math.max(0, bounds.bottom - viewport.bottom + 8)
      if (!offset) return
      if (behavior === 'smooth') {
        scroller.scrollTo({ top: scroller.scrollTop + offset, behavior })
      } else {
        scroller.scrollTop += offset
      }
    },
    [keyboardVisible, messageMissing],
  )

  useEffect(() => {
    if (!isTouch) return

    const androidViewport = { width: window.innerWidth, height: window.innerHeight }

    /** Reads keyboard geometry independently of the thought editor's edit mode. */
    const updateAvailableHeight = () => {
      if (isCapacitor()) {
        const { open, height: keyboardHeight } = virtualKeyboardStore.getState()
        if (isAndroid) {
          const { innerWidth, innerHeight } = window
          if (!open || innerWidth !== androidViewport.width) {
            androidViewport.width = innerWidth
            androidViewport.height = innerHeight
          }
          // Cap the unobscured height at the current WebView height in case it already resized.
          const unobscuredHeight = androidViewport.height - keyboardHeight - getSafeAreaBottom()
          setAvailableHeight(open ? Math.max(0, Math.min(innerHeight, unobscuredHeight)) : undefined)
          return
        }

        const viewport = viewportStore.getState()
        const height = open ? viewport.virtualKeyboardHeight + getSafeAreaBottom() : 0
        setAvailableHeight(height > 0 ? Math.max(0, viewport.innerHeight - height) : undefined)
      } else {
        const viewport = window.visualViewport
        const keyboardHeight = 'virtualKeyboard' in navigator ? navigator.virtualKeyboard.boundingRect.height : 0
        // Ignore the invalid visual viewport heights WebKit can report after an app switch.
        const height =
          viewport && viewport.height > 0 ? Math.min(window.innerHeight, viewport.height) : window.innerHeight
        setAvailableHeight(
          keyboardHeight > 0
            ? Math.max(0, window.innerHeight - keyboardHeight)
            : height < window.innerHeight
              ? height
              : undefined,
        )
      }
    }

    // Respond to keyboard changes immediately while limiting layout work during Safari viewport scrolling.
    const onResize = _.throttle(updateAvailableHeight, 100)
    const unsubscribeKeyboard = virtualKeyboardStore.subscribeSelector(
      state => (isAndroid && isCapacitor() ? `${state.open}:${state.height}` : state.open),
      updateAvailableHeight,
    )
    const unsubscribeViewport =
      isCapacitor() && !isAndroid
        ? viewportStore.subscribeSelector(
            state => `${state.innerHeight}:${state.virtualKeyboardHeight}`,
            updateAvailableHeight,
          )
        : () => {}
    window.visualViewport?.addEventListener('resize', onResize)
    window.addEventListener('resize', onResize)
    const keyboard = 'virtualKeyboard' in navigator ? navigator.virtualKeyboard : null
    keyboard?.addEventListener('geometrychange', updateAvailableHeight)
    updateAvailableHeight()

    return () => {
      unsubscribeKeyboard()
      unsubscribeViewport()
      window.visualViewport?.removeEventListener('resize', onResize)
      window.removeEventListener('resize', onResize)
      keyboard?.removeEventListener('geometrychange', updateAvailableHeight)
      onResize.cancel()
    }
  }, [])

  // On iOS the prediction bar resizes mid-scroll. Only opening or closing the keyboard should interrupt it.
  const resizeHeight = iosKeyboard ? undefined : dialogHeight
  useEffect(() => scrollToField(), [scrollToField, resizeHeight])

  useEffect(
    () => () => {
      if (blurFrame.current !== null) cancelAnimationFrame(blurFrame.current)
    },
    [],
  )

  /** Expand on blur while iOS is still reporting the previous keyboard height. */
  const handleFieldBlur = (event: FocusEvent<HTMLFormElement>) => {
    if (!iosKeyboard || !isFeedbackTextField(event.target) || isFeedbackTextField(event.relatedTarget)) return

    // Finish dispatching the tap before changing layout so the intended control still receives its click.
    if (blurFrame.current !== null) cancelAnimationFrame(blurFrame.current)
    blurFrame.current = requestAnimationFrame(() => {
      blurFrame.current = null
      if (!isFeedbackTextField(document.activeElement)) setKeyboardDismissed(true)
    })
  }

  /** Shows required-message feedback without a native validation popover changing the iOS keyboard style. */
  const showMessageError = () => {
    setMessageMissing(true)
    messageRef.current?.focus({ preventScroll: true })
    scrollToField()
  }

  /** Focuses before the browser's mouse default without cancelling native tap-to-caret placement. */
  const focusField = (event: MouseEvent<HTMLFormElement>) => {
    const field = event.target
    if (isFeedbackTextField(field) && field !== document.activeElement) field.focus({ preventScroll: true })
  }

  /** Discards the draft while retaining the separately persisted identity fields. */
  const close = useCallback(() => {
    if (!busyRef.current) dispatch(closeModal())
  }, [dispatch])

  useEffect(() => {
    const firstEmptyField = [nameRef.current, emailRef.current, messageRef.current].find(
      field => field && !field.value.trim(),
    )
    firstEmptyField?.focus({ preventScroll: true })
    /** Keeps Escape and Tab within the dialog instead of triggering editor commands. */
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopImmediatePropagation()
        close()
      }
      if (event.key !== 'Tab') return
      const controls = formRef.current?.querySelectorAll<HTMLElement>(
        'input:not(:disabled):not([type="file"]),textarea:not(:disabled),button:not(:disabled),summary',
      )
      if (!controls?.length) {
        event.preventDefault()
        return
      }
      const first = controls[0]
      const last = controls[controls.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus({ preventScroll: true })
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus({ preventScroll: true })
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [close])

  useEffect(() => {
    if (!includeThoughts) {
      setThoughts(null)
      return
    }
    let cancelled = false
    setThoughts(null)
    const started = dispatch(async (_dispatch, getState) => {
      const state = getState()
      const paths = documentSort(
        state,
        (hasMulticursor(state) ? Object.values(state.multicursors) : state.cursor ? [state.cursor] : []).map(path =>
          simplifyPath(state, path),
        ),
      ).filter(
        (path, index, paths) =>
          !paths
            .slice(0, index)
            .some(parent => parent.length <= path.length && parent.every((id, i) => id === path[i])),
      )
      await thoughtspaceRuntime.waitForIdle()
      if (cancelled) return null
      return { state, paths, replications: paths.map(path => replicateTree(head(path), { remote: false })) }
    })
    void started
      .then(async result => {
        if (!result) return
        const indices = await Promise.all(result.replications.map(replication => replication.promise))
        if (cancelled) return
        const state = {
          ...result.state,
          thoughts: {
            ...result.state.thoughts,
            thoughtIndex: Object.assign({}, result.state.thoughts.thoughtIndex, ...indices),
          },
        }
        const outline = result.paths.map(path => exportContext(state, head(path), 'text/plain')).join('\n')
        if (outline.length > feedbackConfig.maxTextAttachmentLength)
          throw new Error('Selected thoughts are too large to attach. Please select a smaller subtree.')
        setThoughts(outline)
      })
      .catch(error => {
        if (!cancelled) {
          setError(error instanceof Error ? error.message : 'Could not export selected thoughts')
          setIncludeThoughts(false)
        }
      })
    return () => {
      cancelled = true
      void started.then(result => result?.replications.forEach(replication => replication.cancel())).catch(() => {})
    }
  }, [dispatch, includeThoughts])

  // An unchanged retry reuses its submission id and immutable upload paths.
  useEffect(() => {
    attemptRef.current = null
  }, [name, email, message, files, thoughts, log, resolution])

  /** Saves optional identity locally without making storage availability a submission requirement. */
  const changeIdentity = (key: 'feedbackName' | 'feedbackEmail', value: string) => {
    if (key === 'feedbackName') setName(value)
    else setEmail(value)
    try {
      if (value) storageModel.set(key, value)
      else storageModel.remove(key)
    } catch {
      /* Storage restrictions must not prevent feedback. */
    }
  }

  /** Validates the combined selection before accepting new files. */
  const addFiles = (incoming: File[]) => {
    const next = [...files, ...incoming]
    const invalid = next.find(
      file => typeof feedbackConfig.fileTypes[file.name.split('.').pop()!.toLowerCase()] !== 'string',
    )
    const message = invalid
      ? 'Choose an image, text/log, JSON, or PDF file.'
      : next.length > feedbackConfig.maxFiles
        ? 'Attach up to 5 files.'
        : next.some(file => !file.size || file.size > feedbackConfig.maxFileSize)
          ? 'Each file must be non-empty and at most 10 MB.'
          : next.reduce((sum, file) => sum + file.size, 0) > feedbackConfig.maxTotalSize
            ? 'Attachments must be at most 25 MB combined.'
            : null
    setError(message)
    if (!message) setFiles(next)
  }

  /** Captures a reviewable log without enabling logging, adding a state dump, or including the page URL header. */
  const toggleLog = () => {
    if (log !== null) {
      setLog(null)
      return
    }
    const text = debugLog.format().replace(/^--- url:.*\n?/m, '')
    if (text.length > feedbackConfig.maxTextAttachmentLength) {
      setError('The debug log is too large to attach. Download it from Settings and attach a shorter excerpt.')
      return
    }
    setLog(text)
  }

  /** Sends the draft and verified private uploads, preserving them on failure. */
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busyRef.current || (includeThoughts && thoughts === null)) return
    if (!message.trim()) {
      showMessageError()
      return
    }
    const url = import.meta.env.VITE_FEEDBACK_URL?.replace(/\/$/, '')
    if (!url) {
      setError('Feedback is not configured in this build.')
      return
    }
    busyRef.current = true
    setIsSubmitting(true)
    setError(null)
    const payload: FeedbackPayload = {
      name: name.trim(),
      email: email.trim(),
      message: message.trim(),
      ...(includeThoughts && thoughts !== null ? { thoughts } : {}),
      ...(log !== null ? { debugLog: log } : {}),
      metadata: {
        version: pkg.version,
        commit: __COMMIT_HASH__,
        userAgent: navigator.userAgent,
        platform: isTauri() ? 'tauri' : Capacitor.getPlatform(),
        ...(resolution ? { resolution } : {}),
      },
      files: files.map(file => ({
        name: file.name,
        size: file.size,
        contentType: feedbackConfig.fileTypes[file.name.split('.').pop()!.toLowerCase()],
      })),
    }
    const key = JSON.stringify(payload)
    const attempt =
      attemptRef.current?.key === key
        ? attemptRef.current
        : { id: crypto.randomUUID(), token: crypto.randomUUID(), key }
    attemptRef.current = attempt
    /** Sends JSON and preserves useful validation and rate-limit errors. */
    const request = async (path: string, body: unknown) => {
      const response = await fetch(`${url}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!response.ok) {
        if (response.status === 410) attemptRef.current = null
        const data = (await response.json().catch(() => null)) as { error?: string } | null
        throw new Error(data?.error ?? 'Could not send feedback. Please try again.')
      }
      return response.json()
    }
    try {
      const reservation = (await request('', { id: attempt.id, token: attempt.token, payload })) as {
        submitted: boolean
        files: { pathname: string; uploaded: boolean }[]
      }
      if (!reservation.submitted) {
        if (files.length) {
          const { upload } = await import('@vercel/blob/client')
          for (const [index, file] of files.entries()) {
            if (reservation.files[index].uploaded) continue
            await upload(reservation.files[index].pathname, file, {
              access: 'private',
              handleUploadUrl: `${url}/upload`,
              contentType: payload.files[index].contentType,
              clientPayload: JSON.stringify({ id: attempt.id, token: attempt.token, index }),
            })
          }
        }
        await request(`/${attempt.id}/complete`, { token: attempt.token })
      }
      dispatch([alert('Feedback sent. Thank you!'), closeModal()])
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not send feedback. Please try again.')
    } finally {
      busyRef.current = false
      setIsSubmitting(false)
    }
  }

  const inputClass = css({
    width: '100%',
    minWidth: 0,
    height: 'auto',
    margin: 0,
    boxSizing: 'border-box',
    background: 'bgOverlay30',
    color: 'fg',
    border: '1px solid {colors.dim}',
    borderRadius: '8px',
    padding: '0.6em',
    fontFamily: 'inherit',
    fontSize: '1rem',
    resize: 'none',
    userSelect: 'text',
    WebkitUserSelect: 'text',
    _focus: { borderColor: 'fg', outline: '0 none' },
  })
  const previewClass = css({
    userSelect: 'text',
    WebkitUserSelect: 'text',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
    maxHeight: '12em',
    overflowY: 'auto',
    fontSize: '0.8rem',
    padding: '0.5em',
    border: '1px solid {colors.dim}',
    borderRadius: '8px',
  })

  return (
    <Dialog nodeRef={nodeRef} onClose={close} availableHeight={dialogHeight} alignTop={iosKeyboard}>
      <DialogGlass>
        <form
          ref={formRef}
          onSubmit={submit}
          onMouseDownCapture={focusField}
          onFocusCapture={event => {
            if (keyboardDismissed && isFeedbackTextField(event.target)) setKeyboardDismissed(false)
            scrollToField(
              keyboardVisible && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant',
            )
          }}
          onBlurCapture={handleFieldBlur}
          role='dialog'
          aria-modal='true'
          aria-labelledby='feedback-title'
          aria-busy={isSubmitting}
          data-lock-feedback-scroll={isIOS || undefined}
          className={css({
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
            maxHeight: 'var(--dialog-max-height, 80dvh)',
            userSelect: 'none',
            WebkitUserSelect: 'none',
          })}
        >
          <div
            className={css({ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '1rem' })}
          >
            <h2
              id='feedback-title'
              className={css({ margin: 0, fontSize: '1.25rem', fontWeight: 400, borderBottom: 'none' })}
            >
              Send Feedback
            </h2>
            <CircleButton ariaLabel='Close feedback' onClick={close} disabled={isSubmitting}>
              ✕
            </CircleButton>
          </div>
          <DialogContent scrollRef={scrollRef}>
            <p className={css({ fontSize: '1rem', color: 'dim', marginTop: 0 })}>
              Send us a bug report, feature request, or other feedback.
            </p>
            <fieldset
              disabled={isSubmitting}
              className={css({
                border: 'none',
                padding: 0,
                margin: 0,
                minWidth: 0,
                display: 'flex',
                flexDirection: 'column',
                gap: '1rem',
                fontSize: '1rem',
              })}
            >
              <label>
                Name (optional)
                <input
                  ref={nameRef}
                  className={inputClass}
                  autoComplete='name'
                  maxLength={200}
                  value={name}
                  onChange={event => changeIdentity('feedbackName', event.target.value)}
                />
              </label>
              <label>
                Email (optional)
                <input
                  ref={emailRef}
                  className={inputClass}
                  type='email'
                  autoComplete='email'
                  maxLength={254}
                  value={email}
                  onChange={event => changeIdentity('feedbackEmail', event.target.value)}
                />
              </label>
              <p className={css({ margin: 0, color: 'dim', fontSize: '0.85rem' })}>
                Name and email are remembered on this device. Clear either field to forget it.
              </p>
              <div ref={messageGroupRef}>
                <label htmlFor='feedback-message'>Message</label>
                {messageMissing && (
                  <p
                    id='feedback-message-error'
                    role='alert'
                    className={css({ color: 'error', margin: '0.25em 0 0.5em' })}
                  >
                    Please enter a message.
                  </p>
                )}
                <textarea
                  id='feedback-message'
                  ref={messageRef}
                  className={inputClass}
                  required
                  aria-invalid={messageMissing || undefined}
                  aria-describedby={messageMissing ? 'feedback-message-error' : undefined}
                  rows={4}
                  maxLength={feedbackConfig.maxMessageLength}
                  value={message}
                  onInvalid={event => {
                    event.preventDefault()
                    showMessageError()
                  }}
                  onChange={event => {
                    const value = event.target.value
                    setMessage(value)
                    if (messageMissing && value.trim()) setMessageMissing(false)
                  }}
                />
              </div>
              <div>
                Attachments (optional)
                <div className={css({ marginTop: '0.5em' })}>
                  <button
                    type='button'
                    className={anchorButtonRecipe({ actionButton: true, thin: true })}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    Add attachment
                  </button>
                </div>
                <input
                  ref={fileInputRef}
                  type='file'
                  hidden
                  tabIndex={-1}
                  multiple
                  aria-label='Add attachments'
                  accept={Object.keys(feedbackConfig.fileTypes)
                    .map(extension => `.${extension}`)
                    .join(',')}
                  onChange={event => {
                    addFiles(Array.from(event.target.files ?? []))
                    event.target.value = ''
                  }}
                />
              </div>
              <p className={css({ margin: 0, color: 'dim', fontSize: '0.85rem' })}>
                Images, text/logs, JSON, or PDF. Up to 5 files, 10 MB each, 25 MB total.
              </p>
              {files.length > 0 && (
                <ul className={css({ margin: 0, paddingLeft: '1em' })}>
                  {files.map((file, index) => (
                    <li key={index} className={css({ display: 'flex', alignItems: 'center', gap: '0.5em' })}>
                      <span className={css({ overflowWrap: 'anywhere', minWidth: 0 })}>{file.name}</span>
                      <CircleButton
                        ariaLabel={`Remove ${file.name}`}
                        disabled={isSubmitting}
                        onClick={() => setFiles(files.filter((_, i) => i !== index))}
                      >
                        <DeleteIcon />
                      </CircleButton>
                    </li>
                  ))}
                </ul>
              )}
              <label className={css({ opacity: !hasSelection || isSubmitting ? 0.5 : 1 })}>
                <input
                  type='checkbox'
                  checked={includeThoughts}
                  disabled={!hasSelection || isSubmitting}
                  onChange={event => setIncludeThoughts(event.target.checked)}
                />{' '}
                Include my current selected thought context
              </label>
              {includeThoughts && (
                <div>
                  <p>
                    Includes selected thoughts and all descendants, including notes, hidden attributes, and archived
                    thoughts.
                  </p>
                  {thoughts === null ? (
                    <p role='status'>Preparing selected thoughts…</p>
                  ) : (
                    <pre aria-label='Selected thoughts preview' className={previewClass}>
                      {thoughts}
                    </pre>
                  )}
                </div>
              )}
              <label>
                <input
                  type='checkbox'
                  checked={!!resolution}
                  onChange={event => {
                    const { innerWidth, innerHeight } = viewportStore.getState()
                    setResolution(
                      event.target.checked
                        ? { width: innerWidth, height: innerHeight, pixelRatio: window.devicePixelRatio }
                        : undefined,
                    )
                  }}
                />{' '}
                Include my display resolution
              </label>
              {resolution && (
                <pre aria-label='Display resolution preview' className={previewClass}>
                  {`${resolution.width} × ${resolution.height} CSS pixels\nDevice pixel ratio: ${resolution.pixelRatio}`}
                </pre>
              )}
              <label>
                <input type='checkbox' checked={log !== null} onChange={toggleLog} /> Include my debug log
              </label>
              {log !== null && (
                <div>
                  <p>
                    The log may contain thought text and device details. Review it before sending. The full thoughtspace
                    dump and page URL header are omitted.
                  </p>
                  <pre aria-label='Debug log preview' className={previewClass}>
                    {log}
                  </pre>
                </div>
              )}
              <p className={css({ margin: 0, color: 'dim', fontSize: '0.85rem' })}>
                Feedback is shared privately with the <strong>em</strong> team and includes the app version, build,
                browser, and platform.
              </p>
            </fieldset>
            {error && (
              <p role='alert' className={css({ color: 'error' })}>
                {error}
              </p>
            )}
            <div
              className={css({
                display: 'flex',
                gap: '0.5em',
                justifyContent: 'center',
                paddingBlock: '1rem',
                fontSize: '1rem',
              })}
            >
              <button
                type='button'
                className={anchorButtonRecipe({ actionButton: true, thin: true })}
                disabled={isSubmitting}
                onClick={close}
              >
                Cancel
              </button>
              <button
                type='submit'
                className={anchorButtonRecipe({ actionButton: true, thin: true })}
                disabled={isSubmitting || (includeThoughts && thoughts === null)}
              >
                {isSubmitting ? 'Sending…' : 'Send'}
              </button>
            </div>
          </DialogContent>
        </form>
      </DialogGlass>
    </Dialog>
  )
}

export default Feedback
