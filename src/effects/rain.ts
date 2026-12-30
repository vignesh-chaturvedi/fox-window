import { SoftLuma } from '../render/blur';
import { makeTexture } from '../render/gl';
import type { EffectKind } from './effect';

const GLYPHS = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ0123456789Z:.=*+-<>';
const SIDE = 8;

const shader = `
uniform sampler2D uGlyphs;
uniform sampler2D uSoft;
uniform sampler2D uPerson;
uniform float uHasPerson;
const vec2 CELL = vec2(0.0112, 0.0160);

float glyph(vec2 inside, float which) {
  vec2 slot = vec2(mod(which, ${SIDE}.0), floor(which / ${SIDE}.0));
  return texture(uGlyphs, (slot + inside) / ${SIDE}.0).r;
}

vec3 effect(vec2 at) {
  vec2 cell = floor(at / CELL), inside = fract(at / CELL);
  vec2 middle = (cell + 0.5) * CELL;
  // Symbols are coarse, so features need more contrast than the camera gives,
  // and the room behind the person has to step back.
  vec2 soft = texture(uSoft, toTexture(middle)).rg;
  float body = mix(1.0, texture(uPerson, toTexture(middle)).r, uHasPerson);
  float bright = smoothstep(0.10, 0.80, soft.r + 2.2 * (soft.r - soft.g)) * mix(0.32, 1.12, body);

  // Each column falls at its own pace. The head of a drop is almost white.
  float pace = 5.0 + 9.0 * hash(vec2(cell.x, 3.0));
  float drop = fract((cell.y - uTime * pace) / 34.0 + hash(vec2(cell.x, 9.0)));
  float trail = pow(drop, 2.2);
  float head = smoothstep(0.965, 1.0, drop);

  float change = floor(uTime * (1.5 + 5.0 * hash(cell)));
  float mark = glyph(inside, floor(hash(cell + change * 0.37) * ${SIDE * SIDE}.0));
  float light = bright * (0.75 + 0.85 * trail) + 0.06 * trail;
  vec3 c = vec3(0.10, 1.0, 0.42) * mark * light * 1.55 + vec3(0.72, 1.0, 0.85) * mark * head * (0.25 + bright);
  return vec3(0.0, 0.018, 0.010) + c + vec3(0.0, 0.20, 0.085) * bright;
}`;

export const rain: EffectKind = {
  id: 'rain',
  name: 'Code rain',
  hint: 'You, made of falling symbols',
  needs: ['person'],
  create(gl, stage) {
    const soft = new SoftLuma(gl, stage, [2, 5.5]);
    const sheet = new OffscreenCanvas(512, 512);
    const ctx = sheet.getContext('2d')!;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, 512, 512);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 52px "Hiragino Kaku Gothic ProN", "Noto Sans JP", monospace';
    const cell = 512 / SIDE;
    for (let i = 0; i < SIDE * SIDE; i++) {
      ctx.save();
      ctx.translate(((i % SIDE) + 0.5) * cell, (Math.floor(i / SIDE) + 0.5) * cell);
      ctx.scale(-1.15, 1);
      ctx.fillText(GLYPHS[i % GLYPHS.length]!, 0, 2);
      ctx.restore();
    }
    const glyphs = makeTexture(gl);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, sheet);
    return {
      shader,
      prepare: () => soft.update(270),
      uniforms: () => ({ uHasPerson: stage.hasPerson ? 1 : 0 }),
      textures: () => ({ uGlyphs: [glyphs], uSoft: [soft.texture], uPerson: [stage.person] }),
    };
  },
};
