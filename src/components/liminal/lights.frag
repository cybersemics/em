#version 300 es
// MAX_LIGHTS and LIGHT_FALLOFF are defined by createLightRenderer.
precision highp float;
precision highp int;

// Height of the canvas, in device pixels.
uniform float uHeight;
// The box that lights are measured from: its left, top, width and height, in device pixels from the canvas's top left.
uniform vec4 uBox;
uniform float uStrength;
uniform int uCount;
// Each light's center and radii, as fractions of the box.
uniform vec4 uGeometry[MAX_LIGHTS];
// Each light's rotation in radians, and its opacity at its center.
uniform vec2 uTurn[MAX_LIGHTS];
uniform vec3 uColor[MAX_LIGHTS];

out vec4 color;

// What the falloff would otherwise be left with at a light's edge. Subtracting it brings the edge to zero.
const float EDGE = exp(-LIGHT_FALLOFF);

void main() {
  vec2 pixel = vec2(gl_FragCoord.x, uHeight - gl_FragCoord.y);
  vec2 position = pixel - uBox.xy;
  if (any(lessThan(position, vec2(0.0))) || any(greaterThan(position, uBox.zw))) {
    color = vec4(0.0);
    return;
  }

  // Combine the lights back to front, with colors multiplied by their opacity.
  vec4 light = vec4(0.0);
  for (int i = 0; i < uCount; i++) {
    vec2 offset = position - uGeometry[i].xy * uBox.zw;
    float c = cos(uTurn[i].x);
    float s = sin(uTurn[i].x);
    vec2 distance = vec2(offset.x * c + offset.y * s, offset.y * c - offset.x * s) / (uGeometry[i].zw * uBox.zw);
    float squared = dot(distance, distance);
    if (squared >= 1.0) continue;
    float alpha = uTurn[i].y * (exp(-LIGHT_FALLOFF * squared) - EDGE) / (1.0 - EDGE);
    light = vec4(uColor[i], 1.0) * alpha + light * (1.0 - alpha);
  }
  light *= uStrength;

  // Dither once: add noise of up to one step before rounding down to the 8 bits per channel the screen shows. The noise
  // is a hash of the pixel's position, so it is the same every time the light is drawn.
  uint z = uint(pixel.x) + uint(pixel.y) * 4096u;
  z = (z ^ (z >> 16)) * 0x7feb352du;
  z = (z ^ (z >> 15)) * 0x846ca68bu;
  z ^= z >> 16;
  color = floor(light * 255.0 + float(z >> 8) / 16777216.0) / 255.0;
}
