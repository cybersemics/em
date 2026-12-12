import { Keyboard } from '@capacitor/keyboard'
import ClipboardJS from 'clipboard'
import _ from 'lodash'
import React, {
  FC,
  PropsWithChildren,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { css, cx } from '../../../styled-system/css'
import { extendTapRecipe } from '../../../styled-system/recipes'
import ExportOption from '../../@types/ExportOption'
import SimplePath from '../../@types/SimplePath'
import State from '../../@types/State'
import Thought from '../../@types/Thought'
import ThoughtId from '../../@types/ThoughtId'
import { alertActionCreator as alert } from '../../actions/alert'
import { closeModalActionCreator as closeModal } from '../../actions/closeModal'
import { errorActionCreator as error } from '../../actions/error'
import { isIOS, isTouch } from '../../browser'
import replicateTree from '../../data-providers/data-helpers/replicateTree'
import { thoughtspaceRuntime } from '../../data-providers/thoughtspace'
import download from '../../device/download'
import * as selection from '../../device/selection'
import share from '../../device/share'
import useOnClickOutside from '../../hooks/useOnClickOutside'
import documentSort from '../../selectors/documentSort'
import exportContext, { exportFilter } from '../../selectors/exportContext'
import { getChildrenRanked } from '../../selectors/getChildren'
import getDescendantThoughtIds from '../../selectors/getDescendantThoughtIds'
import getRootPath from '../../selectors/getRootPath'
import hasMulticursor from '../../selectors/hasMulticursor'
import simplifyPath from '../../selectors/simplifyPath'
import theme from '../../selectors/theme'
import composeAlert from '../../util/composeAlert'
import ellipsize from '../../util/ellipsize'
import equalPath from '../../util/equalPath'
import exportPhrase from '../../util/exportPhrase'
import fastClick from '../../util/fastClick'
import head from '../../util/head'
import headValue from '../../util/headValue'
import initialState from '../../util/initialState'
import isAbsolute from '../../util/isAbsolute'
import isCommandKey from '../../util/isCommandKey'
import isRoot from '../../util/isRoot'
import removeHome from '../../util/removeHome'
import throttleConcat from '../../util/throttleConcat'
import timestamp from '../../util/timestamp'
import trimBullet from '../../util/trimBullet'
import Checkbox from './../Checkbox'
import ChevronImg from './../ChevronImg'
import Dropdown from './../Dropdown'
import LoadingEllipsis from './../LoadingEllipsis'
import ModalComponent from './ModalComponent'

/******************************************************************************
 * Types
 *****************************************************************************/

interface AdvancedSetting {
  id: string
  onChange: () => void
  checked: boolean
  title: string
  description: string
  disabled?: boolean
  /** Child settings are indented. */
  child?: boolean
  /** Parent settings have less margin-bottom. */
  parent?: boolean
}

interface ExportThoughtsPhraseOptions {
  ids: ThoughtId | ThoughtId[]
  excludeArchived: boolean
  excludeMeta: boolean
  /** The final number of descendants. */
  numDescendantsFinal: number | null
  title: string
}

interface ExportDropdownProps {
  selected: ExportOption
  onSelect?: (option: ExportOption) => void
}

/******************************************************************************
 * Constants
 *****************************************************************************/

const exportOptions: ExportOption[] = [
  { type: 'text/plain', label: 'Plain Text', extension: 'txt' },
  { type: 'text/html', label: 'HTML', extension: 'html' },
  { type: 'application/json', label: 'JSON Snapshot', extension: 'json' },
]

/******************************************************************************
 * Contexts
 *****************************************************************************/

const PullStatusContext = createContext<boolean>(false)
PullStatusContext.displayName = 'PullStatusContext'

/** Use the pulling status of export. */
const usePullStatus = () => useContext(PullStatusContext)

const ExportingThoughtsContext = createContext<Thought[]>([])
ExportingThoughtsContext.displayName = 'ExportingThoughtsContext'

/** A hook that returns a list of all exported thoughts updated in real-time. Used to calculate numDesendants with different settings without having to re-traverse all descendants. */
const useExportingThoughts = () => useContext(ExportingThoughtsContext)

const ExportedStateContext = createContext<State | null>(null)
ExportedStateContext.displayName = 'ExportedStateContext'

/** Use the exported state. */
const useExportedState = () => useContext(ExportedStateContext)

/******************************************************************************
 * Context Providers
 *****************************************************************************/

/**
 * Context to handle pull status and number of descendants.
 */
const PullProvider: FC<PropsWithChildren<{ simplePaths: SimplePath[] }>> = ({ children, simplePaths }) => {
  const isMounted = useRef(false)
  const [isPulling, setIsPulling] = useState<boolean>(true)
  const [exportedState, setExportedState] = useState<State | null>(null)
  // list of thoughts as they are exported to provide accurate numDescendants count in real-time (throttled)
  const [exportingThoughts, setExportingThoughts] = useState<Thought[]>([])
  // Update exportingThoughts every 100ms to throttle re-renders.
  // This results in a ~10% decrease in pull time on 6k thoughts.
  // There are only marginal performance gains at delays above 100ms, and steeply diminishing gains below 100ms.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const setExportingThoughtsThrottled = useCallback(
    throttleConcat((queue: Thought[]) => setExportingThoughts(thoughtsOld => [...thoughtsOld, ...queue]), 100),
    [],
  )

  // fetch all pending descendants of the cursor once for all components
  // track isMounted so we can cancel the end trigger after unmount
  useEffect(
    () => {
      isMounted.current = true

      /** Waits for pending local persistence before reading the selected subtrees for export. */
      const startReplicationsAfterLocalWrites = async () => {
        await thoughtspaceRuntime.waitForIdle()
        if (!isMounted.current) return null

        const replications = simplePaths.map(simplePath => {
          const id = head(simplePath)

          return replicateTree(id, {
            // TODO: Warn the user if offline or not fully replicated
            remote: false,
            onThought: thought => {
              if (!isMounted.current) return
              setExportingThoughtsThrottled(thought)
            },
          })
        })

        return {
          replications,
          thoughtIndicesPromise: Promise.all(replications.map(replication => replication.promise)),
        }
      }

      const replicationsStartedPromise = startReplicationsAfterLocalWrites()

      void (async () => {
        const startedReplications = await replicationsStartedPromise
        if (!startedReplications) return

        const thoughtIndices = await startedReplications.thoughtIndicesPromise
        if (!isMounted.current) return

        setExportingThoughtsThrottled.flush()

        const initial = initialState()
        const exportedState: State = {
          ...initial,
          thoughts: {
            ...initial.thoughts,
            thoughtIndex: Object.assign({}, initial.thoughts.thoughtIndex, ...thoughtIndices),
          },
        }

        setExportedState(exportedState)
        setIsPulling(false)
      })()

      return () => {
        isMounted.current = false
        void replicationsStartedPromise.then(startedReplications => {
          startedReplications?.replications.forEach(replication => replication.cancel())
        })
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  return (
    <PullStatusContext.Provider value={isPulling}>
      <ExportedStateContext.Provider value={exportedState}>
        <ExportingThoughtsContext.Provider value={exportingThoughts}>{children}</ExportingThoughtsContext.Provider>
      </ExportedStateContext.Provider>
    </PullStatusContext.Provider>
  )
}

/******************************************************************************
 * Styles
 *****************************************************************************/

const rotate180Class = css({ transform: 'rotate(180deg)' })

/******************************************************************************
 * Components
 *****************************************************************************/

/** A user-friendly phrase describing how many thoughts will be exported. Updated with an estimate as thoughts are pulled. */
const ExportThoughtsPhrase = ({
  ids,
  excludeArchived,
  excludeMeta,
  numDescendantsFinal,
  title,
}: ExportThoughtsPhraseOptions) => {
  const thoughts = useExportingThoughts()
  const thoughtsFiltered = thoughts.filter(
    exportFilter({
      excludeMeta,
      excludeArchived,
    }),
  )
  const numDescendants = thoughtsFiltered.length + (thoughtsFiltered[0] && isRoot([thoughtsFiltered[0].id]) ? -1 : 0)

  // updates with latest number of descendants
  const n = numDescendantsFinal ?? numDescendants

  const phrase =
    numDescendantsFinal || numDescendants || ids.length > 1
      ? // The modal has no room to grow, so it still cuts the thought to 16 characters.
        exportPhrase(ids, n, { value: title })
          .map(part => (typeof part === 'string' ? part : ellipsize(part.thought)))
          .join('')
      : n === 0 || n === 1
        ? '1 thought'
        : 'thoughts'

  return <span>{phrase}</span>
}

/** A dropdown menu to select an export type. */
const ExportDropdown: FC<ExportDropdownProps> = ({ selected, onSelect }) => {
  const [isOpen, setIsOpen] = useState(false)

  const dark = useSelector(state => theme(state) !== 'Light')

  const closeDropdown = useCallback(() => {
    setIsOpen(false)
  }, [])

  const dropDownRef = React.useRef<HTMLDivElement>(null)

  // Close the dropdown when clicking outside of it.
  useOnClickOutside(dropDownRef, closeDropdown)

  return (
    <span ref={dropDownRef} className={css({ position: 'relative', whiteSpace: 'nowrap', userSelect: 'none' })}>
      <a className={css({ color: 'fg' })} {...fastClick(() => setIsOpen(!isOpen))}>
        {selected.label}
      </a>
      <span className={css({ display: 'inline-flex', verticalAlign: 'middle' })}>
        <ChevronImg onClickHandle={() => setIsOpen(!isOpen)} className={isOpen ? rotate180Class : undefined} />
        <span>
          <Dropdown
            isOpen={isOpen}
            selected={selected}
            onSelect={(option: ExportOption) => {
              onSelect?.(option)
              setIsOpen(false)
            }}
            options={exportOptions}
            dark={dark}
          />
        </span>
      </span>
    </span>
  )
}

/** A modal that allows the user to export, download, share, or publish their thoughts. */
const ModalExport: FC<{ simplePaths: SimplePath[] }> = ({ simplePaths }) => {
  const dispatch = useDispatch()
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  // Clears the alert ERROR_TIMEOUT after a clipboard error; cancelled by a successful copy. Scoped to this modal instance rather than a global, so it needs no reset between tests.
  const errorTimer = useRef(0)
  const id = head(simplePaths[0])
  const title =
    useSelector(state =>
      isRoot(simplePaths[0]) ? (isAbsolute(simplePaths[0]) ? 'quick-add' : 'home') : headValue(state, simplePaths[0]),
    ) ?? ''
  const titleShort = ellipsize(title)
  // const titleMedium = ellipsize(title, 25)

  const [exportContent, setExportContent] = useState<string | null>(null)
  const [shouldIncludeMetaAttributes, setShouldIncludeMetaAttributes] = useState(false)
  const [shouldIncludeArchived, setShouldIncludeArchived] = useState(false)
  const [shouldIncludeMarkdownFormatting, setShouldIncludeMarkdownFormatting] = useState(true)
  const [shouldExportFirstThought, setShouldExportFirstThought] = useState(true)
  const [shouldExportSubthoughts, setShouldExportSubthoughts] = useState(true)
  const [selected, setSelected] = useState(exportOptions[0])
  const [numDescendantsInState, setNumDescendantsInState] = useState<number | null>(null)

  const exportWord = isTouch ? 'Share' : 'Download'

  const isPulling = usePullStatus()
  const exportedState = useExportedState()

  // calculate the final number of descendants
  // uses a different method for text/plain and text/html
  // does not update in real-time (See: ExportThoughtsPhrase component)
  const numDescendantsFinal =
    exportContent === null
      ? null
      : exportContent === ''
        ? 0
        : selected.type === 'text/plain'
          ? exportContent.split('\n').length - simplePaths.length
          : (numDescendantsInState ?? 0)

  const exportThoughtsPhraseFinal = useSelector(
    () =>
      exportPhrase(
        simplePaths.map(simplePath => head(simplePath)),
        numDescendantsFinal,
        { value: title },
      ),
    // exportPhrase returns a new array on every call
    _.isEqual,
  )

  /** Sets the exported context from the cursor using the selected type and making the appropriate substitutions. */
  const setExportContentFromCursor = () => {
    if (!exportedState) return

    if (selected.type === 'application/json') {
      // DEBUG: Export thoughts without created, lastUpdated, and updatedBy attributes in order to try to get around Android's clipboard limit.
      const thoughtIndexCompact = Object.fromEntries<Partial<Thought>>(
        Object.entries(exportedState.thoughts.thoughtIndex).map(([id, thought]) => {
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          const { created, lastUpdated, updatedBy, ...partialThought } = thought
          return [id, partialThought]
        }),
      )

      // const lexemeIndexCompact = Object.fromEntries(
      //   Object.entries(exportedState.thoughts.lexemeIndex).map(([id, lexeme]) => {
      //     // eslint-disable-next-line @typescript-eslint/no-unused-vars
      //     const { created, lastUpdated, updatedBy, ...partialLexeme } = lexeme
      //     return [id, partialLexeme]
      //   }),
      // )

      setExportContent(JSON.stringify(thoughtIndexCompact))
    } else {
      // Sort in document order. At this point, all thoughts are pulled and in state.
      const sortedPaths = documentSort(exportedState, simplePaths)

      // The root has nothing to export when none of its children pass the export filter, e.g. when they are all archived. Otherwise the bare root would be rendered as the HOME_DISPLAY_VALUE placeholder.
      if (
        sortedPaths.length === 1 &&
        isRoot(sortedPaths[0]) &&
        !getChildrenRanked(exportedState, head(sortedPaths[0])).some(
          exportFilter({ excludeArchived: !shouldIncludeArchived, excludeMeta: !shouldIncludeMetaAttributes }),
        )
      ) {
        setExportContent('')
        return
      }

      // When shouldExportFirstThought is false, expand each selected path to its children's IDs.
      // For single selection this skips the root thought; for multiple selection it skips the entire first level.
      const exportIds = !shouldExportFirstThought
        ? sortedPaths.flatMap(simplePath => getChildrenRanked(exportedState, head(simplePath)).map(child => child.id))
        : sortedPaths.map(simplePath => head(simplePath))

      const exported = exportIds
        .map(thoughtId =>
          exportContext(exportedState, thoughtId, selected.type, {
            excludeArchived: !shouldIncludeArchived,
            excludeMarkdownFormatting: !shouldIncludeMarkdownFormatting,
            excludeMeta: !shouldIncludeMetaAttributes,
            // maxDepth 0 means only the thought itself with no children
            maxDepth: !shouldExportSubthoughts ? 0 : undefined,
          }),
        )
        .join('\n')
        // Collapse contiguous <ul> tags.
        .replace(/<\/ul>\s*<ul>/g, '')
        // Clear empty lines
        .replace(/\n+/g, '\n')

      // - remove home token
      // - trim leading "- " from single line text
      // - trim leading whitespace from multiline text
      const exportedTrimmed = removeHome(trimBullet(exported)).trimStart()

      setExportContent(exportedTrimmed)
    }
  }

  /** Show an alert and close the modal after the thoughts are copied to the clipboard. */
  const onCopyToClipboard = useCallback(() => {
    // Note: clipboard leaves unwanted text selection after copy operation. so removing it to prevent issue with gesture handler
    selection.clear()

    dispatch([closeModal(), alert(composeAlert`Copied ${exportThoughtsPhraseFinal} to the clipboard`)])

    clearTimeout(errorTimer.current)
  }, [dispatch, exportThoughtsPhraseFinal])

  // Sets export content when pull is complete by useDescendants
  useEffect(
    () => {
      if (!isPulling) setExportContentFromCursor()
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isPulling],
  )

  useEffect(
    () => {
      if (!shouldIncludeMetaAttributes) setShouldIncludeArchived(false)

      // when exporting HTML, we have to do a full traversal since the numDescendants heuristic of counting the number of lines in the exported content does not work
      if (selected.type === 'text/html' && exportedState) {
        // When subthoughts are excluded, there are no descendants by definition.
        const numDescendants = !shouldExportSubthoughts
          ? 0
          : getDescendantThoughtIds(exportedState, id, {
              filterAndTraverse: thought => shouldIncludeMetaAttributes || thought.value !== '=note',
              filterFunction: exportFilter({
                excludeArchived: !shouldIncludeArchived,
                excludeMeta: !shouldIncludeMetaAttributes,
              }),
            }).length
        setNumDescendantsInState(numDescendants)
      }

      if (!isPulling) {
        setExportContentFromCursor()
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      selected,
      shouldIncludeMetaAttributes,
      shouldIncludeArchived,
      shouldIncludeMarkdownFormatting,
      shouldExportFirstThought,
      shouldExportSubthoughts,
    ],
  )

  useEffect(
    () => {
      const clipboard = new ClipboardJS('[aria-label="copy-clipboard-btn"]')

      clipboard.on('success', onCopyToClipboard)

      clipboard.on('error', e => {
        console.error(e)
        dispatch(error({ value: 'Error copying thoughts' }))

        clearTimeout(errorTimer.current)
        errorTimer.current = window.setTimeout(() => dispatch(alert(null)), 10000)
      })

      return () => {
        clipboard.destroy()
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [exportThoughtsPhraseFinal],
  )

  /** Copy the exported content on Cmd/Ctrl + C. */
  const onKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (
        e.key === 'c' &&
        isCommandKey(e) &&
        exportContent &&
        // do not override copy shortcut if user has text selected
        selection.isCollapsed() !== false &&
        // textarea selection is not reflected in window.getSelection()
        textareaRef.current?.selectionStart === textareaRef.current?.selectionEnd
      ) {
        e.stopPropagation()
        navigator.clipboard.writeText(exportContent)
        onCopyToClipboard()
      }
    },

    // eslint-disable-next-line react-hooks/exhaustive-deps
    [exportContent],
  )

  useEffect(() => {
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [onKeyDown])

  /** Shares or downloads when the export button is clicked. */
  const onExportClick = async () => {
    // On the iOS Capacitor app, the native share sheet can open while the software keyboard is
    // still visible, causing the two to overlap (#4294). Blur the focused editable and dismiss
    // the keyboard before presenting the share sheet. This is done synchronously (no await) so
    // that the user-activation context required by navigator.share() is preserved.
    if (isIOS) {
      selection.clear()
      Keyboard.hide()
    }

    // use the native or mobile share dialog if it is available
    const shared = await share({
      text: exportContent!,
      title: titleShort,
    })

    // otherwise download the data with createObjectURL
    if (!shared) {
      try {
        download(exportContent!, `em-${title}-${timestamp()}.${selected.extension}`, selected.type)
      } catch (err) {
        const e = err as Error
        dispatch(error({ value: e.message }))
        console.error('Download Error', e.message)
      }
    }

    dispatch(closeModal())
  }

  const [advancedSettings, setAdvancedSettings] = useState(false)

  /** Toggles advanced setting when Advanced CTA is clicked. */
  const onAdvancedClick = () => setAdvancedSettings(!advancedSettings)

  /** Updates meta checkbox value when clicked and set the appropriate value in the selected option. */
  const onChangeMetaCheckbox = () => setShouldIncludeMetaAttributes(!shouldIncludeMetaAttributes)

  /** Updates archived checkbox value when clicked and set the appropriate value in the selected option. */
  const onChangeArchivedCheckbox = () => setShouldIncludeArchived(!shouldIncludeArchived)

  /** Updates archived checkbox value when clicked and set the appropriate value in the selected option. */
  const onChangeFormattingCheckbox = () => setShouldIncludeMarkdownFormatting(!shouldIncludeMarkdownFormatting)

  /** Toggles whether the first (top-level) thought is included in the export. */
  const onChangeExportFirstThoughtCheckbox = () => setShouldExportFirstThought(!shouldExportFirstThought)

  /** Toggles whether subthoughts (descendants) are included in the export. */
  const onChangeExportSubthoughtsCheckbox = () => setShouldExportSubthoughts(!shouldExportSubthoughts)

  /** Created an array of objects so that we can just add object here to get multiple checkbox options created. */
  const advancedSettingsArray: AdvancedSetting[] = useMemo(
    () => [
      {
        id: 'exportFirstThought',
        onChange: onChangeExportFirstThoughtCheckbox,
        checked: shouldExportFirstThought,
        title: 'Export first thought',
        description:
          'When checked, the top-level thought is included in the export. When unchecked, the first thought is skipped and only its descendants are exported. When multiple thoughts are selected, the entire first level is skipped.',
      },
      {
        id: 'exportSubthoughts',
        onChange: onChangeExportSubthoughtsCheckbox,
        checked: shouldExportSubthoughts,
        title: 'Export subthoughts',
        description:
          'When checked, all subthoughts are included in the export. When unchecked, only the top-level thoughts are exported without any descendants.',
      },
      {
        id: 'meta',
        onChange: onChangeMetaCheckbox,
        checked: shouldIncludeMetaAttributes,
        title: 'Metaprogramming Attributes',
        description:
          'When checked, include all metaprogramming attributes such pins, table view, etc. Check this option if the text is intended to be pasted back into em. Uncheck this option for social sharing or public display. ',
        parent: true,
      },
      {
        id: 'archived',
        onChange: onChangeArchivedCheckbox,
        checked: shouldIncludeArchived,
        title: 'Archived',
        description: 'When checked, the exported thoughts include archived thoughts.',
        disabled: !shouldIncludeMetaAttributes,
        child: true,
      },
      {
        id: 'formatting',
        onChange: onChangeFormattingCheckbox,
        checked: shouldIncludeMarkdownFormatting,
        title: 'Formatting Characters',
        description:
          'Include **double asterisks** for bold and *single asterisk* for italics. If unchecked, formatting will be lost.',
      },
    ],

    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      shouldIncludeArchived,
      shouldIncludeMetaAttributes,
      shouldIncludeMarkdownFormatting,
      shouldExportFirstThought,
      shouldExportSubthoughts,
    ],
  )

  return (
    <ModalComponent id='export' title={isTouch ? 'Share' : 'Export'}>
      {/* Export message */}
      <div
        className={css({
          display: 'flex',
          justifyContent: 'center',
          marginBottom: '10px',
        })}
      >
        <span>
          <span data-testid='export-phrase-container'>
            {exportWord}{' '}
            {
              // application/json will ignore the cursor and downlaod the raw thought state as-is
              selected.type === 'application/json' ? (
                'state'
              ) : (
                <ExportThoughtsPhrase
                  ids={simplePaths.map(simplePath => head(simplePath))}
                  excludeArchived={!shouldIncludeArchived}
                  excludeMeta={!shouldIncludeMetaAttributes}
                  numDescendantsFinal={numDescendantsFinal}
                  title={title}
                />
              )
            }
            <span>
              {' '}
              as <ExportDropdown selected={selected} onSelect={setSelected} />
            </span>
          </span>
        </span>
      </div>

      {/* Preview */}
      <div className={css({ position: 'relative' })}>
        {exportContent === null && (
          <div className={css({ position: 'absolute', top: 'calc(50% - 1em)', textAlign: 'center', width: ' 100%' })}>
            <LoadingEllipsis />
          </div>
        )}
        {exportContent === '' && isRoot(simplePaths[0]) && (
          <div
            className={css({
              position: 'absolute',
              top: '60px',
              left: '50%',
              transform: 'translate(-50%, -50%)',
              textAlign: 'center',
              width: '260px',
            })}
          >
            There are no unarchived thoughts to {exportWord.toLowerCase()}. Archived thoughts can be included in the
            Advanced settings.
          </div>
        )}
        <textarea
          ref={textareaRef}
          readOnly
          className={css({
            backgroundColor: 'darkgray',
            border: 'none',
            borderRadius: '10px',
            color: 'exportTextareaColor',
            fontSize: '1em',
            height: '120px',
            marginBottom: 'calc(max(1.2em, 20px))',
            width: '300px',
          })}
          value={exportContent || ''}
        ></textarea>
      </div>

      {/* Download button */}
      <div
        className={css({
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
        })}
      >
        <button
          className={css({
            fontFamily: 'Helvetica',
            textAlign: 'center',
            cursor: 'pointer',
            outline: 'none',
            padding: '2px 30px',
            minWidth: '90px',
            display: 'inline-block',
            borderRadius: '99px',
            margin: '0 5px 15px 5px',
            whiteSpace: 'nowrap',
            lineHeight: 2,
            textDecoration: 'none',
            border: 'none',
            color: 'bg',
            backgroundColor: 'fg',
          })}
          disabled={!exportContent}
          {...fastClick(onExportClick)}
        >
          {exportWord}
        </button>
      </div>

      {/* Copy to clipboard */}
      <div className={css({ marginBottom: '15px', textAlign: 'center' })}>
        {exportContent && (
          <a data-clipboard-text={exportContent} aria-label='copy-clipboard-btn' className={extendTapRecipe()}>
            Copy to clipboard
          </a>
        )}
      </div>

      {/* Advanced Settings */}
      <div className={css({ display: 'flex', justifyContent: 'center', marginBottom: '2em' })}>
        <span>
          <a
            className={cx(
              extendTapRecipe(),
              css({
                userSelect: 'none',
                display: 'flex',
                position: 'relative',
                transition: `opacity {durations.veryFast} ease-in-out`,
                color: 'fg',
                opacity: advancedSettings ? 1 : 0.5,
              }),
            )}
            {...fastClick(onAdvancedClick)}
          >
            Advanced
          </a>
        </span>
        <span
          className={css({ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', position: 'relative' })}
        >
          <ChevronImg
            onClickHandle={onAdvancedClick}
            className={cx(advancedSettings && rotate180Class, css({ opacity: advancedSettings ? 1 : 0.5 }))}
          />
        </span>
      </div>

      {advancedSettings && (
        <div
          className={css({
            display: 'flex',
            justifyContent: 'center',
            margin: '0 auto',
            maxWidth: '34em',
            flexDirection: 'column',
          })}
        >
          {advancedSettingsArray.map(props => (
            <Checkbox key={props.id} {...props}>
              {props.description}
            </Checkbox>
          ))}
        </div>
      )}
    </ModalComponent>
  )
}

/**
 * Export component wrapped with pull provider.
 */
const ModalExportWrapper = () => {
  const simplePaths = useSelector(
    state =>
      hasMulticursor(state)
        ? Object.values(state.multicursors).map(cursor => simplifyPath(state, cursor))
        : [state.cursor ? simplifyPath(state, state.cursor) : getRootPath(state)],
    (a, b) => a.length === b.length && a.every((p, i) => equalPath(p, b[i])),
  )

  // Remove descendants of other paths, sort in document order
  const filteredPaths = useMemo(() => {
    const paths = simplePaths.reduce<SimplePath[]>((acc, cur) => {
      const hasAncestor = acc.some(p => cur.includes(head(p)))
      if (hasAncestor) return acc
      return [...acc.filter(p => !p.includes(head(cur))), cur]
    }, [])

    return paths
  }, [simplePaths])

  return (
    <PullProvider simplePaths={filteredPaths}>
      <ModalExport simplePaths={filteredPaths} />
    </PullProvider>
  )
}

export default ModalExportWrapper
