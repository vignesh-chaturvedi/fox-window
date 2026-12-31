import { BROWS, EYES, LIPS, NOSE, OVAL } from '../../face/curves';
import { contains, type Point } from '../../gesture/geometry';
import { SoftLuma } from '../../render/blur';
import { CUT_OUT, Cutout } from '../../render/cutout';
import { FaceMesh } from '../../render/face-mesh';
import type { GL } from '../../render/gl';
import type { Colour, Ink } from '../../render/ink';
import type { Stage } from '../../render/stage';
import type { Effect, EffectFrame, EffectKind } from '../effect';
import meshSource from './mesh.glsl?raw';
import { readings, sweep } from './readings';
import scanSource from './scan.glsl?raw';

const POINTS = 468;
const LINE: Colour = [0.93, 0.99, 1, 1];
const DOT: Colour = [1, 1, 1, 1];
const MARK: Colour = [1, 0.42, 0.24, 1];
const WORDS: Colour = [0.86, 0.95, 1, 1];

/** Writes the readings beside the face, on whichever side the window leaves room. */
const label = (ink: Ink, at: readonly Point[], corners: readonly Point[], lines: readonly string[]) => {
  const [width, height, gap] = [ink.measure('PITCH +00.0'), lines.length * ink.lineHeight, 34 * ink.unit];
  for (const [edge, side] of [[356, 1], [127, -1]] as const) {
    const from = at[edge]!;
    const box = { x: side > 0 ? from.x + gap : from.x - gap - width, y: from.y - height * 0.3 };
    const pad = 10 * ink.unit;
    const spots = [[-pad, -pad], [width + pad, -pad], [-pad, height + pad], [width + pad, height + pad]].map(([dx, dy]) => ({ x: box.x + dx!, y: box.y + dy! }));
    if (!spots.every((spot) => contains(corners, spot))) continue;
    const near = side > 0 ? box.x - 8 * ink.unit : box.x + width + 8 * ink.unit;
    ink.line(from, { x: near, y: from.y }, 1.5, MARK);
    ink.dot(from, 4, MARK);
    ink.line({ x: near, y: box.y }, { x: near, y: box.y + height }, 1.5, MARK);
    lines.forEach((text, i) => ink.text({ x: box.x, y: box.y + i * ink.lineHeight }, text, WORDS, 'within'));
    return;
  }
};

export const scan: EffectKind = {
  id: 'scan',
  name: 'Scan',
  hint: 'Your face, measured point by point',
  needs: ['face', 'person'],
  create(gl: GL, stage: Stage): Effect {
    const cutout = new Cutout(gl, stage);
    const soft = new SoftLuma(gl, stage, [1.5, 7]);
    const mesh = new FaceMesh(gl, stage, meshSource);
    let began = 0;
    let line = { at: 0, busy: false };
    let words: string[] = [];
    let wrote = 0;

    return {
      shader: `${CUT_OUT}\n${scanSource}`,
      prepare({ tracking: { face }, view, time }: EffectFrame) {
        if (view.event === 'opened') began = time;
        cutout.update();
        soft.update(270);
        const heights = view.corners.map(({ y }) => y);
        const [top, bottom] = face ? [face.points[31]! - 0.02, face.points[457]! + 0.02] : [Math.min(...heights), Math.max(...heights)];
        const { share, busy } = sweep(time - began);
        line = { at: top + (bottom - top) * share, busy };
        mesh.draw(face, view.corners, { uSweep: line.at, uPixel: stage.pixel });
      },
      write(ink: Ink, { tracking: { face }, view, time }: EffectFrame) {
        if (!face) return;
        const p = face.points;
        const done = (i: number) => p[i * 3 + 1]! < line.at;
        const at = Array.from({ length: p.length / 3 }, (_, i) => ink.toPixels({ x: p[i * 3]!, y: p[i * 3 + 1]! }));
        const curve = (list: readonly number[], width: number, closed = false) => {
          for (let i = closed ? 0 : 1; i < list.length; i++) {
            const [a, b] = [list[(i || list.length) - 1]!, list[i]!];
            if (done(a) && done(b)) ink.line(at[a]!, at[b]!, width, LINE, { side: 'within' });
          }
        };
        for (const { upper, lower } of [...EYES, ...BROWS]) {
          curve(upper, 2.2);
          curve(lower, 1.5);
        }
        curve(LIPS.outer, 2, true);
        curve(LIPS.inner, 1.5, true);
        curve(OVAL, 1.6, true);
        curve(NOSE.bridge, 1.5);
        curve(NOSE.base, 1.5);
        for (let i = 0; i < POINTS; i++) if (done(i)) ink.dot(at[i]!, 1.7, DOT, 0, { side: 'within' });

        // Eyes get a target each, because they are what a scanner locks on to.
        for (const { iris } of EYES) {
          if (!done(iris) || !at[iris + 4]) continue;
          const c = at[iris]!;
          const r = [1, 2, 3, 4].reduce((sum, k) => sum + Math.hypot(at[iris + k]!.x - c.x, at[iris + k]!.y - c.y) / 4, 0) / ink.unit;
          ink.dot(c, r, MARK, 1.8, { side: 'within' });
          ink.dot(c, 2.2, MARK, 0, { side: 'within' });
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
            const from = (k: number) => ({ x: c.x + dx * r * k * ink.unit, y: c.y + dy * r * k * ink.unit });
            ink.line(from(1.25), from(1.75), 1.8, MARK, { side: 'within' });
          }
        }
        if (line.busy || !ink.isRoomy) return;
        // Numbers that change sixty times a second cannot be read.
        if (time - wrote > 0.12) {
          wrote = time;
          words = readings(face);
        }
        if (line.at > p[457]!) label(ink, at, view.corners.map((corner) => ink.toPixels(corner)), words);
      },
      uniforms: () => ({ ...cutout.uniforms(), uMeshView: stage.view, uSweep: line.at, uBusy: line.busy ? 1 : 0 }),
      textures: () => ({ ...cutout.textures(), uSoft: [soft.texture], uMesh: [mesh.target.texture] }),
    };
  },
};
