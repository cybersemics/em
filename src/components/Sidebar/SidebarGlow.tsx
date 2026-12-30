import { MotionValue, animate, useMotionValue } from 'motion/react'
import { useEffect } from 'react'
import { css } from '../../../styled-system/css'
import useBreakpoint from '../../hooks/useBreakpoint'
import useSafeArea from '../../hooks/useSafeArea'
import LightGroup from '../liminal/LightGroup'
import RadialLight from '../liminal/RadialLight'
import { EASE_OUT, SLOW_DURATION } from './constants'
import { SidebarSectionId } from './sidebarSections'

interface SidebarGlowProps {
  /** Opacity derived from the sidebar's x position. */
  opacity: MotionValue<number>
  /** Active section. */
  sectionId: SidebarSectionId
}

/** The light behind the sidebar's header, which grows when the section dropdown opens. It spans the whole screen so that it can spill past the sidebar's right edge on large devices. */
const HeaderLight = ({ opacity, sectionId, expanded }: SidebarGlowProps & { expanded: boolean }) => {
  const isLargeDevice = useBreakpoint('lg')
  const { top } = useSafeArea()
  // How far the light has grown, from 0 to 1.
  const progress = useMotionValue(expanded ? 1 : 0)

  useEffect(() => {
    const controls = animate(progress, expanded ? 1 : 0, { duration: SLOW_DURATION, ease: EASE_OUT })
    return () => controls.stop()
  }, [expanded, progress])

  return (
    <LightGroup
      opacity={opacity}
      variant={sectionId}
      progress={progress}
      area={[
        { x: -150, y: top - 84, width: 629.85, height: 353.4 },
        isLargeDevice
          ? { x: -150, y: top - 164, width: 629.85, height: 613.8 }
          : { x: -320, y: top - 158, width: 1259.7, height: 632.4 },
      ]}
      aspectRatio={741 / 372}
      // fade out the bottom edge on portrait mobile for a smoother transition to the background
      mask={isLargeDevice ? undefined : { edge: 'bottom', transparent: 200, opaque: '80%' }}
      className={css({ top: 0, left: 0, width: '100vw', height: '100vh', zIndex: 'sidebar' })}
    >
      <RadialLight
        x='95.78%'
        y='50.02%'
        rx='21.04%'
        ry='10.82%'
        rotate={-89.4}
        color={{
          favorites: 'rgb(114, 104, 255)',
          recentlyEdited: 'rgb(5, 138, 217)',
          recentlyDeleted: 'rgb(237, 90, 7)',
        }}
        peak={0.051}
      />
      <RadialLight
        x='58.77%'
        y='47.82%'
        rx='42.73%'
        ry='45.14%'
        rotate={-0.9}
        color={{
          favorites: 'rgb(52, 91, 255)',
          recentlyEdited: 'rgb(0, 130, 182)',
          recentlyDeleted: 'rgb(255, 52, 16)',
        }}
        peak={0.331}
      />
      <RadialLight
        x='26.9%'
        y='30.1%'
        rx='22.48%'
        ry='28.9%'
        rotate={25.3}
        color={{
          favorites: 'rgb(255, 95, 247)',
          recentlyEdited: 'rgb(220, 120, 255)',
          recentlyDeleted: 'rgb(208, 175, 16)',
        }}
        peak={0.136}
      />
      <RadialLight
        x='39.05%'
        y='44.28%'
        rx='25.04%'
        ry='46.02%'
        rotate={51.9}
        color={{
          favorites: 'rgb(153, 109, 254)',
          recentlyEdited: 'rgb(13, 142, 254)',
          recentlyDeleted: 'rgb(255, 104, 42)',
        }}
        peak={0.207}
      />
      <RadialLight
        x='82.65%'
        y='49.52%'
        rx='22.52%'
        ry='42.51%'
        rotate={30.6}
        color={{ favorites: 'rgb(30, 29, 255)', recentlyEdited: 'rgb(0, 81, 190)', recentlyDeleted: 'rgb(241, 1, 0)' }}
        peak={0.112}
      />
      <RadialLight
        x='47.15%'
        y='69.14%'
        rx='56.71%'
        ry='35.55%'
        rotate={-3}
        color={{
          favorites: 'rgb(78, 82, 255)',
          recentlyEdited: 'rgb(0, 122, 202)',
          recentlyDeleted: 'rgb(254, 59, 0)',
        }}
        peak={0.162}
      />
      <RadialLight
        x='20.32%'
        y='46.32%'
        rx='23.62%'
        ry='55.34%'
        rotate={-70.4}
        color={{
          favorites: 'rgb(237, 255, 249)',
          recentlyEdited: 'rgb(198, 255, 252)',
          recentlyDeleted: 'rgb(251, 239, 255)',
        }}
        peak={0.433}
      />
      <RadialLight
        x='25.93%'
        y='53.91%'
        rx='18.09%'
        ry='75.11%'
        rotate={73.2}
        color={{
          favorites: 'rgb(48, 230, 252)',
          recentlyEdited: 'rgb(76, 244, 123)',
          recentlyDeleted: 'rgb(253, 144, 255)',
        }}
        peak={0.38}
      />
      <RadialLight
        x='43.04%'
        y='57.12%'
        rx='31.54%'
        ry='33.27%'
        rotate={-5.6}
        color={{
          favorites: 'rgb(119, 224, 255)',
          recentlyEdited: 'rgb(44, 237, 177)',
          recentlyDeleted: 'rgb(255, 171, 255)',
        }}
        peak={0.204}
      />
    </LightGroup>
  )
}

/** The dimmer light over the full height of the sidebar, which adds the middle tones. It does not respond to the dropdown. */
const BodyLight = ({ opacity, sectionId, width }: SidebarGlowProps & { width: number }) => {
  const isLargeDevice = useBreakpoint('lg')
  return (
    <LightGroup
      opacity={opacity}
      variant={sectionId}
      width={`${width}px`}
      area={{ x: 0, y: 0, width, height: 800 }}
      aspectRatio={576 / 1278}
      // on landscape mobile and larger, fade out the right edge to prevent a hard line
      mask={isLargeDevice ? { edge: 'right', transparent: 0, opaque: '5%' } : undefined}
      className={css({ top: 0, left: 0, bottom: 0, zIndex: 'sidebar' })}
    >
      <RadialLight
        x='-38.55%'
        y='40.78%'
        rx='65.77%'
        ry='114.65%'
        rotate={86.5}
        color={{ favorites: 'rgb(12, 13, 11)', recentlyEdited: 'rgb(11, 13, 11)', recentlyDeleted: 'rgb(12, 13, 14)' }}
        peak={0.635}
      />
      <RadialLight
        x='17.67%'
        y='47.29%'
        rx='115.66%'
        ry='34.26%'
        rotate={-22.6}
        color={{ favorites: 'rgb(23, 25, 54)', recentlyEdited: 'rgb(4, 32, 44)', recentlyDeleted: 'rgb(53, 20, 12)' }}
        peak={0.464}
      />
      <RadialLight
        x='21.1%'
        y='27.18%'
        rx='113.64%'
        ry='14.82%'
        rotate={1.3}
        color={{
          favorites: 'rgb(111, 176, 146)',
          recentlyEdited: 'rgb(128, 173, 113)',
          recentlyDeleted: 'rgb(181, 148, 212)',
        }}
        peak={0.152}
      />
      <RadialLight
        x='20.93%'
        y='32.73%'
        rx='42.1%'
        ry='55.81%'
        rotate={-90}
        color={{ favorites: 'rgb(15, 28, 54)', recentlyEdited: 'rgb(0, 35, 38)', recentlyDeleted: 'rgb(59, 19, 20)' }}
        peak={0.617}
      />
      <RadialLight
        x='23.09%'
        y='16.94%'
        rx='147.87%'
        ry='18.13%'
        rotate={-1.3}
        color={{ favorites: 'rgb(38, 69, 68)', recentlyEdited: 'rgb(42, 71, 48)', recentlyDeleted: 'rgb(83, 55, 80)' }}
        peak={0.189}
      />
    </LightGroup>
  )
}

/** The sidebar's glow, behind the drawer panel. Every section has the same lights in different colors. */
const SidebarGlow = ({
  opacity,
  sectionId,
  expanded,
  width,
}: SidebarGlowProps & {
  /** Whether the dropdown is currently expanded. */
  expanded: boolean
  /** Sidebar width in pixels. */
  width: number
}) => (
  <>
    <HeaderLight opacity={opacity} sectionId={sectionId} expanded={expanded} />
    <BodyLight opacity={opacity} sectionId={sectionId} width={width} />
  </>
)

export default SidebarGlow
