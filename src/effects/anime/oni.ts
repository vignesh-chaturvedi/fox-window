import type { V3 } from '../vector';
import { comb, scalp, sprout } from './hair';
import { drawFace } from './ink';
import type { Look } from './painter';
import { HEAD_MIDDLE } from './rig';
import { curve, dice, lock, type Pulls, type Sculpture } from './sculpture';

const HEAD: Pulls = [[2, 255]];
const CHEST: Pulls = [[0, 255]];
const DEG = Math.PI / 180;
const groupOf = (around: number) => {
  const a = Math.abs(around);
  return a < 55 * DEG ? 0 : a > 125 * DEG ? 1 : around > 0 ? 2 : 3;
};
const BLACK = '#000000';

/** Hair that is swept up and back, like a fire that burns against the wind. */
const mane = (into: Sculpture) => {
  const roll = dice(9);
  const give = (r: number) => (roll() * 2 - 1) * r;
  const add = (degrees: number, path: V3[], width: number, { blunt = 2.3, thick = 0.4 } = {}) => {
    const around = degrees * DEG;
    lock(into, { path, width, thick: width * thick, from: HEAD_MIDDLE, pulls: HEAD, seed: roll(), group: groupOf(Math.atan2(Math.sin(around), Math.cos(around))), blunt });
  };
  into.piece('under', () => {
    for (let i = 0; i < 24; i++) {
      const a = i * 15 + give(3);
      add(a, comb({ around: a * DEG, from: 0, to: Math.abs(a - 180) > 118 ? 13.4 : 22, lift: 0.1, flick: -0.2 }), 5);
    }
  });
  into.piece('hair', () => {
    // From the hairline up and over the head. Rows further back stand taller.
    const rows: [count: number, spread: number, up: number, long: number, width: number, out: number, high: number, back: number][] = [
      [9, 66, 31, 9.5, 4.4, 0.62, 1, 0.12],
      [8, 74, 42, 13, 5, 0.5, 1, 0.42],
      [8, 80, 55, 15, 5.4, 0.42, 1, 0.62],
      [7, 84, 68, 15, 5.4, 0.4, 1, 0.85],
      [5, 70, 80, 13.5, 5.2, 0.35, 0.9, 1],
    ];
    for (const [count, spread, up, long, width, out, high, back] of rows) {
      for (let i = 0; i < count; i++) {
        const a = -spread + (2 * spread * i) / (count - 1) + give(7);
        const side = Math.sin(a * DEG);
        const towards: V3 = [side * (out + 0.35) + give(0.14), high + give(0.2), Math.cos(a * DEG) * out * 0.7 - back * 0.6];
        add(a, sprout({ around: a * DEG, up: (up + give(4)) * DEG, towards, long: long * (0.82 + roll() * 0.38), curl: [side * (2.4 + give(2)) + give(1.2), 0.2 + give(1.6), -4.6 + give(1.4)] }), width * (0.85 + roll() * 0.3), { blunt: 1.9 });
      }
    }
    // Sides: swept back over the ears, every one a little different.
    for (const side of [-1, 1]) {
      for (let i = 0; i < 9; i++) {
        const a = side * (58 + i * 7.5 + give(4));
        const up = 30 - i * 4.5 + give(6);
        add(a, sprout({ around: a * DEG, up: up * DEG, towards: [side * (0.5 + roll() * 0.4), 0.42 - i * 0.13 + give(0.2), -0.7 + give(0.15)], long: 8.5 + roll() * 6.5, curl: [side * (1 + give(1.4)), 1.8 - i * 0.7 + give(1.2), -2] }), 3.4 + roll() * 1.8, { blunt: 2 });
      }
      // In front of the ears.
      for (const [a, to, width] of [[68, 24.5, 2.6], [78, 27, 3], [90, 25, 2.8]] as const) add(side * a, comb({ around: side * (a + give(3)) * DEG, from: 11, to: to + give(1.5), lift: 0.7, flick: 0.6 + give(0.4), bend: side * 5 * DEG }), width);
    }
    // A long mane down the back.
    for (let i = 0; i < 15; i++) {
      const a = 96 + i * 12 + give(5);
      add(a, comb({ around: a * DEG, from: 3, to: 31 + give(6), lift: 1.8, flick: 4.6 + give(2.4), bend: give(14) * DEG, rise: 1 }), 4.4 + roll() * 1.4);
    }
    // Loose strands hang into the face, more on one side.
    const loose: [from: number, up: number, width: number, points: V3[]][] = [
      [-10, 47, 2.6, [[-2.6, 173, 13.8], [-3.6, 167, 14], [-2, 159.6, 13]]],
      [-24, 45, 2.2, [[-5.4, 172, 12.8], [-6.7, 166, 12.6], [-5.8, 161.4, 12]]],
      [6, 48, 1.7, [[1.8, 173.4, 13.9], [2.5, 168.6, 14.1], [1.5, 163.8, 13.6]]],
      [22, 45, 2.4, [[5, 172.6, 13], [6.6, 167.6, 12.8], [6.2, 163, 12.2]]],
      [44, 40, 2, [[8.4, 169.8, 9.8], [9.4, 164.4, 9.2], [8.8, 157.6, 9]]],
      [-46, 40, 2.4, [[-8.6, 169.6, 9.6], [-9.7, 163.6, 9], [-8.9, 155.4, 8.8]]],
    ];
    for (const [a, up, width, points] of loose) add(a, curve([scalp(a * DEG, up * DEG, 0.2), ...points], 13), width);
  });
  // Horns grow out of the forehead and curve back up.
  into.piece('horns', () => {
    for (const side of [-1, 1]) {
      lock(into, {
        path: curve([scalp(side * 30 * DEG, 38 * DEG, -0.8), [side * 6.6, 175.6, 12.6], [side * 8.8, 181, 13.2], [side * 8.6, 187.6, 11.2]], 18),
        width: 3.1,
        thick: 3.4,
        from: HEAD_MIDDLE,
        pulls: HEAD,
        swing: 0,
        seed: 0.5,
        group: 0,
        blunt: 1.25,
      });
    }
  });
};

/** A mantle of black fur over the shoulders, open at the throat. */
const fur = (into: Sculpture) => {
  const roll = dice(77);
  const give = (r: number) => (roll() * 2 - 1) * r;
  const tuft = (root: V3, way: V3, long: number, width: number, drop: number) =>
    lock(into, {
      path: Array.from({ length: 8 }, (_, k): V3 => {
        const t = k / 7;
        return [root[0] + way[0] * long * t, root[1] + way[1] * long * t - drop * t * t, root[2] + way[2] * long * t];
      }),
      width,
      thick: width * 0.5,
      from: [0, 126, 0],
      pulls: CHEST,
      swing: 0.45,
      seed: roll(),
      group: 5,
      blunt: 1.5,
      sides: 5,
    });
  into.piece('fur', () => {
    // From the edge of the shoulders up to the neck, where it stands up.
    for (let row = 0; row < 7; row++) {
      const up = row / 6;
      const count = Math.round(50 - 14 * up);
      for (let i = 0; i < count; i++) {
        const a = (26 + (308 * (i + give(0.4))) / (count - 1)) * DEG;
        const [s, c] = [Math.sin(a), Math.cos(a)];
        const root: V3 = [s * (18.5 - 10.5 * up) + give(0.5), 140 + 8.6 * up - Math.max(0, c) * 5 * (1 - up) + give(0.6), 0.2 + c * (11 - 3.6 * up)];
        const way: V3 = [s * (0.85 - 0.25 * up) + give(0.24), -0.5 + 1.15 * up ** 2 + give(0.22), c * (0.7 - 0.1 * up) + give(0.2)];
        tuft(root, way, 8.5 - 2.4 * up + give(1.8), 2.5 + give(0.5), 3.4 - 2 * up);
      }
    }
    // Down both sides of the open front.
    for (const side of [-1, 1]) {
      for (let i = 0; i < 46; i++) {
        const t = i / 45;
        const root: V3 = [side * (8.6 - 5.6 * t + give(1.7)), 143 - 30 * t + give(1), 9.4 + 3.4 * Math.sin(t * 2.4) + give(0.4)];
        tuft(root, [side * (0.5 + give(0.4)), -0.62 + give(0.24), 0.42 + give(0.15)], 6.6 + give(1.6), 2.4 + give(0.5), 1.6);
      }
    }
  });
};

const SKIN = ['#f3dccb', '#e2674f', '#a34f5b', '#c9505a', '#1c0a12', BLACK];

/** Horns, a mane of fire, black eyes and marks like war paint. */
export const oni: Look = {
  build(into, base) {
    base.add(into, 'ears', { line: 0.6 });
    base.add(into, 'scalp', { line: 0 });
    base.add(into, 'neck', { line: ([, y]) => (y > 148 ? 0 : 0.8) });
    base.add(into, 'top', { keep: (corners) => !corners.some(([x, y, z]) => z > 0 && y > 104 + Math.abs(x) * 4.6) });
    base.add(into, 'hands');
    mane(into);
    fur(into);
  },
  paint(ctx) {
    drawFace(ctx, { mouth: 1.6 });
    ctx.fillStyle = '#0f0';
    const flame = (d: string) => ctx.fill(new Path2D(d));
    // A flame on the forehead, and claws of paint on both sides.
    flame('M512 300 C500 350 486 372 492 408 C496 430 506 440 512 462 C518 440 528 430 532 408 C538 372 524 350 512 300 Z');
    flame('M470 352 C468 380 460 392 466 414 C470 402 480 392 470 352 Z M554 352 C556 380 564 392 558 414 C554 402 544 392 554 352 Z');
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(512, 0);
      ctx.scale(side, 1);
      flame('M226 556 C262 566 276 596 268 640 C262 690 238 722 206 742 C226 706 232 676 226 646 C220 612 208 588 186 584 C202 574 214 566 226 556 Z');
      flame('M150 612 C164 640 162 676 134 716 C138 684 132 650 114 628 C130 628 142 622 150 612 Z');
      flame('M78 604 C88 624 88 644 76 668 C76 648 70 632 58 620 C68 618 74 612 78 604 Z');
      ctx.restore();
    }
    // One line down the chin.
    flame('M512 806 C518 826 518 846 512 872 C506 846 506 826 512 806 Z');
  },
  layers: [
    { piece: 'skin', kind: 'skin', tones: SKIN, ink: '#2b0b14' },
    { piece: 'ears', kind: 'skin', tones: SKIN, ink: '#2b0b14' },
    { piece: 'neck', kind: 'skin', tones: SKIN, ink: '#2b0b14' },
    { piece: 'hands', kind: 'skin', tones: SKIN, ink: '#2b0b14' },
    { piece: 'white', kind: 'white', tones: ['#2a0a12', '#2a0a12', '#120308', BLACK, BLACK, BLACK] },
    { piece: 'iris', kind: 'iris', tones: ['#ffe27a', '#ff5a1f', '#b3081c', '#1a0206', BLACK, BLACK], veil: 0.35 },
    { piece: 'mouth', kind: 'mouth', tones: ['#fff6ee', BLACK, '#8f1f2c', '#2b0208', BLACK, BLACK], ink: '#240610' },
    { piece: 'line', kind: 'line', row: 0, tones: ['#14040a', BLACK, BLACK, BLACK, BLACK, BLACK], veil: 0.45 },
    { piece: 'lash', kind: 'line', row: 1, tones: ['#7c2434', BLACK, BLACK, BLACK, BLACK, BLACK] },
    { piece: 'brow', kind: 'line', row: 2, tones: [BLACK, '#3a0a14', BLACK, BLACK, BLACK, BLACK], veil: 0.5 },
    { piece: 'scalp', kind: 'hair', tones: ['#2a0a14', '#2a0a14', '#1c060e', '#140409', '#2a0a14', '#2a0a14'] },
    { piece: 'top', kind: 'cloth', tones: ['#3a1a24', '#241019', '#150810', '#0a0308', BLACK, BLACK], ink: '#050104' },
    { piece: 'under', kind: 'hair', tones: ['#4a1220', '#36101a', '#220912', '#140409', '#6a1a2a', '#4a1220'], ink: '#0c0206' },
    { piece: 'hair', kind: 'hair', tones: ['#c21f35', '#9a172c', '#560e20', '#1d060f', '#ff8a6a', '#ff4a2a'], ink: '#160309' },
    { piece: 'horns', kind: 'horn', tones: ['#e8d6c4', '#c9142c', '#8a6a68', '#4a0a18', '#ffffff', BLACK], ink: '#160309' },
    { piece: 'fur', kind: 'fur', tones: ['#3b2a38', '#2a1c29', '#170d17', '#0a050b', '#7a5a6c', '#2a1c29'], ink: '#050104' },
  ],
  mood: { BRW_Angry: 1, EYE_Close_L: 0.12, EYE_Close_R: 0.12, EYE_Angry: 1, MTH_Fun: 0.55, HA_Fung1: 1 },
  tall: 25,
  key: [-0.55, 0.42, 0.72],
  back: [0.7, 0.5, -0.5],
  rim: '#ff9a5c',
  glow: '#ff3a1a',
  style: 1,
};
