import { SKIN, skinOf } from '../../face/skin';
import { centre, mix, type Point } from '../../gesture/geometry';
import { SoftLuma } from '../../render/blur';
import { CUT_OUT, Cutout } from '../../render/cutout';
import { FaceMesh } from '../../render/face-mesh';
import { makeTexture } from '../../render/gl';
import type { Colour, Ink } from '../../render/ink';
import type { EffectFrame, EffectKind } from '../effect';
import thermalSource from './thermal.glsl?raw';
import { paintWarmth } from './warmth';

const WARMTH = `#version 300 es
precision highp float;
in vec2 vSpot;
out vec4 oColour;
uniform sampler2D uPaint;
void main() { oColour = vec4(texture(uPaint, vec2(vSpot.x, 1.0 - vSpot.y)).rg, 0.0, 1.0); }`;

const WHITE: Colour = [1, 1, 1, 1];
/** Degrees at both ends of the scale. A normal camera cannot feel heat, so all of this is for show. */
const COLDEST = 18;
const HOTTEST = 38;

/** Both ends of the colour scale, along the right side of the window, or none if there is no room. */
const barOf = (corners: readonly Point[]): readonly [Point, Point] | null => {
  const middle = centre(corners);
  const sides = corners.map((a, i) => [a, corners[(i + 1) % 4]!] as const);
  const [a, b] = sides.toSorted(([p, q], [r, s]) => r.x + s.x - p.x - q.x)[0]!;
  const [top, bottom] = a.y < b.y ? [a, b] : [b, a];
  if (bottom.y - top.y < 0.26 || Math.abs(top.x - bottom.x) > bottom.y - top.y) return null;
  const inwards = (p: Point) => ({ x: p.x + Math.sign(middle.x - p.x) * 0.035, y: p.y });
  return [inwards(mix(top, bottom, 0.14)), inwards(mix(top, bottom, 0.86))];
};

export const thermal: EffectKind = {
  id: 'thermal',
  name: 'Thermal',
  hint: 'Like a heat camera, down to a cold nose',
  needs: ['face', 'person'],
  create(gl, stage) {
    const cutout = new Cutout(gl, stage);
    const soft = new SoftLuma(gl, stage, [1.4, 7]);
    const face = new FaceMesh(gl, stage, WARMTH);
    const paint = makeTexture(gl);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, paintWarmth());
    let bar: readonly [Point, Point] | null = null;

    return {
      shader: `${CUT_OUT}${SKIN}\n${thermalSource}`,
      prepare({ tracking, view }: EffectFrame) {
        cutout.update();
        soft.update(540);
        face.draw(tracking.face, view.corners, {}, 0.5, { uPaint: paint });
        bar = view.fullness > 0 ? null : barOf(view.corners);
      },
      write(ink: Ink, { tracking, view, time }: EffectFrame) {
        const { unit, lineHeight } = ink;
        if (bar && ink.isRoomy && view.openness > 0.9) {
          for (const [end, words, side] of [[bar[0], HOTTEST, -1], [bar[1], COLDEST, 1]] as const) {
            const text = `${words}°`;
            const at = ink.toPixels(end);
            ink.text({ x: at.x - ink.measure(text) / 2, y: at.y + side * (lineHeight / 2 + 8 * unit) - lineHeight / 2 }, text, WHITE, 'within');
          }
        }
        if (!tracking.face) return;
        // Fever is measured at the inner corner of an eye, so that is where the mark goes.
        const p = tracking.face.points;
        const at = ink.toPixels({ x: p[133 * 3]!, y: p[133 * 3 + 1]! });
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const from = (k: number) => ({ x: at.x + dx * k * unit, y: at.y + dy * k * unit });
          ink.line(from(8), from(22), 2, WHITE, { rim: 1.2, side: 'within' });
        }
        ink.dot(at, 2.2, WHITE, 0, { rim: 1.2, side: 'within' });
        if (!ink.isRoomy) return;
        const degrees = (36.4 + 0.15 * Math.sin(time * 0.7) + 0.06 * Math.sin(time * 2.3)).toFixed(1);
        ink.tag({ x: at.x + 20 * unit, y: at.y - lineHeight - 16 * unit }, `${degrees}°`, WHITE, 'within');
      },
      uniforms: ({ tracking }) => ({
        ...cutout.uniforms(),
        ...skinOf(tracking.face),
        uWarmthView: stage.view,
        uBar: bar ? bar.flatMap(({ x, y }) => [x, y]) : [0, 0, 0, 1],
        uBarWide: bar ? 0.0055 : 0,
      }),
      textures: () => ({ ...cutout.textures(), uSoft: [soft.texture], uWarmth: [face.target.texture] }),
    };
  },
};
