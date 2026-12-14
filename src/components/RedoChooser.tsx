import pluralize from 'pluralize'
import { ComponentProps, FC, ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { css } from '../../styled-system/css'
import { token } from '../../styled-system/tokens'
import { redoActionCreator as redo } from '../actions/redo'
import { toggleRedoChooserActionCreator as toggleRedoChooser } from '../actions/toggleRedoChooser'
import { isTouch } from '../browser'
import useBreakpoint from '../hooks/useBreakpoint'
import redoOptions, { RedoOption } from '../selectors/redoOptions'
import durations from '../util/durations'
import ellipsize from '../util/ellipsize'
import fastClick from '../util/fastClick'
import GestureDiagram from './GestureDiagram'
import Kbd from './Kbd'
import RedoIcon from './RedoIcon'
import ScaleFadeTransition from './ScaleFadeTransition'
import CircleButton from './dialog/CircleButton'
import CommandUniverseGlassBackdrop from './dialog/CommandUniverseGlassBackdrop'
import Dialog from './dialog/Dialog'
import DialogFooter from './dialog/DialogFooter'
import DialogGlass from './dialog/DialogGlass'
import DialogHeader from './dialog/DialogHeader'
import XIcon from './icons/XIcon'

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

/** Describes a branch of the redo history in the chooser. When every branch at the fork creates or edits a single thought, e.g. different edits to the same thought, the thought's text alone tells them apart. Otherwise a branch is described by how long ago it was made and an abbreviated summary of what it changes, e.g. 5 minutes ago: "Philosophy" and five descendants. */
const describe = (
  option: RedoOption,
  { singleThought }: { singleThought: boolean },
): { time: string | null; summary: string } => {
  if (singleThought) return { time: null, summary: ellipsize(option.value!, 40) }
  const others = option.others
    ? ` and ${numberWords[option.others] ?? option.others} ${pluralize(option.descendants ? 'descendant' : 'other thought', option.others)}`
    : ''
  const summary = option.value === null ? option.label : `"${ellipsize(option.value, 40)}"${others}`
  return { time: timeAgo(option.createdAt), summary }
}

/** The distance in px that a touch must travel to the right, more than it travels up or down, to be a swipe right. */
const SWIPE_DISTANCE = 40

/** A row of the footer: what a key or gesture does. */
const FooterHint: FC<{ label: string; children: ReactNode }> = ({ label, children }) => (
  <div className={css({ display: 'flex', alignItems: 'center', gap: '4px' })}>
    {children}
    <span className={css({ marginLeft: '6px', fontSize: '0.9em' })}>{label}</span>
  </div>
)

/** One branch in the chooser, laid out like a row of the Command Universe: an icon, the summary as the title, and the time as the description. The highlighted row shows a Redo pill and the Command Universe's selection light, on every platform. */
const OptionRow: FC<{
  option: RedoOption
  singleThought: boolean
  isHighlighted: boolean
  onHighlight: () => void
  onChoose: () => void
}> = ({ option, singleThought, isHighlighted, onHighlight, onChoose }) => {
  const fontSize = useSelector(state => state.fontSize)
  const { time, summary } = describe(option, { singleThought })
  return (
    <div
      // before role, since fastClick gives the element the role of a button
      {...fastClick(e => {
        // keep the caret in the thought on touch devices
        e.preventDefault()
        onChoose()
      })}
      role='option'
      aria-label={time ? `${time}: ${summary}` : summary}
      aria-selected={isHighlighted}
      onMouseEnter={onHighlight}
      className={css({
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        gap: '0.85rem',
        paddingBlock: '0.7rem',
        paddingInline: '1rem',
        cursor: 'pointer',
        outline: 'none',
        // Clips the selection light to the row. Sized for the Command Universe's long list, it would otherwise light up the header and the other rows of a chooser that has only a few.
        borderRadius: '1rem',
        overflow: 'hidden',
      })}
    >
      {/* The selection light of the Command Universe, with the placement tuned there: its brightest part lines up with the row's left edge. Every row has one, faded in only while the row is highlighted, so that the light crossfades from row to row as the highlight moves rather than jumping. On touch devices it marks the newest branch, which Redo would otherwise restore. */}
      <img
        src='/img/dialog/dialog-selection.avif'
        alt=''
        aria-hidden
        draggable={false}
        className={css({
          position: 'absolute',
          top: '50%',
          left: '-3.3rem',
          height: '13.8rem',
          width: 'auto',
          maxWidth: 'none',
          translate: '0 calc(-50% - 0.2rem)',
          pointerEvents: 'none',
          userSelect: 'none',
          mixBlendMode: 'screen',
          maskImage: 'linear-gradient(to right, transparent 0%, black 8%)',
          transition: 'opacity {durations.fast} ease-out',
          // at less than full strength: the chooser is a quick choice, not a place to browse, so it is lit more softly than the Command Universe
          opacity: isHighlighted ? 0.55 : 0,
        })}
      />
      <div
        className={css({
          position: 'relative',
          zIndex: 1,
          flex: 'none',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: '1rem',
          height: '1rem',
        })}
      >
        <RedoIcon size={fontSize} fill={token('colors.fg')} />
      </div>
      <div
        className={css({
          position: 'relative',
          zIndex: 1,
          flex: 1,
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: '0.2rem',
        })}
      >
        <span
          className={css({
            lineHeight: 1.3,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            transition: 'color {durations.fast} ease-out, font-weight {durations.fast} ease-out',
            color: isHighlighted ? 'white' : 'commandUniverseTitleMuted',
            fontSize: '0.85rem',
            fontWeight: isHighlighted ? 600 : 400,
          })}
        >
          {summary}
        </span>
        {time && (
          <span
            className={css({
              lineHeight: 1.3,
              transition: 'color {durations.fast} ease-out',
              color: isHighlighted ? 'white' : 'whiteOverlay40',
              fontSize: '0.75rem',
            })}
          >
            {time}
          </span>
        )}
      </div>
      <span
        aria-hidden
        className={css({
          position: 'relative',
          zIndex: 1,
          flex: 'none',
          paddingInline: '0.6rem',
          paddingBlock: '0.15rem',
          borderRadius: '999px',
          background: 'whiteOverlay6',
          color: 'white',
          fontSize: '0.75rem',
          transition: 'opacity {durations.fast} ease-out',
          opacity: isHighlighted ? 1 : 0,
        })}
      >
        Redo
      </span>
    </div>
  )
}

/** The chooser for one opening, inside the shared fade and scale of ScaleFadeTransition. */
const RedoChooserDialog: FC<{ animation: ComponentProps<typeof Dialog>['animation'] }> = ({ animation }) => {
  const dispatch = useDispatch()
  const options = useSelector(redoOptions)
  const fontSize = useSelector(state => state.fontSize)
  const [highlighted, setHighlighted] = useState(0)
  const isDesktop = useBreakpoint('lg')
  const nodeRef = useRef<HTMLDivElement>(null)
  const [positioner, setPositioner] = useState<HTMLDivElement | null>(null)
  const swipeStart = useRef<{ x: number; y: number } | null>(null)

  // keep the highlight on a row if a branch disappears while the chooser is open
  useEffect(() => {
    setHighlighted(i => Math.min(i, Math.max(options.length - 1, 0)))
  }, [options.length])

  const close = useCallback(() => dispatch(toggleRedoChooser({ value: false })), [dispatch])

  const choose = useCallback(
    (option: RedoOption) => dispatch([toggleRedoChooser({ value: false }), redo({ branch: option.branch })]),
    [dispatch],
  )

  // Listen in the capture phase, so that the chooser receives the keys before the app's keyDown handler, which would otherwise execute their commands, e.g. Escape would clear the cursor. Keys that would type into the thought are prevented as well.
  useEffect(() => {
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
  }, [options, highlighted, close, choose])

  const singleThought = options.every(option => option.value !== null && option.others === 0)

  // The key caps' size in px, as in the footer of the Command Universe: 21px at the default font size, growing with the user's font size.
  const keySize = (21 * fontSize) / 16

  return (
    <Dialog
      centered
      animation={animation}
      onClose={close}
      nodeRef={nodeRef}
      backdrop={isDesktop ? <CommandUniverseGlassBackdrop positioner={positioner} animation={animation} /> : null}
    >
      <div
        ref={setPositioner}
        // A swipe right over the glass cancels, like the gesture of Cursor Back, which is the gesture counterpart of Escape. A touch outside the glass already closes the dialog.
        onTouchStart={e => {
          swipeStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
        }}
        onTouchEnd={e => {
          const start = swipeStart.current
          swipeStart.current = null
          if (!start) return
          const dx = e.changedTouches[0].clientX - start.x
          const dy = Math.abs(e.changedTouches[0].clientY - start.y)
          if (dx > SWIPE_DISTANCE && dx > dy) close()
        }}
        className={css({
          position: 'relative',
          width: '100%',
          containerType: 'inline-size',
          // Stacks the glass in one cell, as in the Command Universe. The Command Universe's room and top lights are left out, so that the chooser is lit more softly.
          display: 'grid',
          '& > *': { gridArea: '1 / 1' },
        })}
      >
        <DialogGlass opacity={isDesktop ? animation.opacity : undefined}>
          <DialogHeader>
            <h2
              id='redo-chooser-title'
              className={css({
                flex: 1,
                fontWeight: '400',
                color: 'fg',
                borderBottom: 'none',
                fontSize: '1.25rem',
                margin: 0,
                paddingInline: '0.5rem',
              })}
            >
              Redo
            </h2>
            <CircleButton ariaLabel='Close' onClick={close}>
              <XIcon size={24} fill={token('colors.dialogHeaderButtonIcon')} />
            </CircleButton>
          </DialogHeader>
          <div
            role='listbox'
            aria-labelledby='redo-chooser-title'
            className={css({
              display: 'flex',
              flexDirection: 'column',
              paddingInline: '0.5rem',
              paddingBottom: '0.75rem',
            })}
          >
            {options.map((option, i) => (
              <OptionRow
                key={option.branch ?? 'current'}
                option={option}
                singleThought={singleThought}
                isHighlighted={i === highlighted}
                onHighlight={() => setHighlighted(i)}
                onChoose={() => choose(option)}
              />
            ))}
          </div>
        </DialogGlass>
      </div>
      <DialogFooter opacity={animation.opacity}>
        <div
          className={css({
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            color: 'fgOverlay50',
            paddingTop: '0.75rem',
            paddingInline: '1.9rem',
            fontSize: '0.85rem',
            fontFamily: 'radioCanada',
          })}
        >
          {isTouch ? (
            <>
              <FooterHint label='Tap to redo'>{null}</FooterHint>
              <FooterHint label='Cancel'>
                <GestureDiagram path='r' size={keySize * 1.4} color={token('colors.fgOverlay50')} />
              </FooterHint>
            </>
          ) : (
            <>
              <FooterHint label='Navigate'>
                <Kbd size={keySize}>↑</Kbd>
                <Kbd size={keySize}>↓</Kbd>
              </FooterHint>
              <div className={css({ display: 'flex', alignItems: 'center', gap: '16px' })}>
                <FooterHint label='Redo'>
                  <Kbd size={keySize}>↵</Kbd>
                </FooterHint>
                <FooterHint label='Cancel'>
                  <Kbd size={keySize} isText>
                    Esc
                  </Kbd>
                </FooterHint>
              </div>
            </>
          )}
        </div>
      </DialogFooter>
    </Dialog>
  )
}

/** Lists the branches of the redo history at a fork, newest first, so that Redo can restore the one that is chosen. Opened by Redo at a fork (see redoActionCreator). Built from the parts of the Command Universe, so it looks like it on every platform, each in the Command Universe's own presentation for that size. Operated by keyboard on desktop (↑ and ↓ move the highlight, Enter chooses, Escape cancels) and by touch on mobile (a tap chooses, and a swipe right or a tap outside cancels), always without redoing anything on cancel. */
const RedoChooser: FC = () => {
  const isOpen = useSelector(state => state.showRedoChooser)
  const isDesktop = useBreakpoint('lg')
  return (
    <ScaleFadeTransition in={isOpen} duration={durations.get(isDesktop ? 'fast' : 'medium') / 1000}>
      {({ opacity, scale }) => <RedoChooserDialog animation={{ opacity, scale }} />}
    </ScaleFadeTransition>
  )
}

export default RedoChooser
