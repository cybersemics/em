import pluralize from 'pluralize'
import { FC, ReactNode, TouchEvent as ReactTouchEvent, useCallback, useEffect, useRef, useState } from 'react'
import { Sheet } from 'react-modal-sheet'
import { useDispatch, useSelector } from 'react-redux'
import { css } from '../../styled-system/css'
import { token } from '../../styled-system/tokens'
import { redoActionCreator as redo } from '../actions/redo'
import { toggleRedoChooserActionCreator as toggleRedoChooser } from '../actions/toggleRedoChooser'
import { isTouch } from '../browser'
import { EMPTY_THOUGHT_PLACEHOLDER } from '../constants'
import redoOptions, { RedoOption } from '../selectors/redoOptions'
import durations from '../util/durations'
import fastClick from '../util/fastClick'
import sheetEasing from '../util/sheetEasing'
import toVisibleText from '../util/toVisibleText'
import GestureDiagram from './GestureDiagram'
import Kbd from './Kbd'
import RedoIcon from './RedoIcon'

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

/** A hint below the options: what a key or gesture does. */
const FooterHint: FC<{ label: string; children?: ReactNode }> = ({ label, children }) => (
  <div className={css({ display: 'flex', alignItems: 'center', gap: '4px' })}>
    {children}
    <span className={css({ marginLeft: children ? '6px' : 0 })}>{label}</span>
  </div>
)

/** One branch in the chooser: the summary, with the top-most thought's formatting as in the editor, and how long ago the branch was made. The highlighted row, which Enter chooses, is lit with a translucent foreground, which shows against the sheet in either theme. */
const OptionRow: FC<{
  option: RedoOption
  singleThought: boolean
  isAmbiguous: boolean
  isHighlighted: boolean
  onHighlight: () => void
  onChoose: () => void
}> = ({ option, singleThought, isAmbiguous, isHighlighted, onHighlight, onChoose }) => {
  const fontSize = useSelector(state => state.fontSize)
  const description = describe(option, { singleThought, isAmbiguous })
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
      role='option'
      aria-label={describeText(description, { singleThought })}
      aria-selected={isHighlighted}
      onMouseEnter={onHighlight}
      className={css({
        display: 'flex',
        alignItems: 'center',
        gap: '0.75rem',
        paddingBlock: '0.65rem',
        paddingInline: '0.85rem',
        borderRadius: '12px',
        cursor: 'pointer',
        outline: 'none',
        transition: 'background {durations.fast} ease-out',
        background: isHighlighted ? 'fgOverlay10' : 'transparent',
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
  )
}

/** Lists the branches of the redo history at a fork, newest first, so that Redo can restore the one that is chosen. Opened by Redo at a fork (see redoActionCreator). An edge-to-edge sheet that slides up from the bottom of the screen like the Command Center, on every platform. Operated by keyboard (↑ and ↓ move the highlight, Enter chooses, Escape cancels) and by touch (a tap chooses; Cancel, a tap above the sheet, dragging it down or a swipe right cancels), always without redoing anything on cancel. Its text cannot be selected, since a long press is the user reaching for an option. */
const RedoChooser: FC = () => {
  const dispatch = useDispatch()
  const isOpen = useSelector(state => state.showRedoChooser)
  const currentOptions = useSelector(redoOptions)
  const [highlighted, setHighlighted] = useState(0)
  const swipeStart = useRef<{ x: number; y: number } | null>(null)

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

  /** A swipe right cancels, like the gesture of Cursor Back, which is the gesture counterpart of Escape. Given to the sheet and to the backdrop above it, so the swipe can be drawn anywhere on the screen. */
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
    (option: RedoOption) => dispatch([toggleRedoChooser({ value: false }), redo({ branch: option.branch })]),
    [dispatch],
  )

  // Listen in the capture phase, so that the chooser receives the keys before the app's keyDown handler, which would otherwise execute their commands, e.g. Escape would clear the cursor. Keys that would type into the thought are prevented as well.
  useEffect(() => {
    if (!isOpen) return

    /** Operates the chooser by keyboard and keeps every key from the rest of the app while it is open. */
    const onKeyDown = (e: KeyboardEvent) => {
      e.stopPropagation()
      const isPrintable = e.key.length === 1 && !e.metaKey && !e.ctrlKey
      if (isPrintable || ['Escape', 'ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) e.preventDefault()

      if (e.key === 'Escape') {
        close()
      } else if (e.key === 'ArrowDown') {
        setHighlighted(i => (i + 1) % options.length)
      } else if (e.key === 'ArrowUp') {
        setHighlighted(i => (i - 1 + options.length) % options.length)
      } else if (e.key === 'Enter' && options[highlighted]) {
        choose(options[highlighted])
      }
    }

    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [isOpen, options, highlighted, close, choose])

  const singleThought = options.every(option => option.value !== null && option.others === 0)

  // The visible text of each option that names a thought, without its formatting. Options whose text is the same, such as two ways of formatting one thought, are told apart by the action that made them. An option that names no thought already shows its action as its text.
  const visibleTexts = options.map(option =>
    option.value === null ? null : `${toVisibleText(option.value).trim()}|${option.others}|${option.descendants}`,
  )

  return (
    <Sheet
      isOpen={isOpen}
      onClose={close}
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
      <Sheet.Backdrop
        // a swipe right is drawn over the thoughts as much as over the sheet, and the backdrop covers the thoughts
        {...swipeRightToCancel}
        // Transparent, so the thoughts stay in view above the sheet as they do above the Command Center. A tap on it cancels.
        onClick={close}
        // it is rendered as a button, so the browser's button styles are cleared
        className={css({ all: 'unset', position: 'fixed', inset: 0 })}
      />
      <Sheet.Container
        className={css({
          backgroundColor: 'transparent',
          overflow: 'visible',
          boxShadow: 'none',
          // a long press reaches for an option, so it must not select the text or open the callout
          userSelect: 'none',
          WebkitTouchCallout: 'none',
        })}
        // react-modal-sheet's own zIndex keeps the container above the backdrop, so only the area above the sheet cancels
        style={{ maxHeight: '70%' }}
      >
        <div
          // Falloff, as in the Command Center: softly cuts off the content behind the sheet by fading to the background color.
          className={css({
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',

            background: 'linear-gradient(180deg, {colors.bgTransparent} 0%, {colors.bg} 2.5rem)',
          })}
        />
        <Sheet.Content className={css({ overflow: 'visible' })}>
          <div
            {...swipeRightToCancel}
            className={css({
              position: 'relative',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.889rem',
              // as wide as the Command Center's content on a phone, and kept to a readable width on a wide window
              width: 'calc(100% - 2.666rem)',
              maxWidth: '36rem',
              marginInline: 'auto',
              marginBottom: 'calc(1.333rem + env(safe-area-inset-bottom))',
              paddingTop: '1.333rem',
            })}
          >
            <div className={css({ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between' })}>
              <span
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
              </span>
              <button
                {...fastClick(close)}
                className={css({
                  all: 'unset',
                  fontSize: '0.85em',
                  fontWeight: 500,
                  letterSpacing: '-0.011em',
                  color: 'fg',
                  opacity: 0.5,
                  borderRadius: 46,
                  cursor: 'pointer',
                  padding: '8px 16px',
                  background: 'commandCenterDoneButton',
                })}
              >
                Cancel
              </button>
            </div>
            <div
              role='listbox'
              aria-labelledby='redo-chooser-title'
              className={css({ display: 'flex', flexDirection: 'column', gap: '0.25rem' })}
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
                />
              ))}
            </div>
            <div
              className={css({
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '16px',
                color: 'fgOverlay50',
                fontSize: '0.8em',
                paddingInline: '0.85rem',
              })}
            >
              {isTouch ? (
                <>
                  <FooterHint label='Tap to redo' />
                  <FooterHint label='Cancel'>
                    <GestureDiagram path='r' size={24} color={token('colors.fgOverlay50')} />
                  </FooterHint>
                </>
              ) : (
                <>
                  <FooterHint label='Navigate'>
                    <Kbd size={21}>↑</Kbd>
                    <Kbd size={21}>↓</Kbd>
                  </FooterHint>
                  <div className={css({ display: 'flex', alignItems: 'center', gap: '16px' })}>
                    <FooterHint label='Redo'>
                      <Kbd size={21}>↵</Kbd>
                    </FooterHint>
                    <FooterHint label='Cancel'>
                      <Kbd size={21} isText>
                        Esc
                      </Kbd>
                    </FooterHint>
                  </div>
                </>
              )}
            </div>
          </div>
        </Sheet.Content>
      </Sheet.Container>
    </Sheet>
  )
}

export default RedoChooser
