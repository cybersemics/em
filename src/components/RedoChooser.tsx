import { AnimatePresence } from 'motion/react'
import pluralize from 'pluralize'
import { FC, ReactNode, TouchEvent as ReactTouchEvent, useCallback, useEffect, useRef, useState } from 'react'
import { Sheet, SheetRef } from 'react-modal-sheet'
import { useDispatch, useSelector } from 'react-redux'
import { css, cx } from '../../styled-system/css'
import { token } from '../../styled-system/tokens'
import RedoOption from '../@types/RedoOption'
import { redoActionCreator as redo } from '../actions/redo'
import { toggleRedoChooserActionCreator as toggleRedoChooser } from '../actions/toggleRedoChooser'
import { isTouch } from '../browser'
import { EMPTY_THOUGHT_PLACEHOLDER } from '../constants'
import useSheetTransforms from '../hooks/useSheetTransforms'
import redoOptions from '../selectors/redoOptions'
import durations from '../util/durations'
import fastClick from '../util/fastClick'
import sheetEasing from '../util/sheetEasing'
import toVisibleText from '../util/toVisibleText'
import GestureDiagram from './GestureDiagram'
import RedoIcon from './RedoIcon'
import RowGlow from './RowGlow'
import SheetBlur from './SheetBlur'
import SheetFalloff from './SheetFalloff'

const numberWords = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']

/** The units in which the age of a branch is given, from largest to smallest, with their length in seconds. */
const timeUnits: [Intl.RelativeTimeFormatUnit, number][] = [
  ['day', 86400],
  ['hour', 3600],
  ['minute', 60],
  ['second', 1],
]

const relativeTimeFormat = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })

/** Describes how long ago a time was in the largest whole unit, e.g. "5 minutes ago". */
const timeAgo = (time: number): string => {
  const seconds = Math.max(Math.round((Date.now() - time) / 1000), 0)
  const [unit, length] = timeUnits.find(([, length]) => seconds >= length) ?? ['second', 1]
  return relativeTimeFormat.format(-Math.floor(seconds / length), unit)
}

/** How a branch of the redo history is described in the chooser: how long ago it was made, the value of its top-most thought, and the rest of the summary after it. */
interface Description {
  /** How long ago the branch was made, or null when the thoughts' text alone tells the branches apart. */
  time: string | null
  /** The top-most thought's value as HTML, so that its formatting shows as it does in the editor, or null when the branch creates or edits no thought. */
  value: string | null
  /** The rest of the summary: how many other thoughts the branch changes, or the label of a branch that changes no thought's text. */
  rest: string
  /** The label of the branch's first action, e.g. Bold, when its text looks the same as another option's, so that branches that only format a thought differently can be told apart. Otherwise null. */
  note: string | null
}

/** Describes a branch of the redo history in the chooser. When every branch at the fork creates or edits a single thought, e.g. different edits to the same thought, the thought alone tells them apart. Otherwise a branch is described by how long ago it was made and a summary of what it changes, e.g. 5 minutes ago: "Philosophy" and five descendants. */
const describe = (
  option: RedoOption,
  { singleThought, isAmbiguous }: { singleThought: boolean; isAmbiguous: boolean },
): Description => {
  const note = isAmbiguous ? option.label : null
  if (singleThought) return { time: null, value: option.value, rest: '', note }
  const rest =
    option.value === null
      ? option.label
      : option.others
        ? ` and ${numberWords[option.others] ?? option.others} ${pluralize(option.descendants ? 'descendant' : 'other thought', option.others)}`
        : ''
  return { time: timeAgo(option.createdAt), value: option.value, rest, note }
}

/** The plain text of a description, for screen readers. */
const describeText = (
  { time, value, rest, note }: Description,
  { singleThought }: { singleThought: boolean },
): string => {
  const text = value !== null ? toVisibleText(value) : ''
  // a branch that leaves its thought empty reads as the editor's placeholder, unquoted, as the row shows it
  const summary =
    value === null
      ? rest
      : !text.trim()
        ? `${EMPTY_THOUGHT_PLACEHOLDER}${rest}`
        : singleThought
          ? text
          : `"${text}"${rest}`
  const described = note ? `${summary}, ${note}` : summary
  return time ? `${time}: ${described}` : described
}

/** The distance in px that a touch must travel to the right, more than it travels up or down, to be a swipe right. */
const SWIPE_DISTANCE = 40

/** The column of the chooser's title, options and hints: as wide as the Command Center's content on a phone, and kept to a readable width on a wide window. */
const column = css({ width: 'calc(100% - 2.666rem)', maxWidth: '36rem', marginInline: 'auto' })

/** A hint below the options on touch devices: what a tap or gesture does. */
const FooterHint: FC<{ label: string; children?: ReactNode }> = ({ label, children }) => (
  <div className={css({ display: 'flex', alignItems: 'center', gap: '4px' })}>
    {children}
    <span className={css({ marginLeft: children ? '6px' : 0 })}>{label}</span>
  </div>
)

/** One branch in the chooser: the summary, with the top-most thought's formatting as in the editor, and how long ago the branch was made. The highlighted row, which Enter chooses, is lit by RowGlow, and the others are dimmed. Its weight does not change, since that would read as the formatting of the thought. */
const OptionRow: FC<{
  option: RedoOption
  singleThought: boolean
  isAmbiguous: boolean
  isHighlighted: boolean
  onHighlight: () => void
  onChoose: () => void
  /** Receives the row's icon and text when it is highlighted, for RowGlow to light. The light covers them rather than the full width of the row. */
  setHighlightedContent: (row: HTMLElement | null) => void
}> = ({ option, singleThought, isAmbiguous, isHighlighted, onHighlight, onChoose, setHighlightedContent }) => {
  const fontSize = useSelector(state => state.fontSize)
  const ref = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const description = describe(option, { singleThought, isAmbiguous })

  // keep the highlighted row in view as the arrow keys move it through a list too long for the sheet
  useEffect(() => {
    if (!isHighlighted) return
    ref.current?.scrollIntoView?.({ block: 'nearest' })
    setHighlightedContent(contentRef.current)
  }, [isHighlighted, setHighlightedContent])
  const { time, value, rest, note } = description
  // the small line under the summary: how long ago the branch was made, and the action that tells it apart from an option that looks the same
  const details = [time, note].filter(Boolean).join(' · ')
  return (
    <div
      // before role, since fastClick gives the element the role of a button
      {...fastClick(e => {
        // keep the caret in the thought on touch devices
        e.preventDefault()
        onChoose()
      })}
      ref={ref}
      role='option'
      aria-label={describeText(description, { singleThought })}
      aria-selected={isHighlighted}
      onMouseEnter={onHighlight}
      className={css({
        display: 'flex',
        cursor: 'pointer',
        outline: 'none',
        transition: 'opacity {durations.fast} ease-out',
        opacity: isHighlighted ? 1 : 0.6,
      })}
    >
      <div
        ref={contentRef}
        className={css({
          display: 'flex',
          alignItems: 'center',
          gap: '0.75rem',
          minWidth: 0,
          paddingBlock: '0.65rem',
          paddingInline: '0.85rem',
        })}
      >
        <span className={css({ flex: 'none', display: 'inline-flex' })}>
          <RedoIcon size={fontSize * 0.9} fill={token('colors.fg')} />
        </span>
        <div className={css({ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '0.15rem' })}>
          <span
            className={css({
              color: 'fg',
              lineHeight: 1.3,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            })}
          >
            {value === null ? (
              rest
            ) : !toVisibleText(value).trim() ? (
              <>
                {/* an empty thought, which would otherwise be a blank row, reads as the editor's placeholder */}
                <span className={css({ fontStyle: 'italic', color: 'fgOverlay50' })}>{EMPTY_THOUGHT_PLACEHOLDER}</span>
                {rest}
              </>
            ) : (
              <>
                {!singleThought && '"'}
                {/* A thought's value is HTML, rendered as ContentEditable renders it in the editor, so that two branches that only format the same thought differently can be told apart. Long values are cut by the row's ellipsis rather than by truncating the HTML. */}
                <span dangerouslySetInnerHTML={{ __html: value }} />
                {!singleThought && '"'}
                {rest}
              </>
            )}
          </span>
          {details && (
            <span className={css({ color: 'fgOverlay50', fontSize: '0.8em', lineHeight: 1.3 })}>{details}</span>
          )}
        </div>
      </div>
    </div>
  )
}

/** The Redo chooser's sheet, mounted from the moment the chooser opens until its sheet has slid away after it closes. See RedoChooser. */
const RedoChooserSheet: FC<{ isOpen: boolean; onCloseEnd: () => void }> = ({ isOpen, onCloseEnd }) => {
  const dispatch = useDispatch()
  const currentOptions = useSelector(redoOptions)
  const [highlighted, setHighlighted] = useState(0)
  const [highlightedContent, setHighlightedContent] = useState<HTMLElement | null>(null)
  const swipeStart = useRef<{ x: number; y: number } | null>(null)
  const sheetRef = useRef<SheetRef>(null)
  const { height, opacity, blurHeight } = useSheetTransforms(sheetRef)

  // Keep the options the chooser opened with while it slides away, rather than showing the next point of the history, which choosing has just moved to.
  const optionsRef = useRef(currentOptions)
  if (isOpen) optionsRef.current = currentOptions
  const options = optionsRef.current

  // start each opening on the newest branch, and keep the highlight on a row if a branch disappears while the chooser is open
  useEffect(() => {
    if (isOpen) setHighlighted(i => Math.min(i, Math.max(options.length - 1, 0)))
    else setHighlighted(0)
  }, [isOpen, options.length])

  const close = useCallback(() => dispatch(toggleRedoChooser({ value: false })), [dispatch])

  /**
   * Keeps a touch on the sheet from scrolling the page behind it, while still letting it scroll a list too long for the
   * sheet. A move is left to the browser only when the list can scroll in its direction; otherwise it is prevented, and
   * the sheet's own drag handles it, as in the Command Center, which prevents every move. Safari on iOS does not honor the
   * pan-down touch-action that react-modal-sheet sets on the list at its top, so without this a slow drag down from the
   * top of the list scrolls the thoughts behind the sheet instead of closing it. React touch handlers are passive, so
   * the listener is added directly.
   */
  const preventPageScrollRef = useCallback((el: HTMLDivElement | null) => {
    if (!el) return
    let lastY = 0
    el.addEventListener('touchstart', e => (lastY = e.touches[0].clientY), { passive: true })
    el.addEventListener(
      'touchmove',
      e => {
        const y = e.touches[0].clientY
        // a finger moving up scrolls the list down, and a finger moving down scrolls it up
        const scrollsDown = y < lastY
        lastY = y
        const list = e.target instanceof Element ? e.target.closest('.react-modal-sheet-content-scroller') : null
        const canScroll =
          !!list && (scrollsDown ? list.scrollTop + list.clientHeight < list.scrollHeight - 1 : list.scrollTop > 0)
        if (!canScroll) e.preventDefault()
      },
      { passive: false },
    )
  }, [])

  /** A swipe right cancels, like the gesture of Cursor Back, which is the gesture counterpart of Escape. Above the sheet, a swipe is an ordinary gesture. */
  const swipeRightToCancel = {
    onTouchStart: (e: ReactTouchEvent) => {
      swipeStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
    },
    onTouchEnd: (e: ReactTouchEvent) => {
      const start = swipeStart.current
      swipeStart.current = null
      if (!start) return
      const dx = e.changedTouches[0].clientX - start.x
      const dy = Math.abs(e.changedTouches[0].clientY - start.y)
      if (dx > SWIPE_DISTANCE && dx > dy) close()
    },
  }

  // A long press on the sheet reaches for an option, so it must not select text. On iOS, a long press on text that cannot be selected selects the page around it instead, and the sheet is rendered in a portal on the body, outside the app whose gestures otherwise stop it. So the body itself cannot be selected while the chooser is open. Editable thoughts are unaffected, since they set their own userSelect.
  useEffect(() => {
    if (!isOpen) return
    const { style } = document.body
    const previous = style.webkitUserSelect
    style.webkitUserSelect = 'none'
    return () => {
      style.webkitUserSelect = previous
    }
  }, [isOpen])

  const choose = useCallback(
    (option: RedoOption) =>
      dispatch((dispatch, getState) => {
        // The rows stay on screen, and clickable, while the sheet slides away, so the second click of a double click arrives after the first has closed the chooser and redone the branch. It redoes nothing more.
        if (!getState().showRedoChooser) return
        dispatch([toggleRedoChooser({ value: false }), redo({ branch: option.branch })])
      }),
    [dispatch],
  )

  // Listen in the capture phase, so that the chooser receives its keys before the app's keyDown handler, which would otherwise execute their commands, e.g. Escape would clear the cursor.
  useEffect(() => {
    if (!isOpen) return

    /** Operates the chooser with the unmodified ↑, ↓, Enter and Escape. Every other key is left to the app and to the thought being edited. */
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
      // a text field, such as the query of the find bar, keeps its own keys
      if (e.target instanceof Element && e.target.closest('input, textarea, select')) return
      // a surface that opened over the chooser takes the keys until it closes
      const isCovered = dispatch((dispatch, getState) => {
        const { showCommandUniverse, showModal, showSidebar } = getState()
        return !!showCommandUniverse || !!showModal || showSidebar
      })
      if (isCovered) return

      if (e.key === 'Escape') {
        close()
      } else if (e.key === 'ArrowDown') {
        setHighlighted(i => (i + 1) % options.length)
      } else if (e.key === 'ArrowUp') {
        setHighlighted(i => (i - 1 + options.length) % options.length)
      } else if (e.key === 'Enter' && options[highlighted]) {
        choose(options[highlighted])
      } else {
        return
      }
      e.stopPropagation()
      e.preventDefault()
    }

    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [isOpen, options, highlighted, close, choose, dispatch])

  const singleThought = options.every(option => option.value !== null && option.others === 0)

  // The visible text of each option that names a thought, without its formatting. Options whose text is the same, such as two ways of formatting one thought, are told apart by the action that made them. An option that names no thought already shows its action as its text.
  const visibleTexts = options.map(option =>
    option.value === null ? null : `${toVisibleText(option.value).trim()}|${option.others}|${option.descendants}`,
  )

  return (
    <>
      {isOpen && <SheetBlur height={blurHeight} />}
      <Sheet
        ref={sheetRef}
        isOpen={isOpen}
        onClose={close}
        onCloseEnd={onCloseEnd}
        detent='content'
        unstyled
        tweenConfig={{
          duration: durations.get('commandCenter') / 1000,
          ease: isOpen ? sheetEasing.open : sheetEasing.close,
        }}
        style={{ zIndex: token('zIndex.commandCenter') }}
        // as in the Command Center: fixes the sheet shifting up on iOS when it opens
        disableScrollLocking
      >
        <SheetFalloff height={height} opacity={opacity} />
        <Sheet.Container
          ref={preventPageScrollRef}
          data-redo-chooser
          // a click on the sheet leaves the caret in the thought, so that the user can go on typing
          onMouseDown={e => e.preventDefault()}
          className={css({
            backgroundColor: 'transparent',
            overflow: 'visible',
            boxShadow: 'none',
            // a long press reaches for an option, so it must not select the text or open the callout
            userSelect: 'none',
            WebkitTouchCallout: 'none',
            // Keeps the thoughts in view above a long list. react-modal-sheet sets its own maxHeight inline with detent='content', after any given in style, so only an important rule overrides it.
            maxHeight: '70%!',
          })}
        >
          {/* Stacks the content and the glow in one cell. Not positioned, so that the light's containing block is the container, which holds the rows that the light is placed on. */}
          <div
            className={css({
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 1fr)',
              gridTemplateRows: 'minmax(0, 1fr)',
              minHeight: 0,
              '& > *': { gridArea: '1 / 1' },
            })}
          >
            {/* before the content, so that the light is behind the text, which stays legible in either theme */}
            <div
              aria-hidden
              className={css({
                pointerEvents: 'none',
                // Fades the light out over the title, so that it does not end in a hard line, and a row scrolled under the title does not light it.
                maskImage: 'linear-gradient(to bottom, transparent 1rem, black 5.5rem)',
              })}
            >
              <AnimatePresence>
                {highlightedContent && options[highlighted] && (
                  <RowGlow
                    key={options[highlighted].branch ?? 'current'}
                    row={highlightedContent}
                    isActive={isOpen}
                    fitRow
                  />
                )}
              </AnimatePresence>
            </div>
            <div className={css({ display: 'flex', flexDirection: 'column', minHeight: 0, zIndex: 1 })}>
              <Sheet.Header {...swipeRightToCancel}>
                <div className={cx(column, css({ paddingTop: '1.333rem', paddingBottom: '0.889rem' }))}>
                  <div
                    id='redo-chooser-title'
                    className={css({
                      color: 'fg',
                      fontWeight: 700,
                      letterSpacing: '-0.011em',
                      opacity: 0.6,
                      fontSize: '1.3em',
                    })}
                  >
                    Redo
                  </div>
                  <div
                    id='redo-chooser-description'
                    className={css({ color: 'fgOverlay50', fontSize: '0.85em', marginTop: '0.25rem' })}
                  >
                    A fork in the road. Choose a path to redo…
                  </div>
                </div>
              </Sheet.Header>
              {/* Only the list scrolls, so the title, and the hints on touch devices, stay in view above and below a list too long for the sheet. */}
              <Sheet.Content className={css({ overflow: 'visible' })}>
                <div
                  role='listbox'
                  aria-labelledby='redo-chooser-title'
                  aria-describedby='redo-chooser-description'
                  {...swipeRightToCancel}
                  className={cx(column, css({ display: 'flex', flexDirection: 'column', gap: '0.25rem' }))}
                >
                  {options.map((option, i) => (
                    <OptionRow
                      key={option.branch ?? 'current'}
                      option={option}
                      singleThought={singleThought}
                      isAmbiguous={
                        visibleTexts[i] !== null &&
                        visibleTexts.indexOf(visibleTexts[i]) !== visibleTexts.lastIndexOf(visibleTexts[i])
                      }
                      isHighlighted={i === highlighted}
                      onHighlight={() => setHighlighted(i)}
                      onChoose={() => choose(option)}
                      setHighlightedContent={setHighlightedContent}
                    />
                  ))}
                </div>
              </Sheet.Content>
              {isTouch ? (
                <div
                  {...swipeRightToCancel}
                  className={cx(
                    column,
                    css({
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '16px',
                      color: 'fgOverlay50',
                      fontSize: '0.8em',
                      paddingInline: '0.85rem',
                      paddingTop: '0.889rem',
                      marginBottom: 'calc(1.333rem + env(safe-area-inset-bottom))',
                    }),
                  )}
                >
                  <FooterHint label='Tap to redo' />
                  <FooterHint label='Cancel'>
                    <GestureDiagram path='r' size={24} color={token('colors.fgOverlay50')} />
                  </FooterHint>
                </div>
              ) : (
                // keeps the last option off the bottom edge of the window
                <div className={css({ flex: 'none', height: '1.333rem' })} />
              )}
            </div>
          </div>
        </Sheet.Container>
      </Sheet>
    </>
  )
}

/** Lists the branches of the redo history at a fork, newest first, so that Redo can restore the one that is chosen. Opened by Redo at a fork (see redoActionCreator). An edge-to-edge sheet that slides up from the bottom of the screen like the Command Center, on every platform. It is not a modal: the editor, the toolbar, keyboard shortcuts and gestures keep working while it is open, and it closes when any of them moves the undo history away from the fork (see undoRedoEnhancer). Operated by keyboard (↑ and ↓ move the highlight, Enter chooses, Escape cancels) and by touch (a tap chooses; dragging it down or a swipe right over it cancels), always without redoing anything on cancel. Its text cannot be selected, since a long press is the user reaching for an option. */
const RedoChooser: FC = () => {
  const isOpen = useSelector(state => state.showRedoChooser)
  const isOpenRef = useRef(isOpen)
  isOpenRef.current = isOpen
  // Stays true after the chooser closes until its sheet has slid away, so that the sheet can animate closed. Nothing else of the chooser runs while it is closed.
  const [isMounted, setIsMounted] = useState(isOpen)
  if (isOpen && !isMounted) setIsMounted(true)

  // the chooser can reopen while its sheet is still sliding away, which keeps the sheet mounted
  const onCloseEnd = useCallback(() => {
    if (!isOpenRef.current) setIsMounted(false)
  }, [])

  return isMounted ? <RedoChooserSheet isOpen={isOpen} onCloseEnd={onCloseEnd} /> : null
}

export default RedoChooser
