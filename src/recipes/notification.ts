import { defineSlotRecipe } from '@pandacss/dev'
import { TOOLBAR_BUTTON_PADDING_TOP } from '../constants'

/** How far the glow's 8px blur spreads past its edges (px): three times the blur's radius, beyond which it is invisible. */
const GLOW_BLEED = 24

/** The positioned blur, glow, and content layers shared by notifications. */
const notificationRecipe = defineSlotRecipe({
  className: 'notification',
  slots: ['container', 'glowClip', 'glow', 'content'],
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
    // Takes no part in layout unless an anchor makes it a box, as the top anchors do.
    glowClip: {
      display: 'contents',
    },
    glow: {
      position: 'absolute',
      pointerEvents: 'none',
      opacity: 1,
      backgroundRepeat: 'no-repeat',
      backgroundSize: 'cover',
      backgroundPosition: 'top right',
      height: 'calc(100% + 64px)',
      filter: 'blur(8px)',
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
          // The rainbow glow's placement, read by the rainbow glow variant so it cannot override the pinned-command glow.
          '--notification-glow-flip': 'scaleX(-1)',
          '--notification-glow-width': '175vw',
          '--notification-glow-bottom': '-72px',
          '--notification-glow-left': '-16px',
          '--notification-glow-right': 'auto',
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
          '--notification-glow-flip': 'none',
          '--notification-glow-width': 'clamp(1000px, calc(100vw + 32px), 1500px)',
          '--notification-glow-bottom': '-64px',
          '--notification-glow-left': 'auto',
          '--notification-glow-right': '-16px',
        },
        content: {
          marginLeft: 'auto',
          alignItems: 'flex-end',
          textAlign: 'right',
          paddingBottom: '1.5rem',
        },
      },
      // The alert's anchor on a phone: a full-width band at the top of the screen, over the toolbar. It is not
      // responsive, so it can style the glow slot directly as well as set the rainbow glow's placement variables.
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
          '--notification-glow-flip': 'none',
          '--notification-glow-width': 'calc(100vw + 16px)',
          '--notification-glow-bottom': 'auto',
          '--notification-glow-left': 'auto',
          '--notification-glow-right': '-8px',
        },
        // Cuts the glow off at the sides of the screen, which it is wider than. In Mobile Safari the container is
        // absolutely positioned while the keyboard is open (see usePositionFixed), so the glow would otherwise make the
        // page scroll sideways. This is a box around the whole glow rather than overflow-x: clip on the container,
        // since Mobile Safari then also cuts the glow off at the container's bottom edge.
        glowClip: {
          display: 'block',
          position: 'absolute',
          left: 0,
          width: '100vw',
          overflow: 'hidden',
          top: { base: '-120px', lg: '-180px' },
          height: {
            base: `calc(286px + max({spacing.safeAreaTop}, 32px) + ${GLOW_BLEED}px)`,
            lg: `${500 + GLOW_BLEED}px`,
            xl: `${800 + GLOW_BLEED}px`,
            '2xl': `calc(62.5vw + ${GLOW_BLEED}px)`,
          },
        },
        // The glow does not follow the content height. It hangs from above the screen so that only the lower part of
        // the image shows, and from lg it is feathered out at its bottom edge.
        glow: {
          top: 0,
          height: `calc(100% - ${GLOW_BLEED}px)`,
          backgroundSize: '200% auto',
          backgroundPosition: '80% bottom',
          mixBlendMode: 'screen',
          mask: {
            lg: 'linear-gradient(to bottom, black 25%, transparent 80%)',
            xl: 'linear-gradient(to bottom, black 25%, transparent 42.5%)',
            '2xl': 'linear-gradient(to bottom, black min(15vw, 256px), transparent min(33vw, 420px))',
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
          // The Tip's glow, mirrored so its blue end lights the corner behind the text and it fades through teal to a
          // dim magenta on the right.
          '--notification-glow-flip': 'scaleX(-1)',
          '--notification-glow-width': 'calc(100vw + 16px)',
          '--notification-glow-bottom': 'auto',
          '--notification-glow-left': '-8px',
          '--notification-glow-right': 'auto',
        },
        // Cuts the glow off at the sides of the screen, as at the top anchor.
        glowClip: {
          display: 'block',
          position: 'absolute',
          left: 0,
          width: '100vw',
          overflow: 'hidden',
          top: '-200px',
          height: `${460 + GLOW_BLEED}px`,
        },
        // The glow spans the full width of the screen, over the toolbar, though the content does not. The image is
        // oversized and hangs from above the screen so that the band through its middle crosses the top of the screen;
        // its transparent end, which would leave the right side unlit, is pushed offscreen. The mask both dims it to a
        // faint wash and fades it out downward, since the glow's own opacity is driven inline by the surface's dim.
        // Matched by pixel samples to the design at 1200×768.
        glow: {
          top: 0,
          height: `calc(100% - ${GLOW_BLEED}px)`,
          backgroundSize: '120% auto',
          backgroundPosition: 'right center',
          mixBlendMode: 'screen',
          mask: 'linear-gradient(to bottom, rgb(0 0 0 / 0.6) 45%, transparent 100%)',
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
    glow: {
      rainbow: {
        glow: {
          // The rainbow glow is mirrored and placed differently at each anchor, which depends on the anchor and the glow
          // together. That would be a compound variant, but Panda rejects compound variants when a variant is passed
          // responsively, as Tip passes its anchor. So each anchor sets these variables and the glow reads them.
          transform: 'var(--notification-glow-flip)',
          width: 'var(--notification-glow-width)',
          bottom: 'var(--notification-glow-bottom)',
          left: 'var(--notification-glow-left)',
          right: 'var(--notification-glow-right)',
        },
      },
      // The pinned command's glow does not follow the content height. Its consumer switches anchor at lg, so the
      // per-anchor values are keyed by that breakpoint here; Panda rejects compound variants once a variant value is
      // responsive.
      //
      // The glow element is the image's own footprint, so the image's constants live in the aspect ratio and every
      // other value is a fraction of one viewport dimension. Portrait scales with viewport width and anchors left,
      // matched to the design at 412×922; landscape scales with viewport height and anchors right, matched at 922×412.
      // Sizing from a single dimension avoids iOS Safari's unstable vh in portrait, and the bottom anchor adds the
      // safe-area inset so the bright band follows the text above the home indicator. Tablet and desktop share the lg
      // branch, where the glow must stay localized in the corner at the phone size, so each height-relative value is
      // capped at approximately its 412px-tall value so the proportions hold.
      // The glow image is deliberately oversized and positioned mostly offscreen to frame its bright band:
      // 329.7vw is about 1358px at the 412px portrait reference width; 242.7vh is about 1000px at the 412px
      // landscape reference height. The matching -46.9vh bottom offset is about -193px at that height.
      // These are image-placement ratios from visual tuning, not dimensions of the tooltip content.
      pinnedCommand: {
        // The pinned command's tooltip shares the raised ring's layer, above dialogs, so it can open over the Mobile
        // Command Universe. The ring renders after it and so still paints on top.
        container: {
          zIndex: 'pinnedCommandExpanded',
        },
        glow: {
          width: {
            base: '329.7vw',
            lg: 'min(242.7vh, 1000px)',
          },
          height: 'auto',
          aspectRatio: '3166 / 1617',
          bottom: {
            base: 'calc(-53.5vw + env(safe-area-inset-bottom))',
            lg: 'calc(max(-46.9vh, -193.2px) + env(safe-area-inset-bottom))',
          },
          left: { base: '-69.7vw', lg: 'auto' },
          right: { base: 'auto', lg: 'max(-113.5vh, -467.6px)' },
          opacity: '1',
          filter: {
            base: 'blur(0px)',
            lg: 'blur(16px)',
          },
          backgroundSize: '100% 100%',
          backgroundPosition: '0 0',
          transform: 'none',
        },
      },
    },
  },
  // The anchor is selected through props, so Panda must emit the lg class ahead of time.
  staticCss: ['*', { anchor: ['bottom-right'], conditions: ['lg'] }],
})

export default notificationRecipe
