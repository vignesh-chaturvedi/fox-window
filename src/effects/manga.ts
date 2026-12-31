import { BROWS, EYES } from '../face/curves';
import { SKIN, skinOf } from '../face/skin';
import type { Face } from '../tracking/types';
import { CUT_OUT, Cutout } from '../render/cutout';
import { SoftLuma } from '../render/blur';
import { Lines } from '../render/lines';
import type { Effect, EffectKind } from './effect';

// Pen lines come from the flowing lines of the picture. Tone is laid on the way
// an assistant does it: flat sheets of dots, solid black, or nothing at all.
const shader = `${CUT_OUT}${SKIN}
uniform sampler2D uPen;
uniform sampler2D uSoft;
uniform vec2 uFocus;       // where the speed lines point
uniform float uSpare;      // radius around it that stays clear
uniform float uHasFace;
uniform vec2 uRing[64];    // 16 points around each eye, then 16 around each brow
uniform vec4 uIris[2];     // middle, radius, and half the width of the eye

float pen(vec2 at) { return texture(uPen, toTexture(at)).g; }
float shade(vec2 at) {
  vec2 t = toTexture(at);
  return mix(texture(uSoft, t).r, texture(uPen, t).r, 0.35);
}
// Which side of the limit is this value on? The step is one pixel wide.
float sharp(float value, float limit, float slope) { return clamp(0.5 + (value - limit) / max(slope * uPixel, 1e-5), 0.0, 1.0); }

float dots(vec2 at, float size, float share) {
  vec2 p = mat2(0.7071, 0.7071, -0.7071, 0.7071) * at / size;
  float r = length(fract(p) - 0.5) - sqrt(share / 3.1416);
  return clamp(0.5 - r * size / uPixel, 0.0, 1.0);
}

// Distance to the edge of a ring of points, negative inside.
float ring(vec2 p, int first, int count) {
  float best = 1e9, side = 1.0;
  for (int i = 0; i < count; i++) {
    vec2 a = uRing[first + i], b = uRing[first + (i + 1) % count], edge = b - a, to = p - a;
    vec2 gap = to - edge * clamp(dot(to, edge) / max(dot(edge, edge), 1e-9), 0.0, 1.0);
    best = min(best, dot(gap, gap));
    bvec3 c = bvec3(p.y >= a.y, p.y < b.y, edge.x * to.y > edge.y * to.x);
    if (all(c) || all(not(c))) side = -side;
  }
  return side * sqrt(best);
}
float under(float value) { return clamp(0.5 - value / uPixel, 0.0, 1.0); }

// Eyes and brows are drawn from tracked points, since a reader looks there first.
float features(float page, vec2 at) {
  for (int k = 0; k < 2; k++) {
    vec4 iris = uIris[k];
    vec2 to = at - iris.xy;
    if (dot(to, to) < iris.w * iris.w * 3.0) {
      float lid = ring(at, k * 16, 16), far = length(to), r = iris.z * 1.10;
      // A dark rim, a pupil, shade from the lid above, and one bright spark.
      float dark = max(under(far - r * 0.46), under(far - r) * under(r * 0.80 - far));
      dark = max(dark, under(far - r) * under(to.y + r * 0.22));
      dark = max(dark, under(far - r) * dots(at, 0.0044, 0.30));
      dark *= 1.0 - under(length(to - r * vec2(-0.36, -0.36)) - r * 0.24);
      page = mix(page, 1.0 - dark, under(lid));
      // Lashes: heavy on top and towards the outside, a hairline below.
      float outer = smoothstep(-0.9, 1.0, to.x / iris.w * (k == 0 ? -1.0 : 1.0));
      float heavy = to.y < r * 0.25 ? mix(0.055, 0.15, outer) * iris.w : 0.022 * iris.w;
      page = min(page, 1.0 - under(abs(lid) - heavy));
    }
    vec2 brow = (uRing[32 + k * 16] + uRing[39 + k * 16]) * 0.5;
    if (length(at - brow) < iris.w * 2.4) page = min(page, 1.0 - under(ring(at, 32 + k * 16, 16)));
  }
  return page;
}

float rays(vec2 away, float count, float seed) {
  float turn = atan(away.y, away.x) / 6.28318 * count, far = length(away);
  float id = floor(turn), across = abs(fract(turn) - 0.5);
  float start = uSpare * (1.05 + 1.1 * hash(vec2(id, seed)));
  // Each one is a wedge: a point that opens towards the edge of the page.
  float width = (0.08 + 0.62 * pow(hash(vec2(id, seed + 3.0)), 2.0)) * (1.0 - start / max(far, start));
  return clamp(0.5 - (across - width) * 6.28318 * far / count / uPixel, 0.0, 1.0) * step(start, far) * step(0.25, hash(vec2(id, seed + 7.0)));
}

vec3 effect(vec2 at) {
  vec2 x = vec2(uPixel, 0.0), y = x.yx;
  float who = smoothstep(0.3, 0.7, person(at));

  // The page behind: speed lines that change twelve times a second. The figure is
  // cut out with a white rim, as if pasted on.
  float back = 1.0;
  if (who < 0.996) {
    float beat = mod(floor(uTime * 12.0), 64.0), around = 0.0;
    vec2 away = at - uFocus;
    for (int i = 0; i < 12; i++) {
      float a = float(i) * 0.5236;
      around = max(around, person(at + 0.0042 * vec2(cos(a), sin(a))));
    }
    back = max(1.0 - max(rays(away, 150.0, beat), rays(away, 47.0, beat + 100.0)), around * uHasPerson);
  }

  // How bright is skin in this light? All tones are measured against that.
  float skin = 0.0;
  for (int i = 0; i < 5; i++) skin += texture(uSoft, toTexture(uSkin[i])).g * 0.2;
  skin = mix(0.55, clamp(skin, 0.12, 0.85), uHasSkin);

  float light = shade(at) / skin;
  float slope = length(vec2(shade(at + x * 1.5) - shade(at - x * 1.5), shade(at + y * 1.5) - shade(at - y * 1.5))) / (3.0 * uPixel) / skin;
  float page = 1.0 - dots(at, 0.0056, 0.20) * (1.0 - sharp(light, 0.74, slope));
  page = min(page, 1.0 - dots(at, 0.0056, 0.52) * (1.0 - sharp(light, 0.50, slope)));
  page = min(page, sharp(light, 0.30, slope));

  float ink = pen(at);
  float steep = length(vec2(pen(at + x) - pen(at - x), pen(at + y) - pen(at - y))) / (2.0 * uPixel);
  const float LIMIT = 0.0150;
  page = min(page, sharp(ink, -LIMIT, steep));
  // Light catches on the hair: thin lines that are left white in the black.
  page = max(page, sharp(ink, 0.0200, steep) * (1.0 - sharp(light, 0.50, slope)));

  if (uHasFace > 0.5) page = features(page, at);

  page = mix(back, page, who);

  // Every panel has a border.
  float edge = -windowEdge(at) / uPixel;
  page = min(page, 1.0 - clamp(edge - 2.0, 0.0, 1.0) * clamp(6.0 - edge, 0.0, 1.0));
  return mix(vec3(0.030, 0.028, 0.040), vec3(0.990, 0.984, 0.966), page);
}`;

/** Thickness of a brush stroke for a brow, from the temple to the nose. */
const BRUSH = [0.08, 0.6, 0.95, 1.05, 1, 0.94, 0.8, 0.3];

/** A brow as one stroke of the brush: a ring of 16 points. */
const browOf = (at: (i: number) => number[], { upper, lower }: { upper: readonly number[]; lower: readonly number[] }) => {
  const rail = (list: readonly number[], t: number) => {
    const i = Math.min(list.length - 2, Math.floor(t));
    const [a, b] = [at(list[i]!), at(list[i + 1]!)];
    return [0, 1].map((k) => a[k]! + (b[k]! - a[k]!) * (t - i));
  };
  const sides = BRUSH.map((full, i) => {
    const t = (i / (BRUSH.length - 1)) * (upper.length - 1);
    const [u, l] = [rail(upper, t), rail(lower, t)];
    return [1, -1].map((side) => [0, 1].map((k) => (u[k]! + l[k]!) / 2 + ((u[k]! - l[k]!) / 2) * side * full));
  });
  return [...sides.map(([top]) => top!), ...sides.toReversed().map(([, bottom]) => bottom!)].flat();
};

/** Lids, brows and irises, as the shader wants them. */
const features = ({ points: p }: Face) => {
  const at = (i: number) => [p[i * 3]!, p[i * 3 + 1]!];
  const lids = EYES.flatMap(({ upper, lower }) => [...upper, ...lower.slice(1, -1).toReversed()].flatMap(at));
  const irises = EYES.map(({ iris, upper }) => {
    const [x = 0, y = 0] = at(iris);
    const radius = [1, 2, 3, 4].reduce((sum, k) => sum + Math.hypot(p[(iris + k) * 3]! - x, p[(iris + k) * 3 + 1]! - y) / 4, 0);
    const [a, b] = [at(upper[0]!), at(upper.at(-1)!)];
    return [x, y, radius, Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!) / 2];
  });
  return { uRing: [...lids, ...BROWS.flatMap((brow) => browOf(at, brow))], uIris: irises.flat() };
};

export const manga: EffectKind = {
  id: 'manga',
  name: 'Manga',
  hint: 'Pen lines, screentone and speed lines',
  needs: ['face', 'person'],
  create(gl, stage): Effect {
    const cutout = new Cutout(gl, stage);
    const lines = new Lines(gl, stage);
    const soft = new SoftLuma(gl, stage, [1.6, 5]);
    return {
      shader,
      prepare({ view }) {
        cutout.update();
        lines.update(view.corners);
        soft.update(360);
      },
      textures: () => ({ ...cutout.textures(), uPen: [lines.strokes], uSoft: [soft.texture] }),
      uniforms({ tracking: { face }, view }) {
        const c = view.corners;
        const middle = [(c[0].x + c[1].x + c[2].x + c[3].x) / 4, (c[0].y + c[1].y + c[2].y + c[3].y) / 4];
        if (!face) return { ...cutout.uniforms(), ...skinOf(null), uHasFace: 0, uFocus: middle, uSpare: 0.16 };
        const p = face.points;
        const tall = Math.hypot(p[30]! - p[456]!, p[31]! - p[457]!);
        const drawn = p.length > 478 * 3 - 1 ? { uHasFace: 1, ...features(face) } : { uHasFace: 0 };
        return { ...cutout.uniforms(), ...skinOf(face), ...drawn, uFocus: [p[168 * 3]!, p[168 * 3 + 1]!], uSpare: tall * 0.55 };
      },
    };
  },
};
