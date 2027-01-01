import { useRef } from 'react'
import { shallowEqual, useSelector } from 'react-redux'
import { css } from '../../styled-system/css'
import Path from '../@types/Path'
import { isTouch } from '../browser'
import { commandById } from '../commands'
import { BASE_FONT_SIZE, PINNED_COMMAND_RESERVED_WIDTH } from '../constants'
import isTutorial from '../selectors/isTutorial'
import thoughtCursor from '../selectors/thoughtCursor'
import backgroundGlowStore from '../stores/backgroundGlowStore'
import distractionFreeTypingStore from '../stores/distractionFreeTypingStore'
import isDocumentEditable from '../util/isDocumentEditable'
import publishMode from '../util/publishMode'
import ContextBreadcrumbs from './ContextBreadcrumbs'
import FadeTransition from './FadeTransition'
import HomeLink from './HomeLink'
import InvitesButton from './InvitesButton'
import Scale from './Scale'

/** Renders ContextBreadcrumbs for the cursor. */
const CursorBreadcrumbs = ({ position }: { position: string }) => {
  const breadcrumbSimplePath = useSelector(state => {
    // A cursor in a note shows the breadcrumbs of the thought it belongs to.
    const cursor = thoughtCursor(state)
    return (cursor ? cursor.slice(publishMode() ? 1 : 0, cursor.length) : []) as Path
  }, shallowEqual)

  return (
    <div
      className={css({ marginLeft: '3.7px', marginTop: '7.462px', width: 'calc(100% - 40px)', paddingLeft: '35px' })}
    >
      <ContextBreadcrumbs
        variant='small'
        color='breadcrumbs'
        linkClassName={css({
          '&:hover': {
            color: 'fg',
          },
        })}
        path={breadcrumbSimplePath}
      />
    </div>
  )
}

/** A navigation bar that contains a link to home and breadcrumbs. */
const NavBar = ({ position }: { position: string }) => {
  const isTutorialOn = useSelector(isTutorial)
  const authenticated = useSelector(state => state.authenticated)
  const editing = useSelector(state => state.isKeyboardOpen)
  const distractionFreeTyping = distractionFreeTypingStore.useState()
  const fontSize = useSelector(state => state.fontSize)
  const scale = fontSize / BASE_FONT_SIZE

  // With the caret in a note, the depth is that of the thought the note belongs to.
  const showHomeLink = useSelector(state => {
    const cursor = thoughtCursor(state)
    return isDocumentEditable() || (!!cursor && cursor.length > 2)
  })
  const isCursor = useSelector(state => !!state.cursor && state.cursor.length > 0)
  // While a background glow image is selected, the blackout is disabled entirely; the glow falloff in BackgroundGlow fades the content out above the nav bar instead.
  const glowImage = backgroundGlowStore.useSelector(state => state.image)
  // While a command is pinned, the row ends short of the right edge so the breadcrumbs and buttons do not run under the pinned command ring. The blackout on the nav element itself stays full width.
  const isCommandPinned = useSelector(state =>
    Boolean(state.learning.pinnedCommandId && commandById(state.learning.pinnedCommandId)),
  )

  const cursorBreadcrumbsWrapperRef = useRef<HTMLDivElement>(null)

  return (
    <div
      className={css({
        zIndex: 'navbar',
        // Follow the footer at the bottom and Android’s stretch at the top.
        transform: 'translateY(min(0px, var(--layout-tree-elastic-offset, 0px)))',
        _android: { transform: 'translateY(var(--layout-tree-elastic-offset, 0px))' },
        ...(!isTouch || !editing
          ? {
              position: 'sticky',
              /* spacing.safeAreaBottom applies for rounded screens */
              bottom: 'calc(max(11px, token(spacing.safeAreaBottom)))',
              marginBottom: '10px',
              // The blackout's box shadow fades out before it reaches the bottom of the screen, which lets thoughts show through below the nav bar on devices with a large bottom safe area. Fill the gap between the nav bar and the bottom of the screen with a solid background.
              _after:
                isCursor && !glowImage
                  ? {
                      content: '""',
                      position: 'absolute',
                      top: '100%',
                      left: 0,
                      right: 0,
                      // 1px extra covers subpixel rounding at the screen edge.
                      height: 'calc(max(11px, token(spacing.safeAreaBottom)) + 1px)',
                      backgroundColor: 'bg',
                    }
                  : undefined,
            }
          : undefined),
      })}
    >
      {/* {isTouch && <SidebarGutter />} */}
      <Scale amount={scale} origin='bottom left'>
        <div
          aria-label='nav'
          className={css({
            position: 'sticky',
            zIndex: 'stack',
            // Ternaries instead of conditional spreads, because PandaCSS does not extract a value that a later spread in the same css call overrides.
            padding: position === 'bottom' ? '0 15px' : '0 15px 0 10px',
            bottom: '0',
            top: position === 'top' ? 0 : undefined,
            backgroundColor: isCursor && !glowImage ? 'bg' : undefined,
            boxShadow: isCursor && !glowImage ? `0 20px 15px 25px {colors.bg}` : undefined,
          })}
        >
          <div>
            <div
              className={css({
                position: position === 'bottom' ? 'relative' : 'absolute',
                /* offset .nav padding */
                width: position === 'bottom' ? '100%' : 'calc(100% - 30px)',
                transition: 'background-color {durations.fast} ease-out',
                justifyContent: 'flex-end',
                display: position === 'bottom' ? 'flex' : undefined,
                alignItems: position === 'bottom' ? 'flex-end' : undefined,
              })}
              // Panda cannot extract a runtime width, so the reservation stays inline.
              style={
                position === 'bottom' && isCommandPinned
                  ? { width: `calc(100% - ${PINNED_COMMAND_RESERVED_WIDTH}px)` }
                  : undefined
              }
            >
              {!isTutorialOn && (
                <>
                  {/* The entire bottom nav is scaled by font size using the Scale component, so we can use a fixed size here. */}
                  {showHomeLink ? (
                    <HomeLink
                      size={24}
                      className={css({
                        position: 'relative',
                        zIndex: 'stack',
                        ...(position === 'top' && { cssFloat: 'left', marginRight: '2px' }),
                        ...(position === 'bottom' && { position: 'absolute', left: '-2px' }),
                      })}
                    />
                  ) : null}
                  <FadeTransition
                    type='fast'
                    nodeRef={cursorBreadcrumbsWrapperRef}
                    in={!distractionFreeTyping}
                    unmountOnExit
                  >
                    <div ref={cursorBreadcrumbsWrapperRef} className={css({ flexGrow: 1 })}>
                      <CursorBreadcrumbs position={position} />
                    </div>
                  </FadeTransition>

                  <div
                    className={css({
                      display: 'grid',
                      gridAutoFlow: 'column',
                      gridColumnGap: '15px',
                      alignItems: 'center',
                    })}
                  >
                    <>
                      {authenticated && <InvitesButton />}
                      {/* <FeedbackButton /> */}
                    </>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </Scale>
    </div>
  )
}

export default NavBar
