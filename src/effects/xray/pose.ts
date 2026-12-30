import type { Point } from '../../gesture/geometry';
import { HAND, type Hand } from '../../gesture/hand';
import { HALF_VIEW, type Body, type Face } from '../../tracking/types';
import type { Matrix, Placing, Skeleton, V3 } from './skeleton';

/**
 * Works out where every bone goes. Positions are in picture space with a third
 * number for depth: x right, y down, z towards the camera, all in picture
 * heights. Only the head is seen through a real lens.
 */

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const times = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const size = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V3): V3 => times(a, 1 / (size(a) || 1));
const mix = (a: V3, b: V3, t: number): V3 => add(times(a, 1 - t), times(b, t));
const matrix = (x: V3, y: V3, z: V3, at: V3): Matrix => new Float32Array([...x, 0, ...y, 0, ...z, 0, ...at, 1]);
const move = (m: Matrix, [x, y, z]: V3): V3 => [0, 1, 2].map((r) => m[r]! * x + m[4 + r]! * y + m[8 + r]! * z + m[12 + r]!) as V3;

/** How sure the tracker must be of a shoulder or an elbow. */
const SURE = 0.5;
const spot = ({ points }: Body, i: number): V3 => [points[i * 3]!, points[i * 3 + 1]!, 0];

export type Placed = [name: string, placing: Placing];

/** Finger bones, palm bones and wrist. */
export const placeHand = ({ facts }: Skeleton, { points, depth }: Hand): Placed[] => {
  const at = (i: number): V3 => [points[i]!.x, points[i]!.y, depth[i]!];
  const wrist = at(HAND.wrist);
  const [index, little] = [at(HAND.indexKnuckle), at(HAND.littleKnuckle)];
  const long = sub(times(add(index, little), 0.5), wrist);
  const wide = sub(index, little);
  const length = size(long);
  if (length < 1e-4) return [];
  const plane = unit(cross(long, wide));
  // Fingers curl towards the palm, so the back of the hand is on the other side.
  const curl = sub(at(HAND.middleTip), at(HAND.middleKnuckle));
  const back = times(plane, dot(plane, curl) > 0 ? -length : length);
  const palm = matrix(long, wide, back, wrist);
  const perUnit = facts.hand.palm / length;
  const base = { perUnit, middle: wrist[2] };
  const placed: Placed[] = [['carpals', { place: palm, ...base }]];
  for (const { name, from, to, reach, base: inPalm } of facts.fingers) {
    const a = inPalm ? move(palm, inPalm) : at(from);
    const along = sub(at(to), a);
    const y = unit(along);
    const z = unit(sub(back, times(y, dot(back, y))));
    const side = cross(y, z);
    const x = times(side, Math.sign(dot(side, wide)) * facts.hand.towardsIndex || 1);
    placed.push([name, { place: matrix(times(x, length), times(along, reach), times(z, length), a), ...base }]);
  }
  return placed;
};

/** The elbow that belongs to a wrist, if the camera can see it. */
export const elbowOf = (wrist: Point, palm: number, body: Body | null): V3 | null => {
  if (!body) return null;
  // Points 15 and 16 are the wrists as the body tracker sees them.
  const [near, gap] = [15, 16].map((i) => [i, Math.hypot(spot(body, i)[0] - wrist.x, spot(body, i)[1] - wrist.y)] as const).toSorted((a, b) => a[1] - b[1])[0]!;
  return gap < palm && body.visible[near - 2]! > SURE ? spot(body, near - 2) : null;
};

/** A long bone between two joints. `side` is roughly where its own x points. */
const between = (a: V3, b: V3, side: V3, centimetres: number): Placing => {
  const y = sub(b, a);
  const length = size(y) || 1;
  const x = unit(sub(side, times(y, dot(side, y) / length ** 2)));
  const z = cross(x, times(y, 1 / length));
  return { place: matrix(times(x, length), y, times(z, length), a), perUnit: centimetres / length };
};

export const placeForearm = ({ facts }: Skeleton, hand: Hand, elbow: V3 | null): Placed => {
  const { points, depth } = hand;
  const wrist: V3 = [points[0]!.x, points[0]!.y, 0];
  const knuckles: V3 = [(points[5]!.x + points[17]!.x) / 2, (points[5]!.y + points[17]!.y) / 2, 0];
  const palm = Math.max(size(sub(knuckles, wrist)), 0.02);
  // Without an elbow to go by, the arm goes on straight behind the hand.
  const from = elbow ?? sub(wrist, times(unit(sub(knuckles, wrist)), palm * 2.7));
  const across: V3 = [points[5]!.x - points[17]!.x, points[5]!.y - points[17]!.y, depth[5]! - depth[17]!];
  return ['forearm', between(from, wrist, across, facts.forearm)];
};

/** Skull and jaw. `fit` adapts them to this person's face. */
export const placeHead = ({ facts }: Skeleton, { matrix: m }: Face, fit: readonly number[], jaw: number): Placed[] => {
  const seen = { lens: HALF_VIEW, middle: m[14]!, perUnit: 1, fit };
  const [, hy, hz] = facts.hinge;
  const [c, s] = [Math.cos(jaw), Math.sin(jaw)];
  // Around the joints below the ears, and a little forward as it opens.
  const open = new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, hy - c * hy + s * hz, hz - s * hy - c * hz + 0.4 * jaw, 1]);
  const turned = new Float32Array(16);
  for (let col = 0; col < 4; col++) for (let row = 0; row < 4; row++) for (let k = 0; k < 4; k++) turned[col * 4 + row]! += m[k * 4 + row]! * open[col * 4 + k]!;
  return [
    ['skull', { place: m, ...seen, backFade: 0.16 }],
    ['jaw', { place: turned, ...seen }],
  ];
};

/** Ribs, spine, collar bones, shoulder blades, neck and upper arms. */
export const placeTorso = ({ facts }: Skeleton, body: Body | null, face: Face | null, aspect: number): Placed[] => {
  const m = face?.matrix;
  /** From the reference face to the picture. */
  const onPicture = (p: V3): V3 => {
    const q = move(m!, p);
    const k = 0.5 / (-q[2] * HALF_VIEW);
    return [aspect / 2 + q[0] * k, 0.5 - q[1] * k, (q[2] - m![14]!) * k];
  };
  const perCentimetre = m ? 0.5 / (-m[14]! * HALF_VIEW) : 0;

  // Where shoulders usually are: some way below the chin.
  let usual: [V3, V3] | null = null;
  if (m) {
    const chin = onPicture([0, -9, 0]);
    const half = (facts.shoulders / 2) * perCentimetre;
    usual = [-1, 1].map((side): V3 => [chin[0] + side * half, chin[1] + 9.5 * perCentimetre, 0]) as [V3, V3];
  }
  let seen: [V3, V3] | null = null;
  if (body && Math.min(body.visible[11]!, body.visible[12]!) > SURE) {
    seen = [spot(body, 11), spot(body, 12)];
    if (seen[0][0] > seen[1][0]) seen.reverse();
    // Arms in front of the chest confuse the tracker. A head knows better where
    // its own shoulders can be.
    if (usual) {
      const off = size(sub(times(add(...seen), 0.5), times(add(...usual), 0.5))) / perCentimetre;
      const width = size(sub(seen[1], seen[0])) / perCentimetre / facts.shoulders;
      if (off > 9 || width < 0.65 || width > 1.55) seen = null;
    }
  }
  const shoulders = seen ?? usual;
  if (!shoulders) return [];
  const [a, b] = shoulders;

  const x = sub(b, a);
  const wide = size(x);
  if (wide < 0.05 || wide > aspect * 1.6) return [];
  const chest = matrix(x, [x[1], -x[0], 0], [0, 0, wide], times(add(a, b), 0.5));
  const placed: Placed[] = [['chest', { place: chest, perUnit: facts.shoulders / wide }]];

  if (m) {
    const scale = Math.hypot(m[0]!, m[1]!, m[2]!) || 1;
    facts.neck.forEach(({ name, onSkull, onChest }, i) => {
      const t = i / (facts.neck.length - 1);
      const ease = t * t * (3 - 2 * t);
      const at = mix(onPicture(onSkull), move(chest, onChest), ease);
      // Each bone turns a little less with the head than the one above it.
      const turn = [0, 1, 2].map((col) => {
        const head: V3 = [m[col * 4]! / scale, -m[col * 4 + 1]! / scale, m[col * 4 + 2]! / scale];
        const still = unit([chest[col * 4]!, chest[col * 4 + 1]!, chest[col * 4 + 2]!]);
        return times(unit(mix(head, still, ease)), perCentimetre * 1.08);
      }) as [V3, V3, V3];
      // The upper ones lie behind the teeth, which are bright enough already.
      placed.push([name, { place: matrix(...turn, at), perUnit: 1 / perCentimetre, strength: Math.min(1, 0.12 + 0.2 * i) }]);
    });
  }
  if (body && seen) {
    for (const [shoulder, elbow] of [[11, 13], [12, 14]] as const) {
      if (Math.min(body.visible[shoulder]!, body.visible[elbow]!) < SURE) continue;
      const from = spot(body, shoulder);
      placed.push(['upperarm', between(from, spot(body, elbow), [Math.sign(from[0] - (a[0] + b[0]) / 2), 0, 0], facts.upperarm)]);
    }
  }
  return placed;
};
