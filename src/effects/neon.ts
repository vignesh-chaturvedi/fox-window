import { BROWS, EYES, LIPS, NOSE, OVAL } from '../face/curves';
import { contains, type Point } from '../gesture/geometry';
import { CUT_OUT, Cutout } from '../render/cutout';
import { FaceMesh } from '../render/face-mesh';
import { Lines } from '../render/lines';
import { Strokes, STROKES } from '../render/strokes';
import type { EffectKind } from './effect';

const FLAT = `#version 300 es
precision highp float;
out vec4 oColour;
void main() { oColour = vec4(1); }`;

const shader = `${CUT_OUT}${STROKES}
uniform sampler2D uEdges;
uniform float uRows;
uniform sampler2D uFace;

// A glass tube lit from within: a hard outside edge, white hot in the middle.
void tube(inout vec3 c, float far, float thick, vec3 colour) {
  float cover = clamp(0.5 + (thick - far) / uPixel, 0.0, 1.0);
  vec3 light = mix(colour, vec3(1.0), 0.94 * smoothstep(0.78, 0.12, far / max(thick, 1e-5)));
  c = mix(c, light, cover);
}
vec3 glow(float far, vec3 colour) {
  return colour * (0.34 * exp(-far / 0.0034) + 0.09 * exp(-far / 0.0130));
}

const vec3 PINK = vec3(1.0, 0.10, 0.40), CYAN = vec3(0.08, 0.78, 1.0), VIOLET = vec3(0.50, 0.22, 1.0), BLUE = vec3(0.10, 0.34, 1.0);

vec3 effect(vec2 at) {
  float who = person(at);
  // A dark wall that catches a little of the light.
  vec3 c = vec3(0.010, 0.008, 0.024) + vec3(0.030, 0.022, 0.070) * luma(camera(at)) * mix(0.5, 1.0, who);

  vec3 near_ = toStrokes(at);
  float closest = min(near_.r, min(near_.g, near_.b));

  // Everything that has no points of its own: hair, hands, clothes, glasses.
  vec4 edge = texture(uEdges, toTexture(at));
  float face = texture(uFace, vec2(at.x - uStrokesView.x, uStrokesView.y + uStrokesView.w - at.y) / uStrokesView.zw).r;
  float needed = mix(0.034, 0.090, face) + 0.06 * (1.0 - who);
  float sure = smoothstep(needed, needed * 2.4, edge.b) * smoothstep(0.006, 0.013, closest);
  float far = length(edge.rg) / uRows;
  float drift = 0.5 + 0.5 * sin(at.y * 3.4 + at.x * 1.7 - uTime * 0.25);
  vec3 colour = mix(mix(BLUE, VIOLET, drift), VIOLET, face);
  c += glow(far, colour) * sure * 0.8;
  tube(c, far, mix(-uPixel, 0.0021, sure), colour);

  // One tube hums now and then, as they do.
  float hum = 1.0 - 0.45 * step(0.975, noise(vec2(uTime * 9.0, 3.0))) * step(0.5, fract(uTime * 21.0));
  c += glow(near_.b, CYAN) + glow(near_.g, VIOLET) * 0.9 + glow(near_.r, PINK) * hum;
  tube(c, near_.b, 0.0027, CYAN);
  tube(c, near_.g, 0.0025, VIOLET);
  tube(c, near_.r, 0.0027, mix(PINK * 0.5, PINK, hum));
  return c;
}`;

/** The part of an iris that is not under a lid, as pieces of its circle. */
const irisOf = (p: Float32Array, iris: number, lids: readonly Point[]): Point[][] => {
  const [x, y] = [p[iris * 3]!, p[iris * 3 + 1]!];
  const r = [1, 2, 3, 4].reduce((sum, k) => sum + Math.hypot(p[(iris + k) * 3]! - x, p[(iris + k) * 3 + 1]! - y) / 4, 0);
  const pieces: Point[][] = [[]];
  // Starting at the top, which is nearly always hidden, keeps each side whole.
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * Math.PI * 2 - Math.PI / 2;
    const at = { x: x + Math.cos(a) * r, y: y + Math.sin(a) * r };
    if (contains(lids, at)) pieces.at(-1)!.push(at);
    else if (pieces.at(-1)!.length) pieces.push([]);
  }
  return pieces.filter((piece) => piece.length > 2);
};

export const neon: EffectKind = {
  id: 'neon',
  name: 'Neon',
  hint: 'Bent glass tubes',
  needs: ['face', 'person'],
  create(gl, stage) {
    const cutout = new Cutout(gl, stage);
    const lines = new Lines(gl, stage, 640);
    const strokes = new Strokes(gl, stage);
    const inside = new FaceMesh(gl, stage, FLAT);
    return {
      shader,
      prepare({ tracking: { face }, view }) {
        cutout.update();
        lines.update(view.corners);
        strokes.begin();
        if (face) {
          const p = face.points;
          const at = (list: readonly number[]) => list.map((i) => ({ x: p[i * 3]!, y: p[i * 3 + 1]! }));
          strokes.curve(at(LIPS.outer), 0, true);
          strokes.curve(at(LIPS.inner), 0, true);
          strokes.curve(at(NOSE.base), 0);
          for (const { upper, lower, iris } of EYES) {
            const lids = at([...upper, ...lower.slice(1, -1).toReversed()]);
            strokes.curve(lids, 2, true);
            if (p.length > iris * 3) for (const piece of irisOf(p, iris, lids)) strokes.curve(piece, 2);
          }
          for (const { upper, lower } of BROWS) strokes.curve(at([...upper, ...lower.toReversed()]), 1, true);
          strokes.curve(at(OVAL.slice(5, 32)), 2);
        }
        strokes.draw(view.corners);
        inside.draw(face, view.corners, {}, 0.25);
      },
      uniforms: () => ({ ...cutout.uniforms(), ...strokes.uniforms(), uRows: lines.height }),
      textures: () => ({ ...cutout.textures(), ...strokes.textures(), uEdges: [lines.edges], uFace: [inside.target.texture] }),
    };
  },
};
