#version 300 es
// LIGHT_FALLOFF and the MAX_ constants are defined by createLightRenderer.
precision highp float;
precision highp int;

// Height of the canvas, in device pixels.
uniform float uHeight;
uniform int uLayerCount;
// The area that each layer's lights are measured from: its left, top, width and height, in device pixels from the canvas's top left.
uniform vec4 uArea[MAX_LAYERS];
// For each layer:
// - The width divided by height of the area that rotated lights were drawn for. They stretch with the area from this shape.
// - Its opacity.
uniform vec2 uLayer[MAX_LAYERS];
// Where each layer's lights end in the list of all lights.
uniform int uLayerEnd[MAX_LAYERS];
uniform float uStrength;
// Whether the light adds to what is behind it.
uniform bool uAdditive;
// Fades the group towards an edge: the direction to measure in, then the offset and scale that turn that into opacity.
uniform vec4 uMask;
uniform int uCount;
// Each light's center and radii, as fractions of the area.
uniform vec4 uGeometry[MAX_LIGHTS];
// Each light's rotation in radians, and its opacity at its center.
uniform vec2 uTurn[MAX_LIGHTS];
// Every light's color in the first variant, then in the second, and so on.
uniform vec3 uColor[MAX_COLORS];
// Each variant's opacity.
uniform float uWeight[MAX_VARIANTS];

out vec4 color;

// What the falloff would otherwise be left with at a light's edge. Subtracting it brings the edge to zero.
const float EDGE = exp(-LIGHT_FALLOFF);

void main() {
  vec2 pixel = vec2(gl_FragCoord.x, uHeight - gl_FragCoord.y);

  // Combine each variant's lights back to front, with colors multiplied by their opacity.
  vec4 variants[MAX_VARIANTS];
  for (int v = 0; v < MAX_VARIANTS; v++) variants[v] = vec4(0.0);
  for (int l = 0; l < uLayerCount; l++) {
    vec2 position = (pixel - uArea[l].xy) / uArea[l].zw;
    if (any(lessThan(position, vec2(0.0))) || any(greaterThan(position, vec2(1.0)))) continue;

    // Combine the layer's lights on their own first, so that its strength applies to all of them together.
    vec4 layers[MAX_VARIANTS];
    for (int v = 0; v < MAX_VARIANTS; v++) layers[v] = vec4(0.0);
    vec2 shape = vec2(uLayer[l].x, 1.0);
    for (int i = l == 0 ? 0 : uLayerEnd[l - 1]; i < uLayerEnd[l]; i++) {
      vec2 offset = (position - uGeometry[i].xy) * shape;
      float c = cos(uTurn[i].x);
      float s = sin(uTurn[i].x);
      vec2 distance = vec2(offset.x * c + offset.y * s, offset.y * c - offset.x * s) / (uGeometry[i].zw * shape);
      float squared = dot(distance, distance);
      if (squared >= 1.0) continue;
      float alpha = uTurn[i].y * (exp(-LIGHT_FALLOFF * squared) - EDGE) / (1.0 - EDGE);
      for (int v = 0; v < MAX_VARIANTS; v++) {
        if (uWeight[v] > 0.0) {
          layers[v] = vec4(uColor[i + v * uCount], 1.0) * alpha + layers[v] * (1.0 - alpha);
        }
      }
    }

    for (int v = 0; v < MAX_VARIANTS; v++) {
      vec4 layer = layers[v] * uLayer[l].y;
      variants[v] = layer + variants[v] * (1.0 - layer.a);
    }
  }

  // Layer the variants in order, as the browser layers elements that crossfade.
  vec4 light = vec4(0.0);
  for (int v = 0; v < MAX_VARIANTS; v++) {
    vec4 variant = variants[v] * uWeight[v];
    light = variant + light * (1.0 - variant.a);
  }
  light *= uStrength * clamp((dot(pixel, uMask.xy) + uMask.z) * uMask.w, 0.0, 1.0);

  // Dither once: add noise of up to one step before rounding down to the 8 bits per channel the screen shows. The noise
  // is a hash of the pixel's position, so it is the same every time the light is drawn.
  uint z = uint(pixel.x) + uint(pixel.y) * 4096u;
  z = (z ^ (z >> 16)) * 0x7feb352du;
  z = (z ^ (z >> 15)) * 0x846ca68bu;
  z ^= z >> 16;
  color = floor(light * 255.0 + float(z >> 8) / 16777216.0) / 255.0;
  // With almost no opacity, premultiplied color covers nothing, so the browser adds it to whatever is behind the canvas. Safari skips pixels with no opacity at all.
  if (uAdditive) color.a = color.rgb == vec3(0.0) ? 0.0 : 1.0 / 255.0;
}
