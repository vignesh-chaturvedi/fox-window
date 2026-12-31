import { mix, type Point } from '../gesture/geometry';
import type { Hand } from '../gesture/hand';

/**
 * Hands of the drawn performer that make strings and play them. Poses are in
 * palm lengths: towards the fingertips, towards the thumb, and towards the camera.
 */
type Joint = readonly [number, number, number];
type Pose = readonly Joint[];

const PALM = 0.222;

/** Thumb and index finger together, the way everyone pinches. */
const PINCH: Pose = [
  [0, 0, 0], [0.2, 0.27, -0.05], [0.5, 0.55, -0.1], [0.86, 0.69, -0.16], [1.17, 0.64, -0.2],
  [0.99, 0.14, 0], [1.39, 0.3, -0.12], [1.44, 0.53, -0.2], [1.25, 0.67, -0.21],
  [1, -0.08, 0.02], [1.47, -0.07, 0], [1.77, -0.07, -0.02], [2, -0.06, -0.03],
  [0.93, -0.3, 0.04], [1.38, -0.34, 0.02], [1.65, -0.36, 0], [1.87, -0.36, -0.02],
  [0.83, -0.48, 0.06], [1.13, -0.66, 0.04], [1.33, -0.76, 0.02], [1.5, -0.83, 0],
];
/** Thumb and middle finger together, the other three open. This one cannot be mistaken for a window. */
const MIDDLE: Pose = [
  [0, 0, 0], [0.2, 0.26, -0.05], [0.5, 0.52, -0.1], [0.85, 0.6, -0.16], [1.14, 0.49, -0.2],
  [0.99, 0.14, 0], [1.41, 0.2, -0.02], [1.67, 0.2, -0.03], [1.89, 0.17, -0.03],
  [1, -0.08, 0.02], [1.38, 0, -0.18], [1.43, 0.24, -0.26], [1.2, 0.48, -0.22],
  [0.93, -0.3, 0.04], [1.38, -0.34, 0.02], [1.65, -0.36, 0], [1.87, -0.36, -0.02],
  [0.83, -0.48, 0.06], [1.13, -0.66, 0.04], [1.33, -0.76, 0.02], [1.5, -0.83, 0],
];
/** A moment later, when the fingers have let go. */
const LOOSE: Pose = MIDDLE.map((joint, i) => {
  const open: Record<number, Joint> = { 3: [0.78, 0.76, -0.14], 4: [1, 0.86, -0.16], 10: [1.42, -0.12, -0.08], 11: [1.66, -0.08, -0.12], 12: [1.82, -0.06, -0.14] };
  return open[i] ?? joint;
});

/** Curled fingers and a thumb that points up (`down` is 0) or across (1). */
const play = (down: number): Pose => {
  const turn = 0.72 - 1.05 * down;
  const thumb = (long: number): Joint => [0.42 + long * Math.sin(turn), 0.55 + long * Math.cos(turn), -0.12];
  return [
    [0, 0, 0], [0.2, 0.28, -0.04], [0.42, 0.55, -0.08], thumb(0.34), thumb(0.64),
    [0.98, 0.12, 0], [1.3, 0.2, -0.12], [1.26, 0.43, -0.24], [1.08, 0.48, -0.26],
    [1, -0.08, 0.02], [1.38, -0.02, -0.12], [1.36, 0.22, -0.26], [1.18, 0.31, -0.28],
    [0.94, -0.28, 0.04], [1.3, -0.25, -0.1], [1.29, -0.02, -0.24], [1.12, 0.08, -0.26],
    [0.84, -0.46, 0.06], [1.12, -0.47, -0.06], [1.13, -0.27, -0.18], [0.98, -0.17, -0.2],
  ];
};

const blend = (a: Pose, b: Pose, t: number): Pose => a.map((joint, i) => joint.map((v, axis) => v + (b[i]![axis]! - v) * t) as unknown as Joint);

/** Puts a pose into the picture, so that `grip` of the pose is at `at`. `lean` tips the fingers inwards. */
const place = (pose: Pose, side: -1 | 1, at: Point, grip: readonly [number, number], lean: number): Hand => {
  const up = { x: -side * Math.sin(lean), y: -Math.cos(lean) };
  const inwards = { x: -side * Math.cos(lean), y: Math.sin(lean) };
  const points = pose.map(([f, d]) => ({
    x: at.x + ((f - grip[0]) * up.x + (d - grip[1]) * inwards.x) * PALM,
    y: at.y + ((f - grip[0]) * up.y + (d - grip[1]) * inwards.y) * PALM,
  }));
  return {
    points,
    world: pose.map(([f, d, z]) => ({ x: f * 0.095, y: d * 0.095, z: z * 0.095 })),
    depth: pose.map(([, , z]) => -z * PALM),
    side: side < 0 ? 'left' : 'right',
    score: 0.98,
  };
};

const between = (pose: Pose, i: number, j: number): [number, number] => [(pose[i]![0] + pose[j]![0]) / 2, (pose[i]![1] + pose[j]![1]) / 2];
const ease = (t: number) => {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
};

/** Both hands with thumb and one finger at these two spots. `open` goes from 0, touching, to 1. */
export const pinching = (left: Point, right: Point, open = 0, finger: 'index' | 'middle' = 'index'): Hand[] => {
  const closed = finger === 'index' ? PINCH : MIDDLE;
  const pose = blend(closed, LOOSE, open);
  const grip = between(closed, 4, finger === 'index' ? 8 : 12);
  return [place(pose, -1, left, grip, 0.42), place(pose, 1, right, grip, 0.42)];
};

/** A string that has to be plucked at some time, and where. */
export interface Cue {
  time: number;
  at: Point;
}

/** Seconds from the start of a flick to the string, from there to its end, and back up again. */
const REACH = 0.05;
const THROUGH = 0.07;
const BACK = 0.26;
/** How far above a string the thumb waits, in picture heights. */
const ABOVE = 0.052;

/** Where the thumb rests while there is nothing to do. */
const restOf = (side: -1 | 1, aspect: number): Point => ({ x: aspect / 2 + side * 0.52, y: 0.5 });

/** One hand that goes from string to string and flicks each with its thumb. */
const playing = (side: -1 | 1, cues: readonly Cue[], time: number, aspect: number): Hand => {
  const next = cues.find((cue) => time < cue.time + THROUGH);
  const last = cues.findLast((cue) => time >= cue.time + THROUGH);
  const sway = { x: 0.006 * Math.sin(time * 1.3 + side), y: 0.006 * Math.sin(time * 1.7) };
  const rest = restOf(side, aspect);
  const from = last ? { x: last.at.x, y: last.at.y - ABOVE } : rest;
  const to = next ? { x: next.at.x, y: next.at.y - ABOVE } : rest;
  // Leaves right after a note, and is there in time for the next one.
  const start = last ? last.time + THROUGH : next ? next.time - 1 : time;
  const end = next ? Math.min(next.time - REACH, start + 0.5) : start + 0.8;
  const spot = mix(from, to, end > start ? ease((time - start) / (end - start)) : 1);
  let down = 0;
  if (next && time > next.time - REACH) down = ease((time - next.time + REACH) / (REACH + THROUGH));
  else if (last) down = 1 - ease((time - last.time - THROUGH) / Math.min(BACK, next ? next.time - REACH - last.time - THROUGH : BACK));
  const ready = play(0);
  return place(play(down), side, { x: spot.x + sway.x, y: spot.y + sway.y }, [ready[4]![0], ready[4]![1]], 0.1);
};

/** Both hands at the strings. Without cues they wait beside them. */
export const harping = (left: readonly Cue[], right: readonly Cue[], time: number, aspect = 16 / 9): Hand[] => [playing(-1, left, time, aspect), playing(1, right, time, aspect)];
