import { SoftLuma } from '../render/blur';
import type { Effect, EffectKind } from './effect';

// Ink lines come from the difference between two blurs (XDoG, Winnemöller et
// al. 2012). Tone is printed as dots, and lines rush in from the paper's edge.
const shader = `
uniform sampler2D uSoft;
uniform vec2 uFocus;       // where the speed lines point
uniform float uSpare;      // radius around it that stays clear

vec2 soft(vec2 at) { return texture(uSoft, toTexture(at)).rg; }

float dots(vec2 at, float tone) {
  const float size = 0.0085;
  vec2 p = mat2(0.7071, 0.7071, -0.7071, 0.7071) * at / size;
  float r = length(fract(p) - 0.5);
  float want = sqrt(1.0 - tone) * 0.72;
  float edge = uPixel / size;
  return smoothstep(want - edge, want + edge, r);
}

vec3 effect(vec2 at) {
  vec2 s = soft(at);
  float sharp = s.r * 1.0 + 9.0 * (s.r - s.g);
  float line = smoothstep(0.02, 0.32, sharp + 0.12);
  // A fixed step count gives the flat greys of cheap print.
  float tone = smoothstep(0.1, 0.78, s.g);
  float ink = tone < 0.16 ? 0.0 : tone > 0.62 ? 1.0 : dots(at, 0.25 + tone * 0.85);
  float page = min(ink, line);

  vec2 away = at - uFocus;
  float angle = atan(away.y, away.x), far = length(away);
  float beat = floor(uTime * 12.0);
  float streak = noise(vec2(angle * 34.0, beat * 7.3)) * 0.7 + noise(vec2(angle * 90.0, beat * 3.1)) * 0.3;
  float reach = uSpare * (1.15 + 0.75 * hash(vec2(floor(angle * 22.0), beat)));
  float rush = smoothstep(0.60, 0.70, streak) * smoothstep(reach, reach * 1.35, far);
  page = mix(page, 0.0, rush);

  vec3 paper = vec3(0.985, 0.975, 0.945) - 0.025 * noise(at * 260.0);
  return mix(vec3(0.045, 0.04, 0.06), paper, page);
}`;

export const manga: EffectKind = {
  id: 'manga',
  name: 'Manga',
  hint: 'Ink, dots and speed lines',
  needs: ['face'],
  create(gl, stage): Effect {
    const soft = new SoftLuma(gl, stage);
    return {
      shader,
      prepare: () => soft.update(),
      textures: () => ({ uSoft: [soft.texture] }),
      uniforms({ tracking: { face }, view }) {
        const c = view.corners;
        const middle = [(c[0].x + c[1].x + c[2].x + c[3].x) / 4, (c[0].y + c[1].y + c[2].y + c[3].y) / 4];
        if (!face) return { uFocus: middle, uSpare: 0.16 };
        const p = face.points;
        const tall = Math.hypot(p[30]! - p[456]!, p[31]! - p[457]!);
        return { uFocus: [p[168 * 3]!, p[168 * 3 + 1]!], uSpare: tall * 0.5 };
      },
    };
  },
};
