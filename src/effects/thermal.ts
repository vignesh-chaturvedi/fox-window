import { SoftLuma } from '../render/blur';
import type { EffectKind } from './effect';

const shader = `
uniform sampler2D uSoft;
uniform sampler2D uPerson;
uniform float uHasPerson;

// Black, violet, red, orange, yellow, white: the usual heat-camera colours.
vec3 heat(float t) {
  vec3 c = mix(vec3(0.02, 0.0, 0.09), vec3(0.27, 0.02, 0.50), smoothstep(0.0, 0.26, t));
  c = mix(c, vec3(0.80, 0.09, 0.42), smoothstep(0.22, 0.46, t));
  c = mix(c, vec3(0.98, 0.42, 0.08), smoothstep(0.42, 0.66, t));
  c = mix(c, vec3(1.0, 0.82, 0.18), smoothstep(0.62, 0.84, t));
  return mix(c, vec3(1.0, 0.99, 0.88), smoothstep(0.82, 1.0, t));
}

// Skin sits in a small patch of the colour plane, whatever its brightness.
float skin(vec3 c) {
  float y = luma(c);
  vec2 tint = vec2(c.b - y, c.r - y);
  return smoothstep(0.17, 0.03, length(tint - vec2(-0.12, 0.14)));
}

vec3 effect(vec2 at) {
  // A heat camera has a coarse sensor.
  vec2 cell = (floor(at * 230.0) + 0.5) / 230.0;
  vec2 spot = mix(cell, at, 0.55);
  float bright = texture(uSoft, toTexture(spot)).g;
  float warm = 0.0;
  for (int i = 0; i < 6; i++) {
    float a = float(i) * 1.0472;
    warm += skin(camera(spot + 0.007 * vec2(cos(a), sin(a)))) / 6.0;
  }
  float body = mix(0.55, texture(uPerson, toTexture(spot)).r, uHasPerson);
  float t = 0.04 + 0.12 * bright + body * (0.26 + 0.14 * bright) + warm * body * (0.24 + 0.42 * bright);
  t += (hash(floor(at * 420.0) + floor(uTime * 15.0)) - 0.5) * 0.035;
  vec3 c = heat(clamp(t, 0.0, 1.0));
  return c * (0.96 + 0.04 * sin(at.y * 900.0));
}`;

export const thermal: EffectKind = {
  id: 'thermal',
  name: 'Thermal',
  hint: 'A heat camera',
  needs: ['person'],
  create(gl, stage) {
    const soft = new SoftLuma(gl, stage, [1.5, 4]);
    return {
      shader,
      prepare: () => soft.update(270),
      textures: () => ({ uSoft: [soft.texture], uPerson: [stage.person] }),
      uniforms: () => ({ uHasPerson: stage.hasPerson ? 1 : 0 }),
    };
  },
};
