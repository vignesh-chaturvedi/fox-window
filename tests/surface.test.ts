import { describe, expect, it } from 'vitest';
import { Performer } from '../src/demo/performer';
import { readings, sweep } from '../src/effects/scan/readings';
import { BROWS, EYES, LIPS, NOSE, OVAL } from '../src/face/curves';
import { CORNERS, spreadFace, STRIDE } from '../src/face/surface';
import { MOODS, type Mood } from '../src/tracking/types';

const { face } = new Performer(16 / 9).pose(3);

describe('the surface of a face', () => {
  const out = new Float32Array(CORNERS * STRIDE);
  spreadFace(face.points, out);
  const corner = (i: number) => Array.from(out.subarray(i * STRIDE, (i + 1) * STRIDE)) as [number, number, number, number, number, number, number, number];

  it('has directions of length one that face the viewer in the middle', () => {
    let towards = 0;
    for (let i = 0; i < CORNERS; i++) {
      const [, , , x, y, z] = corner(i);
      expect(Math.hypot(x, y, z)).toBeCloseTo(1, 4);
      if (z > 0) towards++;
    }
    expect(towards / CORNERS).toBeGreaterThan(0.85);
  });

  it('leans to the left on the left cheek and to the right on the right one', () => {
    const middle = face.points[4 * 3]!;
    let [left, right] = [0, 0];
    for (let i = 0; i < CORNERS; i++) {
      const [x, , , nx] = corner(i);
      if (x < middle - 0.05) left += nx;
      if (x > middle + 0.05) right += nx;
    }
    expect(left).toBeLessThan(0);
    expect(right).toBeGreaterThan(0);
  });
});

const x = (i: number) => face.points[i * 3]!;
/** How far down a line lies on average. */
const depth = (list: readonly number[]) => list.reduce((sum, i) => sum + face.points[i * 3 + 1]!, 0) / list.length;

describe('the lines of a face', () => {
  it('only use points that are tracked, each once', () => {
    const lines = [OVAL, LIPS.outer, LIPS.inner, NOSE.bridge, NOSE.base, ...[...EYES, ...BROWS].flatMap(({ upper, lower }) => [upper, lower])];
    for (const line of lines) {
      expect(new Set(line).size).toBe(line.length);
      expect(Math.max(...line)).toBeLessThan(468);
    }
  });

  it('put each eye on its own side, with the upper lid on top', () => {
    for (const { upper, lower } of EYES) expect(depth(upper)).toBeLessThan(depth(lower));
    expect(x(EYES[0].upper[0]!)).toBeLessThan(x(EYES[1].upper[0]!));
  });
});

describe('the readings of a scan', () => {
  const mood = { ...Object.fromEntries(MOODS.map((name) => [name, 0])), jawOpen: 0.42, eyeBlinkLeft: 1, eyeBlinkRight: 1 } as Mood;

  it('tell how a head is turned, and how far away it is', () => {
    const turn = (20 * Math.PI) / 180;
    // Twice the size of the reference face, turned to the side, 60 cm away.
    const [c, s] = [2 * Math.cos(turn), 2 * Math.sin(turn)];
    const lines = readings({ matrix: Float32Array.from([c, 0, -s, 0, 0, 2, 0, 0, s, 0, c, 0, 0, 0, -120, 1]), mood });
    expect(lines.slice(0, 4)).toEqual(['YAW   +20.0', 'PITCH +00.0', 'ROLL  +00.0', 'RANGE 60 CM']);
    expect(lines.slice(4)).toEqual(['EYES    0%', 'JAW    42%', 'SMILE   0%']);
  });

  it('wait for the line to arrive', () => {
    expect(sweep(0)).toEqual({ share: 0, busy: true });
    expect(sweep(2)).toEqual({ share: 1, busy: false });
    expect(sweep(5.3).busy).toBe(true);
  });
});
