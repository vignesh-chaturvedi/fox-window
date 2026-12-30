import { FACE_POINTS } from '../face/reference-face';
import type { Hand } from '../gesture/hand';
import type { Answers } from './messages';
import { MOODS, type Body, type Face, type Mood } from './types';

/**
 * Trackers look at the camera's own picture. People expect a mirror. These
 * functions turn answers into picture space: mirrored, and measured in picture
 * heights.
 */

const flip = (x: number, aspect: number, mirror: boolean) => (mirror ? 1 - x : x) * aspect;

export const toHands = ({ count, points, world, sides, scores }: Answers['hands'], aspect: number, mirror: boolean): Hand[] =>
  Array.from({ length: count }, (_, hand) => {
    const each = <T>(list: Float32Array, make: (x: number, y: number, z: number) => T) =>
      Array.from({ length: 21 }, (_, i) => {
        const at = (hand * 21 + i) * 3;
        return make(list[at]!, list[at + 1]!, list[at + 2]!);
      });
    return {
      points: each(points, (x, y) => ({ x: flip(x, aspect, mirror), y })),
      // MediaPipe counts depth away from the camera, on the scale of the width.
      depth: each(points, (_x, _y, z) => -z * aspect),
      world: each(world, (x, y, z) => ({ x: mirror ? -x : x, y, z })),
      side: sides[hand] ?? 'right',
      score: scores[hand] ?? 0,
    };
  });

/**
 * In a mirror, the point at your right eye lands where a left eye would be. To
 * keep every point on its own side of the reference face, points trade places
 * with their twin on the other half.
 */
const TWINS = (() => {
  const count = FACE_POINTS.length / 3;
  const twins = new Uint16Array(478);
  for (let i = 0; i < count; i++) {
    const [x, y, z] = [-FACE_POINTS[i * 3]!, FACE_POINTS[i * 3 + 1]!, FACE_POINTS[i * 3 + 2]!];
    let least = Infinity;
    for (let j = 0; j < count; j++) {
      const gap = (FACE_POINTS[j * 3]! - x) ** 2 + (FACE_POINTS[j * 3 + 1]! - y) ** 2 + (FACE_POINTS[j * 3 + 2]! - z) ** 2;
      if (gap < least) {
        least = gap;
        twins[i] = j;
      }
    }
  }
  // Ten more points draw the irises: centre, side, top, side, bottom.
  [473, 476, 475, 474, 477, 468, 471, 470, 469, 472].forEach((twin, i) => (twins[468 + i] = twin));
  return twins;
})();

const other = (name: string) => (name.endsWith('Left') ? name.replace('Left', 'Right') : name.replace('Right', 'Left'));

export const toFace = (answer: Answers['face'], aspect: number, mirror: boolean): Face | null => {
  if (!answer) return null;
  const { points: raw, matrix: rawMatrix, mood: scores } = answer;
  const points = new Float32Array(raw.length);
  for (let i = 0; i < raw.length / 3; i++) {
    const from = (mirror ? TWINS[i]! : i) * 3;
    points[i * 3] = flip(raw[from]!, aspect, mirror);
    points[i * 3 + 1] = raw[from + 1]!;
    points[i * 3 + 2] = raw[from + 2]! * aspect;
  }
  const matrix = Float32Array.from(rawMatrix);
  // Mirror both the camera's x and the face's own x, so it stays a rotation.
  if (mirror) for (const i of [1, 2, 4, 8, 12]) matrix[i] = -matrix[i]!;
  // The eye that closes on the left of the picture is the other one in a mirror.
  const mood = Object.fromEntries(MOODS.map((name) => [name, scores[MOODS.indexOf((mirror ? other(name) : name) as typeof name)]!])) as Mood;
  return { points, matrix, mood };
};

export const toBody = (answer: Answers['body'], aspect: number, mirror: boolean): Body | null => {
  if (!answer) return null;
  const points = Float32Array.from(answer.points, (v, i) => (i % 3 === 0 ? flip(v, aspect, mirror) : v));
  return { points, visible: answer.visible };
};
