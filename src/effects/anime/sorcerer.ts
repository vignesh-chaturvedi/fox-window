import type { V3 } from '../vector';
import { comb, sprout } from './hair';
import { drawFace } from './ink';
import type { Look } from './painter';
import { HEAD_MIDDLE } from './rig';
import { dice, lock, type Pulls, type Sculpture } from './sculpture';

const HEAD: Pulls = [[2, 255]];
const DEG = Math.PI / 180;
/** Which spring a lock hangs on: front, back, left or right. */
const groupOf = (around: number) => {
  const a = Math.abs(around);
  return a < 55 * DEG ? 0 : a > 125 * DEG ? 1 : around > 0 ? 2 : 3;
};

const hair = (into: Sculpture) => {
  const roll = dice(23);
  const give = (r: number) => (roll() * 2 - 1) * r;
  const add = (around: number, path: V3[], width: number, { twist = 0, blunt = 2.6, thick = 0.36 } = {}) =>
    lock(into, { path, width, thick: width * thick, from: HEAD_MIDDLE, pulls: HEAD, seed: roll(), group: groupOf(Math.atan2(Math.sin(around), Math.cos(around))), twist, blunt });
  /** Combed away from the crown. */
  const combed = (degrees: number, from: number, to: number, width: number, { lift = 1, flick = 1, bend = 0, root = 0.25, rise = 0, blunt = 2.6 } = {}) => {
    const around = degrees * DEG;
    add(around, comb({ around, from, to, lift, flick, bend: bend * DEG, root, rise }), width, { blunt });
  };
  // Below everything: a layer that hides the head.
  into.piece('under', () => {
    for (let i = 0; i < 17; i++) combed(58 + i * 15.25 + give(3), 3, 22.5 + give(1.5) + (i > 4 && i < 12 ? 4 : 0), 5, { lift: 0.1, flick: -0.2 });
    for (const [a, to] of [[-40, 18.5], [-24, 17.4], [-8, 17], [8, 17], [24, 17.4], [40, 18.5]] as const) combed(a, 3, to, 5, { lift: 0.2, flick: 0 });
  });
  into.piece('hair', () => {
    // Sides and back, layer over layer, with tips that kick out.
    for (let i = 0; i < 11; i++) combed(80 + i * 20 + give(5), 5, 26 + give(2), 5.2, { lift: 0.9, flick: 2.4 + give(0.9), bend: give(9), rise: 0.6 });
    for (let i = 0; i < 11; i++) combed(68 + i * 22.4 + give(6), 3.5, 21.6 + give(1.6), 5.4, { lift: 1.9, flick: 3.8 + give(1), bend: give(12), rise: 1.4 });
    for (let i = 0; i < 10; i++) combed(58 + i * 27 + give(7), 2, 17 + give(1.5), 5.4, { lift: 2.6, flick: 4.6 + give(1.1), bend: give(14), root: 1, rise: 2.2 });
    for (let i = 0; i < 8; i++) combed(48 + i * 38 + give(8), 0.5, 11.5 + give(1.4), 5.2, { lift: 2.8, flick: 4.8 + give(1), bend: give(18), root: 2, rise: 2.6, blunt: 2.2 });
    // The fringe parts a little to one side and falls away from there.
    const fringe: [degrees: number, to: number, width: number, lift: number, flick: number, bend: number][] = [
      [-76, 28.4, 4.4, 1.2, 1.2, 6], [76, 29, 4.4, 1.2, 1.2, -5],
      [-56, 26.2, 4.9, 1.8, 1.8, -9], [58, 26.8, 4.9, 1.8, 1.8, 8],
      [-35, 23.4, 5.2, 2.4, 1.9, -15], [40, 24, 5.2, 2.4, 1.9, 14],
      [-6, 24.2, 4.6, 2.7, 0.7, 10], [17, 22.4, 5.2, 2.8, 1.5, 15],
      [-21, 21.2, 4.2, 3.2, 2.2, -20], [5, 20.8, 3.6, 3.4, 1.8, -12],
    ];
    for (const [a, to, width, lift, flick, bend] of fringe) combed(a, 1.2, to, width, { lift, flick, bend, root: 1.4 });
    // A few stand up at the top.
    for (const [a, up, long, side] of [[-20, 80, 7.5, -0.5], [35, 76, 8, 0.7], [150, 72, 8.5, 0.35], [-140, 74, 8, -0.4], [180, 58, 9, 0]] as const) {
      const around = a * DEG;
      add(around, sprout({ around, up: up * DEG, towards: [side, 1, a > 90 || a < -90 ? -0.75 : 0.1], long, curl: [side * 3.5, -1.5, -1] }), 5, { blunt: 1.5, thick: 0.45 });
    }
    // Thin loose ones break up the outline.
    for (const [a, from, to, lift, flick, bend] of [[-46, 3, 22.4, 3.2, 3.6, -16], [50, 3, 23.4, 3.1, 3.4, 14], [0, 3, 26, 3, 0.8, 6]] as const) combed(a, from, to, 1.3, { lift, flick, bend });
  });
};

/** Silver hair, eyes like an eclipse, and a crack that lets the void through. */
export const sorcerer: Look = {
  build(into, base) {
    base.add(into, 'ears', { line: 0.6 });
    base.add(into, 'scalp', { line: 0 });
    base.add(into, 'neck', { line: ([, y]) => (y > 148 ? 0 : 0.8) });
    base.add(into, 'hood');
    base.add(into, 'laces', { swing: ([, y]) => Math.max(0, (142 - y) / 22) });
    base.add(into, 'top');
    base.add(into, 'hands');
    hair(into);
  },
  paint(ctx) {
    drawFace(ctx);
    // The void breaks through around one eye.
    const cracks: [width: number, points: [number, number][]][] = [
      [7, [[668, 598], [676, 626], [664, 648], [682, 684], [675, 712], [690, 748], [684, 786]]],
      [4.5, [[664, 648], [644, 668], [648, 694], [634, 716]]],
      [4, [[682, 684], [706, 700], [712, 726]]],
      [3, [[675, 712], [660, 734], [662, 752]]],
      [6, [[684, 498], [676, 468], [692, 440], [680, 410], [694, 372]]],
      [4, [[692, 440], [718, 424], [722, 398]]],
      [3.5, [[676, 468], [654, 452], [650, 432]]],
    ];
    for (const [glow, tone] of [[2.1, '#050'], [0.85, '#0c0']] as const) {
      ctx.fillStyle = tone;
      for (const [width, points] of cracks) {
        // Each piece is a sliver that runs out into a point.
        const last = points.length - 1;
        const edge = (side: number) =>
          points.map(([x, y], i): [number, number] => {
            const [p, q] = [points[Math.max(0, i - 1)]!, points[Math.min(last, i + 1)]!];
            const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
            const half = ((side * width * glow * (1 - i / last) ** 0.7) / 2 + side * (glow > 1 ? 1.2 : 0)) / Math.hypot(dx, dy);
            return [x - dy * half, y + dx * half];
          });
        ctx.beginPath();
        for (const [i, [x, y]] of [...edge(1), ...edge(-1).toReversed()].entries()) ctx[i ? 'lineTo' : 'moveTo'](x, y);
        ctx.fill();
      }
    }
  },
  layers: [
    { piece: 'skin', kind: 'skin', tones: ['#fdeee6', '#f0a58f', '#c994a6', '#d97a78', '#8f7cff', '#000000'], ink: '#4a2438' },
    { piece: 'ears', kind: 'skin', tones: ['#fdeee6', '#f0a58f', '#c994a6', '#d97a78', '#8f7cff', '#000000'], ink: '#4a2438' },
    { piece: 'neck', kind: 'skin', tones: ['#fdeee6', '#f0a58f', '#c994a6', '#d97a78', '#8f7cff', '#000000'], ink: '#4a2438' },
    { piece: 'hands', kind: 'skin', tones: ['#fdeee6', '#f0a58f', '#c994a6', '#d97a78', '#8f7cff', '#000000'], ink: '#4a2438' },
    { piece: 'white', kind: 'white', tones: ['#f8fbff', '#f8fbff', '#b4bfe6', '#000000', '#000000', '#000000'] },
    { piece: 'iris', kind: 'iris', tones: ['#c4fbff', '#2aa8ff', '#1a3fd0', '#0a1240', '#000000', '#000000'], veil: 0.35 },
    { piece: 'mouth', kind: 'mouth', tones: ['#ffffff', '#000000', '#a8475a', '#4a1428', '#000000', '#000000'], ink: '#3a1a30' },
    { piece: 'line', kind: 'line', row: 0, tones: ['#20193c', '#000000', '#000000', '#000000', '#000000', '#000000'], veil: 0.45 },
    { piece: 'lash', kind: 'line', row: 1, tones: ['#8a5f7c', '#000000', '#000000', '#000000', '#000000', '#000000'] },
    { piece: 'brow', kind: 'line', row: 2, tones: ['#000000', '#5b689f', '#000000', '#000000', '#000000', '#000000'], veil: 0.5 },
    { piece: 'scalp', kind: 'hair', tones: ['#7480ba', '#7480ba', '#5c69ab', '#4e5a9c', '#7480ba', '#7480ba'] },
    { piece: 'top', kind: 'cloth', tones: ['#3a3e62', '#22253f', '#131528', '#090a15', '#000000', '#000000'], ink: '#05060e' },
    { piece: 'hood', kind: 'cloth', tones: ['#3a3e62', '#22253f', '#131528', '#090a15', '#000000', '#000000'], ink: '#05060e' },
    { piece: 'laces', kind: 'cloth', tones: ['#dfe6ff', '#aab6ea', '#6673b0', '#3a4478', '#000000', '#000000'], ink: '#05060e' },
    { piece: 'under', kind: 'hair', tones: ['#a9b4e2', '#8f9cd0', '#7480ba', '#4e5a9c', '#c4cef2', '#7d8cc8'], ink: '#272c5c' },
    { piece: 'hair', kind: 'hair', tones: ['#f3f6ff', '#d3dcf7', '#8f9cd0', '#5c69ab', '#ffffff', '#c3d4ff'], ink: '#272c5c' },
  ],
  mood: { BRW_Angry: 0.6, EYE_Close_L: 0.1, EYE_Close_R: 0.1, EYE_Angry: 0.7, MTH_Fun: 0.12 },
  tall: 21,
  key: [-0.5, 0.55, 0.72],
  back: [0.8, 0.45, -0.5],
  rim: '#b8f1ff',
  glow: '#39c8ff',
  style: 0,
};
