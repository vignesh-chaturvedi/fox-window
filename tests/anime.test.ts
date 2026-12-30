import { statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Performer } from '../src/demo/performer';
import { apply, fitPoints, HeadCrop } from '../src/effects/anime/crop';
import { WEIGHT_COUNT } from '../src/effects/anime/network';

it('has a weights file that fits the network', () => {
  expect(statSync('public/models/anime.bin').size).toBe(WEIGHT_COUNT * 2);
});

describe('finding a move, a turn and a scale', () => {
  const points = [{ x: 0.1, y: 0.2 }, { x: 0.7, y: 0.25 }, { x: 0.4, y: 0.9 }, { x: 0.2, y: 0.6 }];

  it('recovers one that is known', () => {
    const known = { a: 1.3, b: -0.4, x: 0.2, y: -0.6 };
    const found = fitPoints(points, points.map((p) => apply(known, p)));
    for (const key of ['a', 'b', 'x', 'y'] as const) expect(found[key]).toBeCloseTo(known[key], 9);
  });
});

describe('the square around the head', () => {
  const performer = new Performer();
  const middleOfEyes = (time: number) => {
    const { points } = performer.pose(time).face;
    const at = (i: number) => ({ x: points[i * 3]!, y: points[i * 3 + 1]! });
    return { x: (at(33).x + at(263).x) / 2, y: (at(33).y + at(263).y) / 2 };
  };

  it('puts the eyes where the network expects them', () => {
    const at = apply(new HeadCrop().follow(performer.pose(1).face, 0), middleOfEyes(1));
    expect(at.x).toBeCloseTo(0.506, 1);
    expect(at.y).toBeCloseTo(0.477, 1);
  });

  it('keeps up with a head that moves', () => {
    const crop = new HeadCrop();
    let worst = 0;
    for (let i = 0; i < 120; i++) {
      const at = apply(crop.follow(performer.pose(i / 30).face, i / 30), middleOfEyes(i / 30));
      worst = Math.max(worst, Math.hypot(at.x - 0.506, at.y - 0.477));
    }
    expect(worst).toBeLessThan(0.07);
  });
});
