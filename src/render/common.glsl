#version 300 es
precision highp float;
precision highp int;
precision highp sampler3D;
precision highp sampler2DArray;

// "Picture space" is used everywhere: x to the right and y down, both measured
// in picture heights, already mirrored. (0, 0) is the top left corner.
in vec2 vAt;
in vec2 vUv;
layout(location = 0) out vec4 oColour;

uniform sampler2D uVideo;
uniform float uAspect;   // width of the picture, in picture heights
uniform float uMirror;   // 1 when the picture is shown like a mirror
uniform float uPixel;    // size of one screen pixel in picture space
uniform float uTime;

vec2 toTexture(vec2 at) {
  float x = at.x / uAspect;
  return vec2(mix(x, 1.0 - x, uMirror), at.y);
}
vec3 camera(vec2 at) { return texture(uVideo, toTexture(at)).rgb; }

float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
float saturate(float x) { return clamp(x, 0.0, 1.0); }
vec3 saturate(vec3 x) { return clamp(x, 0.0, 1.0); }

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float clouds(vec2 p) {
  float sum = 0.0, size = 0.5;
  for (int i = 0; i < 4; i++) {
    sum += size * noise(p);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p;
    size *= 0.5;
  }
  return sum;
}
