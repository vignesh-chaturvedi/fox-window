import { SKIN, skinOf } from '../face/skin';
import { SoftLuma } from '../render/blur';
import { CUT_OUT, Cutout } from '../render/cutout';
import { makeTexture } from '../render/gl';
import type { EffectKind } from './effect';

const GLYPHS = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ0123456789Z:.=*+-<>';
const COLUMNS = 8;
const ROWS = Math.ceil(GLYPHS.length / COLUMNS);

// Symbols are drawn once, at the exact size they are shown in, and then copied
// pixel by pixel. The picture itself stays as sharp as the camera: the symbols
// only decide where its light gets through.
const shader = `${CUT_OUT}${SKIN}
uniform sampler2D uGlyphs;
uniform sampler2D uSoft;
uniform vec2 uCell;        // size of a symbol in pixels
uniform vec2 uCorner0;     // the drawing's upper left corner in picture space

float glyph(ivec2 inside, float which) {
  ivec2 slot = ivec2(int(which) % ${COLUMNS}, int(which) / ${COLUMNS});
  return texelFetch(uGlyphs, slot * ivec2(uCell) + inside, 0).r;
}

vec3 effect(vec2 at) {
  vec2 pixel = floor((at - uCorner0) / uPixel);
  vec2 cell = floor(pixel / uCell);
  ivec2 inside = ivec2(pixel - cell * uCell);
  vec2 middle = uCorner0 + (cell + 0.5) * uCell * uPixel;

  // Features need more contrast than a camera gives: brightness is measured
  // against its surroundings, once for the symbol and once for every pixel.
  vec2 t = toTexture(at);
  vec2 soft = texture(uSoft, t).rg;
  float fine = luma(texture(uVideo, t).rgb);
  float who = person(middle);
  float skin = 0.0;
  for (int i = 0; i < 5; i++) skin += texture(uSoft, toTexture(uSkin[i])).g * 0.2;
  // As much light as it takes to show a face well.
  float gain = 0.58 / mix(0.55, clamp(skin, 0.14, 0.75), uHasSkin);
  float level = 0.16 + 0.62 * soft.g * gain;
  float tone = clamp(level + gain * (1.5 * (soft.r - soft.g) + 1.3 * (fine - soft.r)), 0.0, 1.2);
  tone = smoothstep(0.17, 0.95, tone);

  // Each column falls at its own pace.
  float pace = 7.0 + 12.0 * hash(vec2(cell.x, 3.0));
  float drop = fract((cell.y - uTime * pace) / 46.0 + hash(vec2(cell.x, 9.0)));
  float trail = pow(drop, 3.0);
  float head = step(1.0 - 1.0 / 46.0, drop);

  float change = floor(uTime * (1.2 + 5.0 * hash(cell)) + hash(cell + 5.0) * 9.0);
  float mark = glyph(inside, floor(hash(cell + change * 0.37) * ${GLYPHS.length}.0));

  float light = mix(0.10 + 0.55 * trail, 0.13 + tone * (1.25 + 0.4 * trail), who);
  vec3 green = mix(vec3(0.00, 0.62, 0.22), vec3(0.42, 1.0, 0.62), smoothstep(0.35, 1.25, light));
  vec3 c = vec3(0.0, 0.014, 0.008);
  // A little of the picture glows between the symbols, so a face reads as one.
  c += vec3(0.0, 0.31, 0.125) * tone * tone * who;
  c += green * mark * light;
  return mix(c, vec3(0.86, 1.0, 0.92), mark * head * mix(0.55, 1.0, who));
}`;

export const rain: EffectKind = {
  id: 'rain',
  name: 'Code rain',
  hint: 'You, made of falling symbols',
  needs: ['face', 'person'],
  create(gl, stage) {
    const cutout = new Cutout(gl, stage);
    const soft = new SoftLuma(gl, stage, [1.1, 9]);
    const glyphs = makeTexture(gl, { filter: gl.NEAREST });
    let cell = [0, 0];

    /** Draws every symbol at this height in pixels. */
    const write = (height: number) => {
      const width = Math.round(height * 0.68);
      cell = [width, height];
      const sheet = Object.assign(document.createElement('canvas'), { width: width * COLUMNS, height: height * ROWS });
      const ctx = sheet.getContext('2d')!;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, sheet.width, sheet.height);
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 ${Math.round(height * 0.86)}px "Hiragino Kaku Gothic ProN", "Yu Gothic", "Noto Sans JP", monospace`;
      [...GLYPHS].forEach((symbol, i) => {
        ctx.save();
        ctx.translate((i % COLUMNS) * width + width / 2, Math.floor(i / COLUMNS) * height + height / 2);
        // Mirrored, as in the film.
        ctx.scale(-1, 1);
        ctx.fillText(symbol, 0, height * 0.04, width);
        ctx.restore();
      });
      gl.bindTexture(gl.TEXTURE_2D, glyphs);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, sheet);
    };

    return {
      shader,
      prepare() {
        const height = Math.max(9, Math.round(Math.min(stage.canvas.width, stage.canvas.height) * 0.0128));
        if (height !== cell[1]) write(height);
        cutout.update();
        soft.update(540);
      },
      uniforms: ({ tracking: { face } }) => ({ ...cutout.uniforms(), ...skinOf(face), uCell: cell, uCorner0: [stage.view[0], stage.view[1]] }),
      textures: () => ({ ...cutout.textures(), uGlyphs: [glyphs], uSoft: [soft.texture] }),
    };
  },
};
