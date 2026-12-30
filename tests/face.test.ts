import { describe, expect, it } from 'vitest';
import { Performer } from '../src/demo/performer';
import { invert, measureFace } from '../src/effects/xray/fit';
import { FACE_POINTS } from '../src/face/reference-face';
import { toFace, toHands } from '../src/tracking/picture-space';
import { HALF_VIEW, MOODS, type Face } from '../src/tracking/types';

const ASPECT = 16 / 9;
const performer = new Performer(ASPECT);
/** Times at which the performer's mouth is shut and wide open. */
const SHUT = 0.65;
const OPEN = performer.pose(0).mouth;
const widest = Array.from({ length: 200 }, (_, i) => i / 30).toSorted((a, b) => performer.pose(b).mouth - performer.pose(a).mouth)[0]!;

/** The same face as a tracker would report it: from 0 to 1, z over the width. */
const asAnswer = ({ points, matrix, mood }: Face) => ({
  mood: Float32Array.from(MOODS, (name) => mood[name]),
  points: Float32Array.from(points, (v, i) => (i % 3 === 1 ? v : v / ASPECT)),
  matrix: Float32Array.from(matrix),
});

/** Where the matrix says a point of the reference face should be. */
const project = ({ matrix: m }: Face, i: number) => {
  const [x, y, z] = [FACE_POINTS[i * 3]!, FACE_POINTS[i * 3 + 1]!, FACE_POINTS[i * 3 + 2]!];
  const [cx, cy, cz] = [0, 1, 2].map((r) => m[r]! * x + m[4 + r]! * y + m[8 + r]! * z + m[12 + r]!) as [number, number, number];
  const k = 1 / (-cz * 2 * HALF_VIEW);
  return { x: ASPECT / 2 + cx * k, y: 0.5 - cy * k };
};

describe('a face in a mirror', () => {
  const real = performer.pose(SHUT).face;
  const mirrored = toFace(asAnswer(real), ASPECT, true)!;

  it('comes through unchanged without a mirror', () => {
    const plain = toFace(asAnswer(real), ASPECT, false)!;
    plain.points.forEach((v, i) => expect(v).toBeCloseTo(real.points[i]!, 4));
  });

  it('keeps every point and the matrix in agreement', () => {
    // Forehead, chin, nose tip, temples and corners of the eyes.
    for (const i of [10, 152, 1, 127, 356, 33, 263, 133, 362]) {
      const wanted = project(mirrored, i);
      expect(mirrored.points[i * 3]).toBeCloseTo(wanted.x, 2);
      expect(mirrored.points[i * 3 + 1]).toBeCloseTo(wanted.y, 2);
    }
  });

  it('keeps each eye on its own side of the face', () => {
    expect(mirrored.points[33 * 3]!).toBeLessThan(mirrored.points[263 * 3]!);
    expect(mirrored.points[468 * 3]!).toBeLessThan(mirrored.points[473 * 3]!);
  });

  it('still describes a rotation, not a reflection', () => {
    const [a, b, c, , d, e, f, , g, h, i] = mirrored.matrix as unknown as number[];
    const determinant = a! * (e! * i! - f! * h!) - d! * (b! * i! - c! * h!) + g! * (b! * f! - c! * e!);
    expect(determinant).toBeGreaterThan(0.5);
  });

  it('closes the eye on the side where the mirror shows it', () => {
    const winking = { ...real, mood: { ...real.mood, eyeBlinkLeft: 1, eyeBlinkRight: 0 } };
    expect(toFace(asAnswer(winking), ASPECT, true)!.mood).toMatchObject({ eyeBlinkLeft: 0, eyeBlinkRight: 1 });
    expect(toFace(asAnswer(winking), ASPECT, false)!.mood).toMatchObject({ eyeBlinkLeft: 1, eyeBlinkRight: 0 });
  });

  it('mirrors hands and swaps nothing else', () => {
    const { hands } = performer.pose(2);
    const [left] = hands;
    const answer = {
      count: 1,
      points: Float32Array.from(left!.points.flatMap(({ x, y }) => [x / ASPECT, y, 0])),
      world: Float32Array.from(left!.world.flatMap(({ x, y, z }) => [x, y, z])),
      sides: ['left' as const],
      scores: [0.9],
    };
    const [seen] = toHands(answer, ASPECT, true);
    left!.points.forEach(({ x, y }, i) => {
      expect(seen!.points[i]!.x).toBeCloseTo(ASPECT - x, 5);
      expect(seen!.points[i]!.y).toBeCloseTo(y, 5);
    });
    expect(seen!.side).toBe('left');
  });
});

const fit = (time: number) => {
  const { face } = performer.pose(time);
  return measureFace(face, invert(face.matrix), ASPECT) as [number, number, number, number];
};

describe('fitting the skull to a face', () => {
  it('leaves the reference face as it is', () => {
    expect(OPEN).toBe(0);
    for (const size of fit(0)) expect(size).toBeCloseTo(1, 1);
  });

  it('does not take an open mouth for a long chin', () => {
    expect(performer.pose(widest).face.mood.jawOpen).toBeGreaterThan(0.3);
    expect(fit(widest)[3]).toBeCloseTo(1, 0);
  });
});
