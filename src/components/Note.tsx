import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ContentEditableModule, { ContentEditableEvent } from 'react-contenteditable'
import { useDispatch, useSelector } from 'react-redux'
import { css, cx } from '../../styled-system/css'
import { textNoteRecipe } from '../../styled-system/recipes'
import Path from '../@types/Path'
import SimplePath from '../@types/SimplePath'
import { editNotePathActionCreator as editNotePath } from '../actions/editNotePath'
import { editThoughtActionCreator as editThought } from '../actions/editThought'
import { keyboardOpenActionCreator as keyboardOpen } from '../actions/keyboardOpen'
import { setCursorActionCreator as setCursor } from '../actions/setCursor'
import { setDescendantActionCreator as setDescendant } from '../actions/setDescendant'
import { isTouch } from '../browser'
import { LongPressState } from '../constants'
import preventAutoscroll, { preventAutoscrollEnd } from '../device/preventAutoscroll'
import * as selection from '../device/selection'
import useFreshCallback from '../hooks/useFreshCallback'
import usePrevious from '../hooks/usePrevious'
import findDescendant from '../selectors/findDescendant'
import { firstVisibleChild, getChildrenSorted } from '../selectors/getChildren'
import getThoughtById from '../selectors/getThoughtById'
import hasMulticursorSelector from '../selectors/hasMulticursor'
import noteCursorPath from '../selectors/noteCursorPath'
import noteOwner from '../selectors/noteOwner'
import noteThought from '../selectors/noteThought'
import noteValue from '../selectors/noteValue'
import resolveNoteKey from '../selectors/resolveNoteKey'
import resolveNotePath from '../selectors/resolveNotePath'
import store from '../stores/app'
import editableSyncStore from '../stores/editableSyncStore'
import appendToPath from '../util/appendToPath'
import applyOuterTags from '../util/applyOuterTags'
import equalPath from '../util/equalPath'
import getCommandState from '../util/getCommandState'
import hashPath from '../util/hashPath'
import head from '../util/head'
import isCommandKey from '../util/isCommandKey'
import strip from '../util/strip'
import trimHtml from '../util/trimHtml'
import useCaretRestore from './Editable/useCaretRestore'
import useNoteKeyDown from './Editable/useNoteKeyDown'
import useOnCut from './Editable/useOnCut'
import FauxCaret from './FauxCaret'

// react-contenteditable is CommonJS that sets __esModule. Because em's package.json has "type": "module", Vite resolves
// its default import to module.exports rather than module.exports.default, while Vitest unwraps it to the component.
// See https://vite.dev/guide/migration#consistent-commonjs-interop.
const ContentEditable =
  (ContentEditableModule as unknown as { default?: typeof ContentEditableModule }).default ?? ContentEditableModule

/** Renders an editable note that modifies the content of the hidden =note attribute. */
const Note = React.memo(
  ({
    disabled,
    path,
  }: {
    /** Disables interaction with the note. Used when the note is hidden by autofocus but remains in th DOM. */
    disabled?: boolean
    path: Path
  }) => {
    const dispatch = useDispatch()
    const noteRef: { current: HTMLElement | null } = useRef(null)
    const fontSize = useSelector(state => state.fontSize)
    const generating = useSelector(state => !!getThoughtById(state, head(path))?.generating)
    // The cursor of a path-based or inherited note is the =note it is read from (see noteCursorPath).
    const hasFocus = useSelector(state => {
      const owner = noteOwner(state, state.cursor)
      return !!owner && equalPath(owner, path)
    })
    const hasMulticursor = useSelector(hasMulticursorSelector)
    const [justPasted, setJustPasted] = useState(false)
    // A draft preserves the user's comma spacing while typing. A forced editor refresh (e.g. undo/redo)
    // invalidates it in the same render, before the caret effect runs, so it cannot mask the restored value.
    const [noteDraft, setNoteDraft] = useState<{ value: string; editableNonce: number } | null>(null)

    /** Gets the value of the note. Returns null if no note exists. */
    const note = useSelector(state => noteValue(state, path))
    // The value at the previous render, so that the caret effect can tell whether a forced render replaced the note.
    const previousNote = usePrevious(note)
    // A literal note is rendered as a thought of its own, right after this thought (see linearizeTree), so this
    // component only renders path-based notes and notes inherited from =children/=note (#5491).
    const isLiteralNote = useSelector(state => {
      const noteId = findDescendant(state, head(path), '=note')
      const noteText = noteId ? firstVisibleChild(state, noteId) : undefined
      return !!noteText && !!noteOwner(state, appendToPath(appendToPath(path, noteId!), noteText.id))
    })
    const editableNonce = useSelector(state => state.editableNonce)
    const dragInProgress = useSelector(state => state.longPress === LongPressState.DragInProgress)
    const wasDragInProgress = usePrevious(dragInProgress)

    // Formatting applied to the note while it was empty is held on the note's thought until the user types (#3910).
    // Style the placeholder with it so that the empty note previews the formatting its text will take.
    // Only the colors preview. react-contenteditable re-renders only when one of the props it watches changes, and
    // `style` is one while `data-*` is not, so the color reaches the DOM but the data-placeholder-* attributes that
    // drive bold/italic/underline/strikethrough/code never do. Moving Note onto the app's own ContentEditable, which
    // spreads props without that gate, fixes it and is out of scope here.
    const pendingFormat = useSelector(state => noteThought(state, path)?.pendingFormat)
    const placeholderCommandState = useMemo(
      () => (pendingFormat ? getCommandState(pendingFormat) : null),
      [pendingFormat],
    )
    const placeholderForeColor =
      typeof placeholderCommandState?.foreColor === 'string' ? placeholderCommandState.foreColor : undefined
    const placeholderBackColor =
      typeof placeholderCommandState?.backColor === 'string' ? placeholderCommandState.backColor : undefined

    // A note is short enough that the trackpad's hit test lands outside it from the moment the space bar is
    // pressed, so the caret escapes without any drag at all. It only escapes from the end, where the note abuts
    // the parent thought, so that is where it belongs when restored. (#3276)
    useCaretRestore({ editableRef: noteRef, enabled: !!hasFocus, end: true })

    /** Focus Handling with useFreshCallback. */
    const onFocus = useFreshCallback(() => {
      preventAutoscrollEnd(noteRef.current)
      const state = store.getState()
      const targetPath = resolveNotePath(state, path)
      const { noteId } = resolveNoteKey(state, head(path))
      if (targetPath && !noteId) {
        setNoteDraft({ value: noteValue(state, path) ?? '', editableNonce: state.editableNonce })
      }
      // Bail if state already has the caret in this note. Then the focus did not come from the user: it came from the
      // effect below placing the caret, which focuses the note as a side effect. There is no cursor to move, and the
      // undo enhancer would record setCursor as a fresh navigation action, discarding the redo stack the moment an undo
      // restores a note caret, so the note edit that was just undone would have no redo step.
      if (hasFocus) return
      const noteCursor = noteCursorPath(state, path)
      if (!noteCursor) return
      dispatch(
        setCursor({
          path: noteCursor,
          cursorHistoryClear: true,
          isKeyboardOpen: true,
          offset: noteRef.current ? selection.offsetFromNode(noteRef.current) : null,
        }),
      )
    }, [dispatch, path])

    // Place the caret in the note at cursorOffset when state gives the note the caret (the Note command, undo, redo) or
    // replaces its value while it has the caret (undo, redo, formatting), since either way the browser has no caret in
    // the note to keep. A forced render that leaves the note unchanged, such as Generate Emoji, must not move the caret:
    // cursorOffset is not updated as the caret moves, so it may be stale. cursorOffset is read from the store rather than
    // subscribed to, so that recording it with each edit does not re-place the caret while typing.
    // A drag that starts while the note has the caret does not leave the note, so the caret also returns to it when the
    // drag ends, as useEditMode returns it to a thought.
    useEffect(() => {
      if (!hasFocus || !noteRef.current || dragInProgress) return
      const { cursorOffset, isKeyboardOpen } = store.getState()
      if (cursorOffset === null) return
      // On touch, placing the caret opens the keyboard, and a drag ending is no request to edit, so as useEditMode does
      // for a thought, the caret returns after a drag only while the keyboard is open.
      if (wasDragInProgress && isTouch && !isKeyboardOpen) return
      if (document.activeElement === noteRef.current && note === previousNote) return
      selection.set(noteRef.current, { offset: cursorOffset })
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [editableNonce, hasFocus, dragInProgress])

    // Clear the note caret when multiselection starts so the keyboard closes (#6413).
    // Chromium retains the range after blur alone, so Copy would restore it and refocus the note.
    useEffect(() => {
      if (hasMulticursor && noteRef.current && noteRef.current === document.activeElement) {
        selection.clear()
      }
    }, [hasMulticursor])

    const onKeyDown = useNoteKeyDown(path)

    /** Updates the =note attribute when the note text is edited. */
    const onChange = useCallback(
      (e: ContentEditableEvent) => {
        if (editableSyncStore.getState().suppressChange) return

        // calculate pathToContext onChange not in render for performance
        const value = justPasted
          ? // if just pasted, strip all HTML from value
            (setJustPasted(false), strip(e.target.value))
          : // Mobile Safari inserts <br> when all text is deleted
            // Strip <br> from beginning and end of text
            e.target.value.replace(/^<br>|<br>$/gi, '')

        const cursorOffset = noteRef.current ? selection.offsetFromNode(noteRef.current) : null

        // update the referenced thought directly if it exists
        dispatch((dispatch, getState) => {
          const state = getState()

          const resolvedTargetPath = resolveNotePath(state, path)
          const targetPath = resolvedTargetPath ?? path
          const { noteId } = resolveNoteKey(state, head(path))

          if (!noteId && resolvedTargetPath) {
            const values = value.split(',').map(value => value.trim())

            setNoteDraft({ value, editableNonce: state.editableNonce })
            dispatch(
              editNotePath({
                cursorOffset: cursorOffset ?? undefined,
                path: targetPath,
                values,
                undoLabel: 'Edit Note',
              }),
            )
            return
          }

          const noteThoughtValue = firstVisibleChild(state, head(targetPath))

          if (noteThoughtValue) {
            // The formatting held while the note was empty is transferred onto the first text typed into it (#3910).
            // editThought drops the held copy, and force re-renders the note with the tags in place so that the browser
            // carries them through the rest of the typing.
            const wrappedValue =
              noteThoughtValue.pendingFormat && noteThoughtValue.value.length === 0 && value.length > 0
                ? applyOuterTags(value, noteThoughtValue.pendingFormat)
                : value

            dispatch(
              editThought({
                path: appendToPath(targetPath, noteThoughtValue.id) as SimplePath,
                oldValue: noteThoughtValue.value,
                newValue: wrappedValue,
                cursorOffset: cursorOffset ?? undefined,
                force: wrappedValue !== value,
                undoLabel: 'Edit Note',
              }),
            )
          } else {
            dispatch(
              setDescendant({
                path: targetPath,
                values: [value],
                undoLabel: 'Edit Note',
              }),
            )
          }
        })
      },
      [dispatch, path, justPasted],
    )

    /** Trims the saved note and updates focus and keyboard state when editing ends. */
    const onBlur = useFreshCallback(
      (e: React.FocusEvent) => {
        if (editableSyncStore.getState().suppressBlurSync || editableSyncStore.getState().suppressChange) return

        // Input saves synchronously. Trim fresh state rather than replaying the DOM, which may be stale after a
        // command or undo. Only update an existing note so blur cannot recreate one that was just deleted.
        dispatch((dispatch, getState) => {
          const state = getState()
          const targetPath = resolveNotePath(state, path)
          if (!targetPath) return

          const { noteId } = resolveNoteKey(state, head(path))
          if (noteId) {
            const thought = firstVisibleChild(state, head(targetPath))
            if (!thought) return
            const value = trimHtml(thought.value)
            if (value !== thought.value) {
              dispatch(
                editThought({
                  path: appendToPath(targetPath, thought.id) as SimplePath,
                  oldValue: thought.value,
                  newValue: value,
                  undoLabel: 'Edit Note',
                }),
              )
            }
          } else {
            const children = getChildrenSorted(state, head(targetPath))
            const values = children.map(child => trimHtml(child.value))
            if (values.some((value, index) => value !== children[index].value)) {
              dispatch(editNotePath({ path: targetPath, values, undoLabel: 'Edit Note' }))
            }
          }
        })
        setNoteDraft(null)
        if (isTouch && !selection.isThought()) {
          dispatch(keyboardOpen({ value: false }))
        }
      },
      [dispatch, path],
    )

    const onMouseDown = useCallback(
      (e: React.MouseEvent) => {
        // Cmd/Ctrl + Click and Shift + Click select the thought the note belongs to (see handleMultiselect in Thought), so
        // the note is not focused, which would set the cursor in it and end the multiselection (#6501).
        if (e.shiftKey || isCommandKey(e)) {
          e.preventDefault()
          return
        }
        preventAutoscroll(noteRef.current)
      },
      [noteRef],
    )

    /** Records where a click inside the note put the caret, as a click in a thought does, so that state can return the caret there (e.g. after a drag). A click that focuses the note is recorded by onFocus. */
    const onClick = useFreshCallback(() => {
      if (!hasFocus || !noteRef.current) return
      const offset = selection.offsetFromNode(noteRef.current)
      const state = store.getState()
      if (offset === null || offset === state.cursorOffset) return
      const noteCursor = noteCursorPath(state, path)
      if (!noteCursor) return
      dispatch(setCursor({ path: noteCursor, offset }))
    }, [dispatch, path])

    const onCopy = useCallback((e: React.ClipboardEvent) => {
      const html = selection.html()
      const text = selection.text()

      if (!html || !text) return

      e.clipboardData.setData('text/html', html)
      e.clipboardData.setData('text/plain', text)
      e.clipboardData.setData('text/em', 'true')
      e.preventDefault()
    }, [])

    const onCut = useOnCut()

    if (note === null || isLiteralNote) return null

    return (
      <div
        aria-label='note'
        data-generating-note={generating || undefined}
        className={cx(
          textNoteRecipe(),
          css({
            fontSize: 'sm',
            lineHeight: 1.25,
            // negative margin to compensate for line-height. See .thought-container
            marginTop: -3,
            position: 'relative',
            marginBottom: '2px',
            padding: '0 0 4px 0',
          }),
        )}
        style={{
          // offset editable's margin-left, which is dynamically set based on font size
          marginLeft: fontSize - 14,
        }}
      >
        <span className={css({ fontSize: '1.2em', position: 'absolute', margin: '-0.175em 0 0 0.0875em' })}>
          <FauxCaret caretType='noteStart' />
        </span>
        {/* The editing host is a block in an inline-block wrapper, like a thought's, rather than an inline-block
            itself. Chrome maps a dragged caret or selection that leaves an atomic inline box to a position outside
            it, in the non-editable wrapper, so the caret handle dragged beside the note lost the selection, which
            dismissed the keyboard on Android, and could not reattach. A block editing host clamps it to its own
            text instead. (#6393) */}
        <span className={css({ display: 'inline-block' })}>
          <ContentEditable
            html={(noteDraft?.editableNonce === editableNonce ? noteDraft.value : note) ?? ''}
            innerRef={noteRef as React.RefObject<HTMLElement>}
            aria-label='note-editable'
            data-testid={'note-' + hashPath(path)}
            data-thought-id={head(path)}
            placeholder='Enter a note'
            data-placeholder-bold={placeholderCommandState?.bold || undefined}
            data-placeholder-code={placeholderCommandState?.code || undefined}
            data-placeholder-italic={placeholderCommandState?.italic || undefined}
            data-placeholder-strikethrough={placeholderCommandState?.strikethrough || undefined}
            data-placeholder-underline={placeholderCommandState?.underline || undefined}
            style={{
              ...(placeholderForeColor ? { '--placeholder-color': placeholderForeColor } : null),
              ...(placeholderBackColor ? { '--placeholder-background-color': placeholderBackColor } : null),
              ...(placeholderForeColor || placeholderBackColor ? { '--placeholder-opacity': 0.5 } : null),
            }}
            className={css({
              display: 'block',
              padding: '0 1em 0 0.333em',
              // Match thoughts so the browser keeps typed spaces as whitespace that trimHtml can trim.
              whiteSpace: 'pre-wrap',
            })}
            // For some reason, pointerEvents: 'none' on ContentEditable or its parent does prevent onFocus.
            // This is strange, as it seems to prevent onFocus in Subthought.tsx.
            disabled={disabled}
            // Prevent drag-and-drop of text selection between thoughts and notes. This also disables dragging
            // text within the note, which was previously possible on mobile but not desktop. This may be addressed
            // on both platforms by https://github.com/cybersemics/em/issues/3739.
            onDrop={isTouch ? (e: React.DragEvent) => e.preventDefault() : undefined}
            onKeyDown={onKeyDown}
            onChange={onChange}
            // Text copied from a note and pasted on a thought should not bring along the note's default color and italicization. (#3779)
            onCopy={onCopy}
            onCut={onCut}
            onPaste={(e: React.ClipboardEvent) => {
              // mobile Safari copies URLs as 'text/uri-list' when the share button is used
              const text = e.clipboardData.getData('text/plain') || e.clipboardData.getData('text/uri-list')

              // Pasting from mobile copy (e.g. Choose "Share" in Twitter and select "Copy") can result in a blank clipboard
              // that the browser still pastes, so fall back to the default paste and strip the HTML it inserts in onChange.
              // See: https://github.com/cybersemics/em/issues/286
              if (!text) {
                setJustPasted(true)
                return
              }

              // Insert the plain text rather than letting the browser paste HTML. WebKit wraps pasted text in a span with
              // inline styles and a trailing newline, and stripping them in onChange leaves a value that no longer matches
              // the DOM, so the note re-renders and the caret jumps to the end on iOS and is dropped on Android (#3828).
              // insertText leaves the caret after the pasted text and the DOM in sync with the value.
              e.preventDefault()
              document.execCommand('insertText', false, text)
            }}
            onBlur={onBlur}
            onClick={onClick}
            onFocus={onFocus}
            onMouseDown={onMouseDown}
            role='button'
          />
        </span>
        <span className={css({ fontSize: '1.1em', position: 'absolute', margin: '-0.15em 0 0 -1.175em' })}>
          <FauxCaret caretType='noteEnd' />
        </span>
      </div>
    )
  },
)

Note.displayName = 'Note'

export default Note
