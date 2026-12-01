import { defineSlotRecipe } from '@pandacss/dev'

/** The positioned blur, glow, and content layers shared by notifications. */
const notificationRecipe = defineSlotRecipe({
  className: 'notification',
  slots: ['container', 'glow', 'content'],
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
      // The alert's anchor: a full-width band at the top of the screen, over the toolbar. It is not responsive, so it
      // can style the glow slot directly as well as set the rainbow glow's placement variables.
      top: {
        container: {
          top: 0,
          bottom: 'auto',
          // On a mobile device the scrim below is opaque over the toolbar, so a blur beneath it would cost a
          // backdrop-filter and show nothing. On desktop the scrim is translucent and the blur takes the toolbar out of
          // focus.
          '& [data-notification-blur-mobile]': { display: { base: 'none', _desktop: 'block' } },
          // Blacks out the toolbar, then falls off over the topmost thoughts so the alert does not crowd them. The
          // falloff hangs below the content on mobile only, in portrait and landscape. There is room on desktop.
          '& [data-notification-gradient]': {
            bottom: { base: '-3rem', _desktop: 0 },
            background: {
              base: 'linear-gradient(180deg, {colors.bg} 65%, {colors.bgTransparent} 100%)',
              _desktop:
                'linear-gradient(180deg, color-mix(in srgb, {colors.bg} 90%, transparent) 50%, {colors.bgTransparent} 100%)',
            },
          },
          '--notification-glow-flip': 'none',
          '--notification-glow-width': 'calc(100vw + 16px)',
          '--notification-glow-bottom': 'auto',
          '--notification-glow-left': 'auto',
          '--notification-glow-right': '-8px',
        },
        // The glow does not follow the content height. It hangs from above the screen so that only the lower part of
        // the image shows, and from lg it is feathered out at its bottom edge.
        glow: {
          top: { base: '-120px', lg: '-180px' },
          height: {
            base: 'calc(286px + max({spacing.safeAreaTop}, 32px))',
            lg: '500px',
            xl: '800px',
            '2xl': '62.5vw',
          },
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
