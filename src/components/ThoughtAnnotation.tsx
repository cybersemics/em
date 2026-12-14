import moize from 'moize'
import React, { useEffect, useMemo, useState } from 'react'
import { shallowEqual, useDispatch, useSelector } from 'react-redux'
import { css } from '../../styled-system/css'
import LazyEnv from '../@types/LazyEnv'
import Path from '../@types/Path'
import SimplePath from '../@types/SimplePath'
import State from '../@types/State'
import ThoughtId from '../@types/ThoughtId'
import { pullAncestorsActionCreator as pullAncestors } from '../actions/pullAncestors'
import { setCursorActionCreator as setCursor } from '../actions/setCursor'
import { isSafari, isTouch } from '../browser'
import { REGEX_PUNCTUATIONS, REGEX_TAGS, Settings } from '../constants'
import attributeEquals from '../selectors/attributeEquals'
import decodeThoughtsUrl from '../selectors/decodeThoughtsUrl'
import findDescendant from '../selectors/findDescendant'
import { anyChild, filterAllChildren } from '../selectors/getChildren'
import getContexts from '../selectors/getContexts'
import getThoughtById from '../selectors/getThoughtById'
import getUserSetting from '../selectors/getUserSetting'
import rootedParentOf from '../selectors/rootedParentOf'
import editingValueStore from '../stores/editingValueStore'
import containsURL from '../util/containsURL'
import equalPath from '../util/equalPath'
import fastClick from '../util/fastClick'
import hashPath from '../util/hashPath'
import head from '../util/head'
import isEmail from '../util/isEmail'
import isRoot from '../util/isRoot'
import isVisibleContext from '../util/isVisibleContext'
import lastURL from '../util/lastURL'
import parentOf from '../util/parentOf'
import publishMode from '../util/publishMode'
import resolveArray from '../util/resolveArray'
import stripTags from '../util/stripTags'
import FauxCaret from './FauxCaret'
import StaticSuperscript from './StaticSuperscript'
import ThoughtAnnotationWrapper from './ThoughtAnnotationWrapper'
import EmailIcon from './icons/EmailIcon'
import UrlIcon from './icons/UrlIcon'

const urlLinkStyle = css({
  /* set height of this a tag to 1em to make sure the a tag doesn't affect .thought annotation's line height */
  height: '1em',
  display: 'inline-block',
  overflow: 'hidden',
  position: 'relative',
  top: '2px',
  zIndex: 'thoughtAnnotationLink',
  marginLeft: 3,
  textDecoration: 'none',
  verticalAlign: 'text-top',
})

/** Returns true if the thought and every ancestor up to a root context are in memory. */
const isAncestryLoaded = (state: State, id: ThoughtId, visited: Set<ThoughtId> = new Set()): boolean => {
  // a cycle cannot reach a root, and is already reported by thoughtToContext
  if (visited.has(id)) return false
  visited.add(id)
  const thought = getThoughtById(state, id)
  return !!thought && (isRoot([thought.parentId]) || isAncestryLoaded(state, thought.parentId, visited))
}

/** Pulls the ancestors of any context whose ancestry is not in memory, so that isVisibleContext can tell whether it is inside a meta attribute. A context with unloaded ancestors is otherwise counted as visible. Only thoughts are pulled, not their descendants. Re-renders the caller when a pull completes, so that it recounts. */
const usePullContextAncestors = (contexts: ThoughtId[], { enabled }: { enabled: boolean }): void => {
  const dispatch = useDispatch()
  const [, setPullCount] = useState(0)

  useEffect(() => {
    if (!enabled) return
    const unmounted = { current: false }

    dispatch(async (dispatch, getState) => {
      const unloaded = contexts.filter(id => !isAncestryLoaded(getState(), id))
      if (unloaded.length === 0) return
      await dispatch(pullAncestors(unloaded, { maxDepth: 0 }))
      if (!unmounted.current) setPullCount(n => n + 1)
    })

    return () => {
      unmounted.current = true
    }
  }, [contexts, enabled, dispatch])
}

/** Returns true if a link is to a thought within the user's thoughtspace. */
const isInternalLink = (url: string) => typeof window === 'undefined' || url.startsWith(window.location.origin)

/** Adds https to the url if it is missing. Ignores urls at localhost. */
const addMissingProtocol = (url: string) =>
  (!url.startsWith('http:') && !url.startsWith('https:') && !url.startsWith('localhost:') ? 'https://' : '') + url

/** A Url icon that links to the url. */
const UrlIconLink = React.memo(({ url }: { url: string }) => {
  const dispatch = useDispatch()
  return (
    <a
      aria-label='url-link'
      href={addMissingProtocol(url)}
      rel='noopener noreferrer'
      target='_blank'
      className={urlLinkStyle}
      {...fastClick(e => {
        e.stopPropagation() // prevent Editable onMouseDown
        if (isInternalLink(url)) {
          dispatch((dispatch, getState) => {
            const { path, contextViews } = decodeThoughtsUrl(getState(), {
              exists: true,
              url,
            })
            dispatch(setCursor({ path, replaceContextViews: contextViews }))
          })
          e.preventDefault()
        }
      })}
    >
      <UrlIcon />
    </a>
  )
})
UrlIconLink.displayName = 'UrlIconLink'

/** Renders an email icon and adds mailto: to email addresses. */
const EmailIconLink = React.memo(({ email }: { email: string }) => (
  <a
    aria-label='email-link'
    href={`mailto:${email}`}
    target='_blank'
    rel='noopener noreferrer'
    className={urlLinkStyle}
  >
    {' '}
    <EmailIcon />
  </a>
))
EmailIconLink.displayName = 'EmailIconLink'
/** A non-interactive annotation overlay that contains intrathought links (superscripts and underlining). */
const ThoughtAnnotation = React.memo(
  ({
    email,
    isEditing,
    ellipsizedUrl,
    numContexts,
    showSuperscript,
    simplePath,
    className,
    style,
    // only applied to the .subthought container
    styleAnnotation,
    url,
    placeholder,
    value,
  }: {
    email?: string
    isEditing: boolean
    ellipsizedUrl?: boolean
    numContexts: number
    showSuperscript?: boolean
    simplePath: SimplePath
    className?: string
    style?: React.CSSProperties
    styleAnnotation?: React.CSSProperties
    url?: string | null
    placeholder?: string
    value: string
  }) => {
    const liveValueIfEditing = editingValueStore.useSelector((editingValue: string | null) =>
      isEditing ? (editingValue ?? value) : null,
    )

    const isTableCol1 = useSelector((state: State) =>
      attributeEquals(state, head(rootedParentOf(state, simplePath)), '=view', 'Table'),
    )

    /**
     * Adding dependency on lexemeIndex as the fetch for thought is async await.
     * ThoughtAnnotation wasn't waiting for all the lexemeIndex to be set before it was rendered.
     * And hence the superscript wasn't rendering properly on load.
     * So now subscribing to get context so that StaticSuperscript is not re-rendered for all lexemeIndex change.
     * It will re-render only when respective Lexeme is changed.
     * Changed as part of fix for issue 1419 (https://github.com/cybersemics/em/issues/1419).
     */

    const textMarkup = useSelector(state => {
      const labelId = findDescendant(state, head(simplePath), '=label')
      const labelChild = anyChild(state, labelId || undefined)
      return isEditing ? (liveValueIfEditing ?? value) : labelChild ? labelChild.value : value
    })

    return (
      <ThoughtAnnotationWrapper
        isTableCol1={isTableCol1}
        ellipsizedUrl={ellipsizedUrl}
        value={value}
        styleAnnotation={styleAnnotation}
        className={className}
        style={style}
        textMarkup={textMarkup}
        placeholder={placeholder}
      >
        {
          // do not render url icon on root thoughts in publish mode
          url && !(publishMode() && simplePath.length === 1) && <UrlIconLink url={url} />
        }
        {email && <EmailIconLink email={email} />}
        {
          // with real time context update we increase context length by 1 // with the default minContexts of 2, do not count the whole thought
          showSuperscript ? (
            <StaticSuperscript
              absolute
              n={numContexts}
              style={style}
              className={className}
              thoughtId={head(simplePath)}
            />
          ) : null
        }
        <span className={css({ fontSize: '1.25em', margin: '-0.3625em 0 0 -0.0875em', position: 'absolute' })}>
          <FauxCaret caretType='thoughtEnd' />
        </span>
      </ThoughtAnnotationWrapper>
    )
  },
)
/** Container for ThoughtAnnotation. */
const ThoughtAnnotationContainer = React.memo(
  ({
    path,
    simplePath,
    minContexts = 2,
    multiline,
    ellipsizedUrl,
    placeholder,
    invalidState,
    className,
    style,
    // only applied to the .subthought container
    styleAnnotation,
  }: {
    env?: LazyEnv
    focusOffset?: number
    invalidState?: boolean
    minContexts?: number
    multiline?: boolean
    ellipsizedUrl?: boolean
    path: Path
    placeholder?: string
    showContextBreadcrumbs?: boolean
    simplePath: SimplePath
    className?: string
    style?: React.CSSProperties
    styleAnnotation?: React.CSSProperties
  }) => {
    // delay calculation of contexts for performance
    // recalculate after the component has mounted
    // filtering on isNotArchive is very slow: O(totalNumberOfContexts * depth)
    const [calculateContexts, setCalculateContexts] = useState(false)

    const value: string | undefined = useSelector(state => {
      const thought = getThoughtById(state, head(path))
      return thought?.value || ''
    })

    const isEditing = useSelector(state => equalPath(state.cursor, path))
    const invalidStateIfEditing = useMemo(() => isEditing && invalidState, [isEditing, invalidState])

    const liveValueIfEditing = editingValueStore.useSelector((editingValue: string | null) =>
      isEditing ? editingValue : null,
    )

    // if a thought has the same value as editValue, re-render its ThoughtAnnotation in order to get the correct number of contexts
    editingValueStore.useSelector((editingValue: string | null) => value === editingValue)

    const hideSuperscriptsSetting = useSelector(getUserSetting(Settings.hideSuperscripts))

    const isExpanded = useSelector(state => !!state.expanded[hashPath(simplePath)])

    const numContexts = useSelector(
      moize(
        (state: State): number => {
          if (!calculateContexts || hideSuperscriptsSetting) return 0

          // only show real time update if being edited while having meta validation error
          // do not increase numContexts when in an invalid state since the thought has not been updated in state
          const isRealTimeContextUpdate = isEditing && invalidStateIfEditing && liveValueIfEditing !== null

          const contexts = getContexts(state, isRealTimeContextUpdate ? liveValueIfEditing! : value)
          return value === ''
            ? 0
            : contexts.filter(id => isVisibleContext(state, id)).length + (isRealTimeContextUpdate ? 1 : 0)
        },
        {
          maxSize: 1000,
          profileName: 'numContexts',
          transformArgs: ([state]) => {
            const isRealTimeContextUpdate = isEditing && invalidStateIfEditing && liveValueIfEditing !== null
            const contexts = getContexts(state, isRealTimeContextUpdate ? liveValueIfEditing! : value)
            return [resolveArray(contexts), state.showHiddenThoughts]
          },
        },
      ),
    )

    const contexts = useSelector(state => getContexts(state, value), shallowEqual)

    // A context in a meta attribute is only excluded once its ancestors are loaded. Pulling them re-renders this component, which recreates the numContexts memo above and recounts.
    usePullContextAncestors(contexts, { enabled: calculateContexts && numContexts > 1 })

    const showSuperscript =
      !hideSuperscriptsSetting &&
      (REGEX_PUNCTUATIONS.test(value.replace(REGEX_TAGS, '')) ? false : minContexts === 0 || numContexts > 1)

    const url = useSelector(state => {
      const childrenUrls = filterAllChildren(state, head(simplePath), child => containsURL(child.value))
      return (
        // link the thought if it contains a url, e.g. "Deep work https://calnewport.com/deep-work is a great book"
        lastURL(value) ??
        // if the only subthought is a url and the thought is not expanded, link the thought
        (!isExpanded && childrenUrls.length === 1 && (!state.cursor || !equalPath(simplePath, parentOf(state.cursor)))
          ? stripTags(childrenUrls[0].value)
          : null)
      )
    })

    // Strip formatting tags (e.g. the font/span tags added by foreColor and backColor) before testing for an email address, otherwise the annotation disappears as soon as the thought is colored.
    const emailValue = stripTags(value)
    const email = isEmail(emailValue) ? emailValue : undefined

    // if a thought has the same value as editValue, re-render its ThoughtAnnotation in order to get the correct number of contexts
    editingValueStore.useSelector((editingValue: string | null) => value === editingValue)

    useEffect(() => {
      setCalculateContexts(true)
    }, [])

    // In order to render a faux caret while hideCaret animations are playing, ThoughtAnnotation always needs
    // to exist on mobile Safari. The line end faux caret must be placed inline-block at the end of the
    // thought text in order to cover cases where the selection is an ELEMENT_NODE and its bounding box
    // does not represent the screen position of the caret.
    return showSuperscript || url || email || styleAnnotation || (isTouch && isSafari()) ? (
      <ThoughtAnnotation
        {...{
          simplePath,
          isEditing,
          multiline,
          ellipsizedUrl: ellipsizedUrl,
          numContexts,
          showSuperscript,
          className,
          style,
          styleAnnotation,
          email,
          placeholder,
          url,
          value,
        }}
      />
    ) : null
  },
)

ThoughtAnnotationContainer.displayName = 'ThoughtAnnotationContainer'
ThoughtAnnotation.displayName = 'ThoughtAnnotation'

export default ThoughtAnnotationContainer
