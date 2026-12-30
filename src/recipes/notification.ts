import { defineSlotRecipe } from '@pandacss/dev'
import { TOOLBAR_BUTTON_PADDING_TOP } from '../constants'

/** The positioned blur and content layers shared by notifications. */
const notificationRecipe = defineSlotRecipe({
  className: 'notification',
  slots: ['container', 'content'],
  base: {
    container: {
      position: 'fixed',
      left: 0,
      right: 0,
      bottom: 0,
      zIndex: 'notification',
      display: 'flex',
      pointerEvents: 'none',
      userSelect: 'none',
      _dragHold: { pointerEvents: 'none' },
      '& [data-notification-blur]': {
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
      },
      '& [data-notification-blur-mobile], & [data-notification-blur-desktop]': {
        display: 'none',
        position: 'absolute',
        inset: 0,
        overflow: 'hidden',
      },
      // At the bottom-right anchor the blur and scrim are a corner rather than a full-width band: a box sized to the
      // content, feathered by one shared elliptical mask so the two layers fade out together to the left and upward.
      '& [data-notification-blur-desktop]': {
        left: 'auto',
        top: 'auto',
        width: 'min(80vw, 40rem)',
        height: '100%',
      },
      '& [data-notification-gradient]': {
        position: 'absolute',
        inset: 0,
        background: 'linear-gradient(180deg, {colors.bgTransparent} 0%, {colors.bg} 100%)',
      },
      '& [data-notification-opacity-wrapper]': {
        position: 'relative',
        display: 'flex',
        width: '100%',
      },
    },
    content: {
      position: 'relative',
      isolation: 'isolate',
      display: 'flex',
      gap: '.5rem',
      flexDirection: 'column',
      padding: '1rem 1.5rem',
      paddingTop: '4.5rem',
      touchAction: 'none',
    },
  },
  variants: {
    anchor: {
      'bottom-full': {
        container: {
          '& [data-notification-blur-mobile]': { display: 'block' },
        },
        content: {
          marginLeft: 0,
          alignItems: 'flex-start',
          textAlign: 'left',
          paddingBottom: 'max(1.5rem, calc(0.5rem + env(safe-area-inset-bottom)))',
        },
      },
      'bottom-right': {
        container: {
          // The anchor is responsive, so the base bottom-full class is still applied here; hide its full-width blur
          // explicitly or both blur boxes render and the corner treatment is buried under a full-width one.
          '& [data-notification-blur-mobile]': { display: 'none' },
          '& [data-notification-blur-desktop]': { display: 'block' },
          // The corner's elliptical feather, shared by the blur (through NotificationSurface's ProgressiveBlur mask) and
          // the scrim below, so the two layers fade out together to the left and upward.
          '--notification-blur-feather': 'radial-gradient(ellipse 100% 100% at 100% 100%, black 35%, transparent 100%)',
          '& [data-notification-gradient]': {
            left: 'auto',
            top: 'auto',
            width: 'min(80vw, 40rem)',
            height: '100%',
            maskImage: 'var(--notification-blur-feather)',
            WebkitMaskImage: 'var(--notification-blur-feather)',
          },
        },
        content: {
          marginLeft: 'auto',
          alignItems: 'flex-end',
          textAlign: 'right',
          paddingBottom: '1.5rem',
        },
      },
      // The alert's anchor on a phone: a full-width band at the top of the screen, over the toolbar. It is not
      // responsive.
      top: {
        container: {
          top: 0,
          bottom: 'auto',
          // There is no blur: the scrim is opaque over the toolbar, so a blur beneath it would cost a backdrop-filter
          // and show nothing. The scrim blacks out the toolbar, then falls off over the topmost thoughts so the alert
          // does not crowd them.
          '& [data-notification-gradient]': {
            bottom: '-3rem',
            background: 'linear-gradient(180deg, {colors.bg} 65%, {colors.bgTransparent} 100%)',
          },
        },
        content: {
          flex: 1,
          alignItems: 'center',
          textAlign: 'center',
          gap: 0,
          paddingTop: 'calc(max({spacing.safeAreaTop}, 0.75rem) + 0.5rem)',
          paddingBottom: '1.5rem',
        },
      },
      // The alert's anchor on a tablet or larger, where the toolbar stays in view and usable: the alert sits in the
      // top-left corner beside it. The container shrinks to the content, so the only region that takes pointer events
      // is the alert's own text, and the toolbar to its right can still be clicked.
      'top-left': {
        container: {
          top: 0,
          bottom: 'auto',
          right: 'auto',
          // The scrim has no shape of its own here. Alert draws one fitted to its text as the surface's backdrop, which
          // is rendered in this layer so it fades with the scrim and sits beneath the glow.
          '& [data-notification-gradient]': {
            background: 'none',
          },
        },
        content: {
          alignItems: 'flex-start',
          textAlign: 'left',
          gap: 0,
          // The title starts as far down as the toolbar's icons, which sit below each toolbar button's top padding.
          // Its line is about as tall as an icon, and both scale with the font size, so their centres stay level at
          // every font size.
          paddingTop: `calc({spacing.safeAreaTop} + ${TOOLBAR_BUTTON_PADDING_TOP}px)`,
          // The alert covers the menu button, so its text starts in the corner rather than beside the button.
          paddingLeft: '24px',
          paddingRight: '1.5rem',
          paddingBottom: '1rem',
        },
      },
    },
    aboveDialogs: {
      // The pinned command's tooltip shares the raised ring's layer, so it can open over the Mobile Command Universe. The
      // ring renders after it and so still paints on top.
      true: {
        container: {
          zIndex: 'pinnedCommandExpanded',
        },
      },
    },
  },
  // The anchor is selected through props, so Panda must emit the lg class ahead of time.
  staticCss: ['*', { anchor: ['bottom-right'], conditions: ['lg'] }],
})

export default notificationRecipe
