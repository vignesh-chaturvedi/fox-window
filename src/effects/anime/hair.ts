import { add, cross, sub, times, unit, type V3 } from '../vector';
import { HEAD_MIDDLE } from './rig';

/** The skull under the hair, as an egg. */
const EGG: V3 = [9.9, 11.8, 11.1];
/** Where hair parts, at the top and a little to the back. */
const CROWN = unit([0.0, 0.96, -0.28]);

/** A spot on the skull. `around` is 0 at the front and grows to the left. */
export const scalp = (around: number, up: number, off = 0): V3 => {
  const n: V3 = [Math.sin(around) * Math.cos(up), Math.sin(up), Math.cos(around) * Math.cos(up)];
  return add(HEAD_MIDDLE, [n[0] * (EGG[0] + off), n[1] * (EGG[1] + off), n[2] * (EGG[2] + off)]);
};

/**
 * Follows the skull from the crown, `far` centimetres in the direction `around`,
 * and falls straight down once it gets past the widest part.
 */
const combed = (around: number, far: number, off: number): V3 => {
  const front = unit(sub([0, 0, 1], times(CROWN, CROWN[2])));
  const left = cross(CROWN, front);
  const way = add(times(front, Math.cos(around)), times(left, Math.sin(around)));
  const on = (angle: number) => add(times(CROWN, Math.cos(angle)), times(way, Math.sin(angle)));
  // Find where the way down gets steep.
  let edge = 0.6;
  while (edge < 2.4 && on(edge)[1] > -0.02) edge += 0.02;
  const angle = far / 10.9;
  const n = on(Math.min(angle, edge));
  const fall = Math.max(0, angle - edge) * 10.9;
  return add(HEAD_MIDDLE, [n[0] * (EGG[0] + off), n[1] * (EGG[1] + off) - fall, n[2] * (EGG[2] + off)]);
};

export interface Comb {
  /** Direction from the crown: 0 to the front, positive to the left. */
  around: number;
  /** Where along that way it starts and ends, in centimetres. */
  from: number;
  to: number;
  /** How far it stands off the head in the middle, and at the tip. */
  lift: number;
  flick: number;
  /** How far the tip is pulled around the head. */
  bend?: number;
  /** How far the root stands off the head. */
  root?: number;
  /** How far the tip is lifted up. */
  rise?: number;
  steps?: number;
}

/** The middle line of a lock that is combed away from the crown. */
export const comb = ({ around, from, to, lift, flick, bend = 0, root = 0.25, rise = 0, steps = 14 }: Comb): V3[] =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const off = root * (1 - t) + lift * Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.75) + flick * t ** 2.4;
    const [x, y, z] = combed(around + bend * t ** 1.7, from + (to - from) * t, off);
    return [x, y + rise * t ** 2.6, z];
  });

/** The middle line of a lock that grows away from the head and bends. */
export const sprout = ({ around, up, towards, long, curl, steps = 12 }: { around: number; up: number; towards: V3; long: number; curl: V3; steps?: number }): V3[] => {
  const root = scalp(around, up, -0.8);
  const way = unit(towards);
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    return add(root, add(times(way, long * t), times(curl, t * t)));
  });
};
