import type { Point } from '../src/gesture/geometry';
import type { Hand } from '../src/gesture/hand';

const PALM = 0.16;

/** A simple hand that points one way, with thumb and index finger spread. */
export const makeHand = (wrist: Point, towards: number, spread: number, side: Hand['side'], palm = PALM): Hand => {
  const at = (angle: number, r: number): Point => ({
    x: wrist.x + Math.cos(angle) * r * palm,
    y: wrist.y + Math.sin(angle) * r * palm,
  });
  const index = towards - spread / 2;
  const thumb = towards + spread / 2;
  const points: Point[] = Array.from({ length: 21 }, () => at(towards, 0.8));
  points[0] = wrist;
  [0.35, 0.7, 1.15, 1.6].forEach((r, i) => (points[1 + i] = at(thumb, r)));
  [0.95, 1.35, 1.7, 2].forEach((r, i) => (points[5 + i] = at(index, r)));
  points[9] = at(towards, 1);
  points[17] = at(towards + 0.7, 0.85);
  return { points, world: points.map(({ x, y }) => ({ x: x / 2, y: y / 2, z: 0 })), depth: points.map(() => 0), side, score: 0.9 };
};

/** Two hands that face each other around the middle of a 16:9 picture. */
export const framing = (gap: number, spread = 0.8, y = 0.5): Hand[] => [
  makeHand({ x: 0.89 - gap, y }, 0, spread, 'left'),
  makeHand({ x: 0.89 + gap, y }, Math.PI, -spread, 'right'),
];

/** Curls the index finger into the palm. */
export const fist = (hand: Hand): Hand => {
  const points = [...hand.points];
  const knuckle = points[5]!;
  points[6] = { x: knuckle.x + 0.03, y: knuckle.y };
  points[7] = { x: knuckle.x + 0.03, y: knuckle.y + 0.03 };
  points[8] = { x: knuckle.x, y: knuckle.y + 0.012 };
  return { ...hand, points, world: points.map(({ x, y }) => ({ x: x / 2, y: y / 2, z: 0 })) };
};

/** One hand in an L, with its corner at a given place. */
export const ell = (corner: Point, right: 1 | -1, down: 1 | -1, side: Hand['side']): Hand => {
  const wrist = { x: corner.x - right * 0.05, y: corner.y - down * 0.12 };
  const hand = makeHand(wrist, Math.atan2(down, right), 0.4, side);
  [5, 6, 7, 8].forEach((p, i) => (hand.points[p] = { x: corner.x + right * (0.02 + i * 0.09), y: corner.y }));
  [2, 3, 4].forEach((p, i) => (hand.points[p] = { x: corner.x, y: corner.y + down * (0.02 + i * 0.08) }));
  return { ...hand, world: hand.points.map(({ x, y }) => ({ x: x / 2, y: y / 2, z: 0 })) };
};
