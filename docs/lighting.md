# Lighting

The soft glows of the Liminal UI are written as lights in JSX. `LightGroup` draws all the lights inside it as one picture, with WebGL where possible and with CSS otherwise.

```tsx
<LightGroup opacity={opacity} className={css({ inset: 0 })}>
  <RadialLight x='40%' y='67%' rx='56%' ry='37%' color='rgb(255, 255, 120)' peak={0.02} />
  <RadialLight x='53%' y='40%' rx='47%' ry='32%' rotate={20} color='rgb(28, 0, 255)' peak={0.06} />
</LightGroup>
```

The components are in [`src/components/liminal`](../src/components/liminal). They light:

- The desktop Command Universe in [`CommandUniverseBackLights.tsx`](../src/components/dialog/CommandUniverseBackLights.tsx) and [`CommandUniverseFrontLights.tsx`](../src/components/dialog/CommandUniverseFrontLights.tsx)
- The Command Universe's search row in [`CommandUniverseHeader.tsx`](../src/components/CommandUniverse/CommandUniverseHeader.tsx)
- The highlighted row of the Command Universe and Redo chooser in [`RowGlow.tsx`](../src/components/RowGlow.tsx)
- The mobile Command Universe in [`DialogBackLights.tsx`](../src/components/dialog/DialogBackLights.tsx) and [`DialogInnerLights.tsx`](../src/components/dialog/DialogInnerLights.tsx)
- The Gesture Menu in [`GestureMenu.tsx`](../src/components/GestureMenu/GestureMenu.tsx)
- The Sidebar in [`SidebarGlow.tsx`](../src/components/Sidebar/SidebarGlow.tsx)
- The Command Center and Redo chooser's sheets in [`SheetFalloff.tsx`](../src/components/SheetFalloff.tsx)
- The Tip and Alert in [`RainbowGlow.tsx`](../src/components/Notifications/RainbowGlow.tsx)
- The pinned command in [`PinnedCommandTooltip.tsx`](../src/components/Learning/PinnedCommandTooltip.tsx)

To turn a Figma design into lights, see [Converting Figma designs to lights](liminal-ui/figma-to-lights.md).

## How it works

1. A surface writes its lights in JSX. `RadialLight` renders nothing. It only describes a light, and `LightGroup` reads the descriptions from its children.
2. `LightGroup` asks [`liminalStore`](../src/stores/liminalStore.ts) which renderer to use, and passes the lights to `WebGLLiminalRenderer` or `CSSLiminalRenderer`.
3. `WebGLLiminalRenderer` measures where the group is on the screen, and asks one shared renderer for a picture of the part that can be seen.
4. The shared renderer gives the list of lights to the GPU, which runs a small program, [`lights.frag`](../src/components/liminal/lights.frag), once for every pixel. For each light, it works out how far the pixel is from the centre and how bright the light is at that distance. It lays the lights over each other, adds a little noise, and rounds the result to a colour that the screen can show.
5. The finished picture is put on an ordinary canvas inside the group. From then on the browser treats it like an image, so fading or moving the group does not draw it again.

## Why lights are drawn together

A screen shows 256 levels per colour channel. A dim glow spread over a large area only crosses a few of them, so each level becomes a wide band with a visible edge. Dithering hides the edges by adding a little noise before the colour is rounded.

Layers undo this. When each gradient or image is its own layer, the browser rounds after every one, and the errors add up. A `LightGroup` adds its lights together at high precision, then dithers and rounds once.

The same goes for groups that overlap. The browser rounds again when it lays one translucent group over another, which leaves faint rings even though each group is smooth. Put lights that cover the same place in one group, using [layers](#layers) if they need different boxes.

## Writing lights

A light is a soft ellipse, brightest at its centre and gone at its edge.

```text
┌─ area ─────────────────────────────────┐
│                    ┆                   │
│                    ┆ y                 │
│               .----┆----.              │
│            .       ┆       .           │
│┄┄┄┄┄┄┄ x ┄┄┄┄┄┄┄┄┄┄●─── rx ──│         │
│            .       │       .           │
│               .--- ry --.              │
│                                        │
└────────────────────────────────────────┘
```

| Prop | Meaning |
| --- | --- |
| `x`, `y` | Where the centre is, from the left and the top of the area. |
| `rx`, `ry` | The horizontal and vertical radius: how far the light reaches from its centre. The names are those of an SVG `<ellipse>`. |
| `rotate` | Turns the ellipse clockwise around its centre, in degrees. Optional. |
| `color` | The colour of the light. |
| `peak` | The opacity at the centre, from 0 to 1. |

`x` and `rx` are percentages of the area's width, and `y` and `ry` of its height. Any of them can also be a number of CSS pixels. A centre can be outside the area, and a radius can be larger than it. Later lights are drawn on top, like elements in a page.

### How a light fades

The opacity at any point is `peak × exp(−4.5 × t²)`, where `t` is the distance from the centre as a fraction of the radius: 0 at the centre and 1 at the edge.

| `t` | 0 | 0.25 | 0.5 | 0.75 | 1 |
| --- | --- | --- | --- | --- | --- |
| Opacity, as a share of `peak` | 100% | 75% | 32% | 7% | 0% |

This is a bell curve, also called a Gaussian, which is the shape that a small spot of light has after it is blurred. It is flat at the centre and flattens out again towards the edge, so the light has no visible outline. A straight fade has a sharp point at the centre and a hard rim.

The 4.5 sets how the curve fits inside the radius. A bell curve is usually written `exp(−d² ÷ 2σ²)`, where `d` is the distance and `σ`, the standard deviation, is its width. Making the radius three standard deviations turns that into `exp(−4.5 × t²)`. The curve has then fallen to 1.1% at the radius, so little is lost by ending it there. That last 1.1% is subtracted so that the light ends at exactly zero.

### Groups

- **`strength`** is a fixed opacity for the whole group. Use it instead of CSS opacity, which the browser applies after dithering, bringing the bands back.
- **`opacity`** is a `MotionValue`, for fading the group in and out.
- **`mask`** fades the group out towards one edge. Use it instead of a CSS mask, for the same reason as `strength`.
- **`additive`** makes the group brighten what is behind it, like the `plus-lighter` blend mode. A blend mode stops at the edge of the nearest element that is moving or fading, so a glow on a sliding sheet would be dim until the sheet stops, then jump to full brightness. `additive` looks the same throughout. The CSS fallback can only use the blend mode, so it still jumps.
- **`mirrored`** flips the lights left to right within their area. Their `x` must be a percentage. Use it instead of a CSS transform: only the part of a group that is on screen is drawn, and a transform would show the other part. It does not work with [layers](#layers).
- **Position, size and blend mode** go in `className`. A group is one absolutely positioned element, so it is stacked by its place in the JSX, or by a z-index.
- **Leave room for the lights**: a light that reaches past the edge of the group is cut off there, which shows as a faint straight line. Make the group larger than the lights unless the edge is off screen.

A group reads its lights directly from its children, so a component that returns lights does not work inside one. A group can have up to 40 lights, and up to 48 colours, counting each light once per variant.

### Layers

`LightLayer` gives some of a group's lights their own box, positioned in the group with `className`. The box can reach outside the group. The whole group is still one picture, so it is rounded and dithered once.

```tsx
<LightGroup className={css({ inset: 0 })}>
  <LightLayer strength={0.3} className={css({ inset: '-50vh -50vw' })}>
    <RadialLight … />
  </LightLayer>
  <LightLayer className={css({ inset: 0 })}>
    <RadialLight … />
  </LightLayer>
</LightGroup>
```

`strength` and `aspectRatio` work as they do on a group. A group contains either lights or layers, up to six of them. Layers cannot move. Two layers can share lights by putting them in a fragment.

### Moving lights

`area` is the box that lights are measured from. It defaults to the whole group. Given a pair of boxes, the lights stretch from the first to the second as `progress`, a `MotionValue`, goes from 0 to 1. Write the lengths as percentages, so that the lights stretch with the box. The Sidebar's header light grows this way when its dropdown opens. The surface owns `progress` and animates it.

A rotated light stretches the way a picture would, which skews it. `aspectRatio` is the shape of the area in which the lights were drawn, and so the shape in which their rotation is exact.

### Changing colour

A light's `color` can be an object with a colour for each variant, such as `{ favorites: 'rgb(114, 104, 255)', recentlyEdited: 'rgb(5, 138, 217)' }`. The group's `variant` picks one, and changing it crossfades. A group can have up to three variants.

## Drawing with WebGL

[`WebGLLiminalRenderer.tsx`](../src/components/liminal/WebGLLiminalRenderer.tsx) gets its pictures from [`sharedLightRenderer.ts`](../src/components/liminal/sharedLightRenderer.ts), which draws every group with one hidden WebGL 2 canvas. Browsers limit how many WebGL contexts a page can have, so a canvas with its own context for each group would run out. The shared renderer hands each finished picture to an ordinary canvas in the group. It is set up as em starts, after the first paint and while the database is opening, so opening a surface does not normally wait for it. A surface that opens sooner sets it up first, so its lights are drawn with WebGL from the first frame.

The hidden canvas is resized to fit each picture, except on Android. Resizing it there blocks the main thread for up to 20 ms per picture, so it stays big enough for any picture, and each one is copied out of its corner. Safari does the opposite: resizing is quick, and copying blocks.

A group is only drawn when its picture changes: when a light changes, or the group's size, the window or the screen's pixel density does. Rendering the component again or fading it does not draw. The last few pictures are kept after their groups unmount, so reopening a surface does not draw either.

A group with `progress` is drawn by [`movingLightRenderer.ts`](../src/components/liminal/movingLightRenderer.ts) while it moves. That renderer has its own canvas in the page, which on an iPhone used about half the power of handing over every frame. It draws once per frame while something changes. When the lights stop, they are swapped for a finished picture and drawing stops.

A change of `variant` is mixed in the shader when the group has `progress`. Otherwise each variant is its own finished picture, and the browser fades between them.

Two things keep the dithering intact:

- Each pixel of the canvas is exactly one pixel of the screen, and the canvas covers whole CSS pixels. Chrome and Safari both blur the noise of a canvas that ends partway through a CSS pixel, even when its pixels otherwise match the screen's.
- Only the part of the group that is on screen, and that its lights can reach, is drawn, with a small margin for dialogs that scale as they open. A group that fits on the screen is drawn whole, because it may be on a sheet that has not slid into view yet.

### Animating several surfaces at once

One hidden canvas does not limit how many groups can be on screen or animate together. It draws groups one after another, and each keeps its own picture.

Most animation does not draw at all. Any number of groups can fade, slide or scale together, because the browser only moves finished pictures.

Groups whose lights change shape or colour are drawn on every frame. The first group with `progress` to appear reserves the canvas in `movingLightRenderer`, and keeps it until it unmounts. Any others are drawn by the shared renderer, one after another in the same frame. They look the same, but use more power, since each frame is handed over. The number of canvases is a choice in `movingLightRenderer`, not part of how lights are written, so giving it more would not change any surface.

## Sliding surfaces

The lights are cheap to fade and move, but the layers around them can still make a surface drop frames. Changing the height or the mask of a large layer repaints it on every frame. In [`SheetFalloff.tsx`](../src/components/SheetFalloff.tsx) and [`SheetBlur.tsx`](../src/components/SheetBlur.tsx), each layer is as tall as the screen, hangs below it, and slides up with a transform, so the browser only moves layers that are already painted.

## Drawing with CSS

[`CSSLiminalRenderer.tsx`](../src/components/liminal/CSSLiminalRenderer.tsx) draws the same lights as CSS gradients when WebGL 2 is missing or its context is lost. The bands are more visible. `liminalStore` holds which renderer is in use. It is `webgl` unless WebGL cannot be used, and every group changes over as soon as it changes.
