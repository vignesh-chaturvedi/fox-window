import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Performer } from '../src/demo/performer';
import { elbowOf, placeHand, placeHead, placeTorso } from '../src/effects/xray/pose';
import type { Skeleton } from '../src/effects/xray/skeleton';
import { measureHand } from '../src/gesture/hand';
import { HALF_VIEW } from '../src/tracking/types';

const file = readFileSync('public/models/skeleton.bin');
const facts = JSON.parse(file.subarray(4, 4 + file.readUInt32LE(0)).toString()) as Skeleton['facts'] & { parts: { name: string }[] };
const skeleton = { facts } as unknown as Skeleton;
const names = new Set(facts.parts.map(({ name }) => name));
const { hands, body, face } = new Performer().pose(2.5);

/** Where a placed bone puts a point of its own. */
const seen = (m: Float32Array, [x, y, z]: readonly [number, number, number]) => [0, 1].map((r) => m[r]! * x + m[4 + r]! * y + m[8 + r]! * z + m[12 + r]!);

/** Where the chin is with the jaw this far open, and what happened to the skull. */
const chin = (jaw: number) => {
  const placed = Object.fromEntries(placeHead(skeleton, face, [1, 1, 1, 1], jaw));
  const m = placed['jaw']!.place;
  const depth = m[6]! * -8.7 + m[10]! * 4 + m[14]!;
  return { y: 0.5 - (m[5]! * -8.7 + m[9]! * 4 + m[13]!) / (-depth * 2 * HALF_VIEW), skull: [...placed['skull']!.place] };
};

describe('the skeleton', () => {
  it('has a bone for everything that gets placed', () => {
    const placed = [...placeHand(skeleton, hands[0]!), ...placeHead(skeleton, face, [1, 1, 1, 1], 0.2), ...placeTorso(skeleton, body, face, 16 / 9)];
    for (const [name, { place }] of placed) {
      expect(names).toContain(name);
      expect([...place].every(Number.isFinite)).toBe(true);
    }
    expect(placed.length).toBeGreaterThan(28);
  });

  it('runs every finger bone from joint to joint', () => {
    const { points } = hands[1]!;
    for (const [name, { place }] of placeHand(skeleton, hands[1]!)) {
      const bone = facts.fingers.find((finger) => finger.name === name);
      if (!bone || bone.base) continue;
      const [start, end] = [seen(place, [0, 0, 0]), seen(place, [0, 1 / bone.reach, 0])];
      expect(Math.hypot(start[0]! - points[bone.from]!.x, start[1]! - points[bone.from]!.y)).toBeLessThan(1e-4);
      expect(Math.hypot(end[0]! - points[bone.to]!.x, end[1]! - points[bone.to]!.y)).toBeLessThan(1e-4);
    }
  });

  it('drops the chin when the jaw opens, and leaves the skull where it is', () => {
    expect(chin(0.4).y).toBeGreaterThan(chin(0).y + 0.02);
    expect(chin(0.4).skull).toEqual(chin(0).skull);
  });

  it('trusts the head when the shoulders cannot be right', () => {
    const lost = { ...body, points: body.points.map((v, i) => (i % 3 === 0 && i >= 33 && i < 39 ? v + 0.7 : v)) };
    const at = (b: typeof body | null) => new Map(placeTorso(skeleton, b, face, 16 / 9)).get('chest')!.place[12]!;
    expect(at(lost)).toBeCloseTo(at(null), 5);
    expect(Math.abs(at(body) - at(null))).toBeLessThan(0.2);
  });

  it('gives each hand the elbow on its own side, if it can be seen', () => {
    const [left, right] = hands.map((hand) => elbowOf(hand.points[0]!, measureHand(hand).palm, body)!);
    expect(left![0]).toBeLessThan(right![0]);
    const hidden = { ...body, visible: body.visible.map(() => 0.1) };
    expect(elbowOf(hands[0]!.points[0]!, 0.2, hidden)).toBeNull();
  });
});
