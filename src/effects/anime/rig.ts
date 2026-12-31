import type { Point } from '../../gesture/geometry';
import type { Hand } from '../../gesture/hand';
import { OneEuro } from '../../gesture/one-euro';
import { HALF_VIEW, type Body, type Face } from '../../tracking/types';
import { add, cross, dot, mix, size, smooth, sub, times, unit, type V3 } from '../vector';
import type { Base } from './base';

/**
 * Moves the figure the way the person moves. Everything here is in the camera's
 * own space, in centimetres: x right, y up, z towards the camera.
 */

/** Three directions: where x, y and z of a joint point to, and how long they are. */
type Axes = [V3, V3, V3];

const along = ([x, y, z]: Axes, [a, b, c]: V3): V3 => add(add(times(x, a), times(y, b)), times(z, c));
/** Turns within a joint: first `inner`, then the joint itself. */
const within = (outer: Axes, inner: Axes): Axes => [along(outer, inner[0]), along(outer, inner[1]), along(outer, inner[2])];
const aroundX = (a: number): Axes => [[1, 0, 0], [0, Math.cos(a), Math.sin(a)], [0, -Math.sin(a), Math.cos(a)]];
const aroundY = (a: number): Axes => [[Math.cos(a), 0, -Math.sin(a)], [0, 1, 0], [Math.sin(a), 0, Math.cos(a)]];
const aroundZ = (a: number): Axes => [[Math.cos(a), Math.sin(a), 0], [-Math.sin(a), Math.cos(a), 0], [0, 0, 1]];
/** Somewhere between two turns, `t` of the way from `a` to `b`. */
const between = (a: Axes, b: Axes, t: number, scale: number): Axes => {
  const y = unit(mix(unit(a[1]), unit(b[1]), t));
  const x = unit(cross(y, unit(mix(unit(a[2]), unit(b[2]), t))));
  return [times(x, scale), times(y, scale), times(cross(x, y), scale)];
};

/**
 * Turns `axes` by the smallest angle that brings the direction `from`, given in
 * the joint's own space, to `to`. Lengths along it change by `stretch`.
 */
const aimed = (axes: Axes, from: V3, to: V3, stretch: number, scale: number): Axes => {
  const now = unit(along(axes, from));
  const goal = unit(to);
  const axis = cross(now, goal);
  const c = dot(now, goal);
  const k = c > -0.999 ? 1 / (1 + c) : 0;
  const turn = (v: V3): V3 => add(add(times(v, c), cross(axis, v)), times(axis, dot(axis, v) * k));
  return axes.map((v, i) => add(times(turn(unit(v)), scale), times(goal, (stretch - scale) * from[i]!))) as Axes;
};

/** The palm: along the hand, across it, and away from it. */
const frame = (wrist: V3, index: V3, little: V3) => {
  const long = sub(mix(index, little, 0.5), wrist);
  const wide = sub(index, little);
  const a = unit(long);
  const b = unit(sub(wide, times(a, dot(a, wide))));
  return { a, b, n: cross(a, b), long: size(long), wide: size(wide) };
};

/** The middle between the eyes, on the figure and on the reference face. */
const FIGURE_EYES: V3 = [0, 160.4, 9.2];
const REAL_EYES: V3 = [0, 2.55, 3.9];
/** How large the figure's head is next to a real one, and its body next to its head. */
const SCALE = 1.0;
const BODY = 1.17;
/** Lenses near a face stretch it. Drawn faces look better from further away. */
const FLAT = 0.42;
/** How sure the tracker must be of a shoulder. */
const SURE = 0.5;
/** Hands are drawn this far in front of the head, so in front of all hair. */
const REACH = 23;
/** Seconds an arm takes to follow a hand that appears, or to sink back. */
const RAISE = 0.14;
const FINGERS = [['Thumb', 1], ['Index', 5], ['Middle', 9], ['Ring', 13], ['Little', 17]] as const;
/** Seconds until the figure is gone when no face can be seen. */
const LINGER = 0.35;

export const HEAD_MIDDLE: V3 = [0, 163.5, 0.6];

/** Something soft on a spring, which stays behind when the head moves. */
class Swinger {
  private spot: V3 | null = null;
  private speed: V3 = [0, 0, 0];

  constructor(
    private readonly anchor: V3,
    private readonly stiffness: number,
    private readonly damping: number,
  ) {}

  /** How far it hangs back, in the camera's space. */
  update(place: (p: V3) => V3, dt: number): V3 {
    const goal = place(this.anchor);
    if (!this.spot || size(sub(goal, this.spot)) > 40) {
      this.spot = goal;
      this.speed = [0, 0, 0];
    }
    for (let left = Math.min(dt, 0.08); left > 0; left -= 1 / 240) {
      const step = Math.min(left, 1 / 240);
      const pull = sub(times(sub(goal, this.spot), this.stiffness), times(this.speed, this.damping));
      this.speed = add(this.speed, times(pull, step));
      this.spot = add(this.spot, times(this.speed, step));
    }
    const off = sub(this.spot, goal);
    const far = size(off);
    return far > 7 ? times(off, 7 / far) : off;
  }
}

export interface Character {
  /** Its resting expression. Each mood goes from 0 to 1. */
  mood: Partial<Record<string, number>>;
  /** Height of hair and horns above the eyes, in centimetres. */
  tall: number;
}

/** What there is to see of a person, all in picture space. */
export interface Sight {
  face: Face | null;
  body: Body | null;
  hands: readonly Hand[];
  aspect: number;
  /** Upper edge of the window. */
  top: number;
  /** 0 for a window between two hands, 1 when it fills the whole picture. */
  full: number;
}

/** An arm that follows a real one, and how much it does so. */
interface Arm {
  rows: Float32Array;
  weight: number;
}

export class Rig {
  /** Three rows of four numbers for every joint: from the figure to the camera. */
  readonly rows: Float32Array;
  readonly moods: Float32Array;
  readonly swings = new Float32Array(6 * 3);
  /** 0 when there is nobody, 1 when the figure is all there. */
  presence = 0;
  /** Rises while the mouth is wide open. */
  power = 0;
  /** How far the lips are apart, 0 to 1. */
  lips = 0;
  /** Distance of the head from the camera. */
  middle = 45;
  eyes: [Point, Point] = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
  head: Point = { x: 0, y: 0 };
  /** Picture heights in one centimetre, at the head. */
  perCentimetre = 0.01;
  /** How far the head is turned to the side, from -1 to 1. */
  turn = 0;
  centre: V3 = [0, 0, -45];

  private readonly rest: V3[];
  private readonly index: Map<string, number>;
  private readonly steady = new OneEuro(12, { minCutoff: 3.2, beta: 0.35, speedCutoff: 2 });
  private readonly calm = new OneEuro(17, { minCutoff: 4, beta: 5, speedCutoff: 2 });
  private readonly shoulders = new OneEuro(3, { minCutoff: 1.6, beta: 1.2, speedCutoff: 1 });
  private readonly groups = [
    new Swinger([0, 158, 12], 190, 15),
    new Swinger([0, 156, -11], 120, 11),
    new Swinger([10, 156, 2], 150, 12),
    new Swinger([-10, 156, 2], 150, 12),
    new Swinger([0, 178, 0], 210, 14),
    new Swinger([0, 142, 8], 170, 16),
  ];
  private last = 0;
  private full = 0;
  /** How large the head is drawn, next to its full size. */
  private zoom = 1;
  private readonly raised: Record<'L' | 'R', Arm>;

  constructor(
    base: Base,
    private readonly character: Character,
  ) {
    this.rest = base.joints.map(({ at }) => at);
    this.index = new Map(base.joints.map(({ name }, i) => [name, i]));
    this.rows = new Float32Array(base.joints.length * 12);
    this.moods = new Float32Array(base.moods.length);
    this.names = base.moods;
    this.raised = { L: { rows: this.rows.slice(), weight: 0 }, R: { rows: this.rows.slice(), weight: 0 } };
  }
  private readonly names: string[];

  /** Where a joint is, and which way it points. */
  private put(name: string, axes: Axes, at: V3, rows = this.rows) {
    const i = this.index.get(name)!;
    const moved = sub(at, along(axes, this.rest[i]!));
    for (const r of [0, 1, 2] as const) rows.set([axes[0][r], axes[1][r], axes[2][r], moved[r]], i * 12 + r * 4);
  }

  private restOf(name: string) {
    return this.rest[this.index.get(name)!]!;
  }

  /** Where a point of the figure goes if it hangs on this joint. */
  place(name: string, p: V3): V3 {
    const at = this.index.get(name)! * 12;
    const { rows } = this;
    return [0, 1, 2].map((r) => rows[at + r * 4]! * p[0] + rows[at + r * 4 + 1]! * p[1] + rows[at + r * 4 + 2]! * p[2] + rows[at + r * 4 + 3]!) as V3;
  }

  /** From the camera's space to the picture. */
  project([x, y, z]: V3, aspect: number): Point {
    const depth = this.middle + (-z - this.middle) * FLAT;
    const k = 0.5 / (depth * HALF_VIEW);
    return { x: aspect / 2 + x * k, y: 0.5 - y * k };
  }

  /** From the picture to the camera's space, at this depth. */
  private lift({ x, y }: Point, z: number, aspect: number): V3 {
    const k = 0.5 / ((this.middle + (-z - this.middle) * FLAT) * HALF_VIEW);
    return [(x - aspect / 2) / k, (0.5 - y) / k, z];
  }

  get lens() {
    return { uLens: HALF_VIEW, uMiddle: this.middle, uFlat: FLAT };
  }

  update({ face, body, hands, aspect, top, full }: Sight, time: number) {
    const dt = Math.max(0, Math.min(0.1, time - this.last));
    this.last = time;
    this.presence = Math.max(0, Math.min(1, this.presence + (face ? dt / 0.12 : -dt / LINGER)));
    this.full = full;
    if (!face) return;

    // The head, a little steadier than the tracker reports it.
    const m = this.steady.filter([0, 1, 2, 4, 5, 6, 8, 9, 10, 12, 13, 14].map((i) => (i < 12 ? face.matrix[i]! * 14 : face.matrix[i]!)), time, 1);
    const column = (i: number): V3 => [m[i]!, m[i + 1]!, m[i + 2]!];
    const long = size(column(3)) / 14;
    const z = unit(column(6));
    const x = unit(cross(column(3), z));
    const facing: Axes = [x, cross(z, x), z];
    const real: Axes = facing.map((axis) => times(axis, long)) as Axes;
    // In a small window the head shrinks a little, to leave room for its hair.
    const eyesAt = add(column(9), along(real, REAL_EYES));
    const room = full > 0.5 ? Infinity : (this.project(eyesAt, aspect).y - top) / (0.5 / (Math.max(8, -eyesAt[2]) * HALF_VIEW));
    const zoom = Math.max(0.8, Math.min(1, (room + 2.5) / (this.character.tall * 0.72)));
    this.zoom += (zoom - this.zoom) * (this.presence < 0.2 ? 1 : 1 - Math.exp(-dt / 0.22));
    const scale = long * SCALE * this.zoom;
    const head: Axes = facing.map((axis) => times(axis, scale)) as Axes;
    const eyes = add(eyesAt, times(real[1], (this.zoom - 1) * 11));
    const rest = (name: string) => this.restOf(name);
    const headAt = add(eyes, along(head, sub(rest('C_Head'), FIGURE_EYES)));
    this.put('C_Head', head, headAt);
    this.centre = add(eyes, along(head, sub(HEAD_MIDDLE, FIGURE_EYES)));
    this.middle = Math.max(8, -this.centre[2]);
    this.turn = facing[2][0];

    // Shoulders lean the way the real ones do, as far as those can be seen.
    const yaw = Math.atan2(facing[2][0], facing[2][2]);
    const roll = Math.atan2(facing[0][1], facing[0][0]);
    const pitch = Math.asin(Math.max(-1, Math.min(1, -facing[2][1])));
    let lean = roll * 0.3;
    if (body && Math.min(body.visible[11]!, body.visible[12]!) > SURE) {
      const [a, b] = [33, 36].map((i) => ({ x: body.points[i]!, y: body.points[i + 1]! })).toSorted((p, q) => p.x - q.x) as [Point, Point];
      const width = b.x - a.x;
      const perCentimetre = 0.5 / (this.middle * HALF_VIEW);
      if (width / perCentimetre > 20 && width / perCentimetre < 65) lean = Math.max(-0.4, Math.min(0.4, Math.atan2(a.y - b.y, width)));
    }
    const [chestYaw = 0, chestRoll = 0, chestPitch = 0] = this.shoulders.filter([yaw * 0.32, lean, pitch * 0.12], time);
    const breath = Math.sin(time * 1.5);
    const chestTurn = within(within(aroundZ(chestRoll), aroundY(chestYaw)), aroundX(chestPitch + 0.03));
    const chest: Axes = chestTurn.map((axis) => times(axis, scale * BODY)) as Axes;
    const neck = between(chest, head, 0.5, scale * (0.3 + 0.7 * BODY));
    const neckAt = add(headAt, along(neck, sub(rest('C_Neck'), rest('C_Head'))));
    const chestAt = add(neckAt, along(chest, sub(rest('C_UpperChest'), rest('C_Neck'))));
    this.put('C_Neck', neck, neckAt);
    this.put('C_UpperChest', chest, chestAt);
    this.arms(chest, chestAt, breath);
    this.reach(hands, body, chest, aspect, dt);
    this.look(face, head, time);

    this.head = this.project(this.centre, aspect);
    this.perCentimetre = 0.5 / (this.middle * HALF_VIEW);
    this.eyes = [1, -1].map((side) => this.project(this.place('C_Head', [side * 3.9, 160.2, 9.4]), aspect)) as [Point, Point];
    // Hair and hood follow a little later. Their distance is kept in the space
    // of the figure, which is where the shader adds it.
    this.groups.forEach((group, i) => {
      const [name, axes] = i < 5 ? (['C_Head', head] as const) : (['C_UpperChest', chest] as const);
      const off = group.update((p) => this.place(name, p), dt);
      this.swings.set(axes.map((axis) => dot(axis, off) / size(axis) ** 2), i * 3);
    });
  }

  /** Arms hang down, a little away from the body. */
  private arms(chest: Axes, chestAt: V3, breath: number) {
    const rest = (name: string) => this.restOf(name);
    for (const [side, sign] of [['L', 1], ['R', -1]] as const) {
      const from = (parent: V3, axes: Axes, name: string, before: string) => add(parent, along(axes, sub(rest(name), rest(before))));
      const shoulder = within(chest, aroundZ(sign * (0.015 + 0.012 * breath)));
      const shoulderAt = from(chestAt, chest, `${side}_Shoulder`, 'C_UpperChest');
      this.put(`${side}_Shoulder`, shoulder, shoulderAt);
      const upper = within(shoulder, within(aroundZ(-sign * 1.12), aroundY(sign * 0.12)));
      const upperAt = from(shoulderAt, shoulder, `${side}_UpperArm`, `${side}_Shoulder`);
      this.put(`${side}_UpperArm`, upper, upperAt);
      const lower = within(upper, aroundY(-sign * 0.3));
      const lowerAt = from(upperAt, upper, `${side}_LowerArm`, `${side}_UpperArm`);
      this.put(`${side}_LowerArm`, lower, lowerAt);
      const handAt = from(lowerAt, lower, `${side}_Hand`, `${side}_LowerArm`);
      this.put(`${side}_Hand`, lower, handAt);
      for (const finger of ['Thumb', 'Index', 'Middle', 'Ring', 'Little']) {
        let [before, at, axes] = [`${side}_Hand`, handAt, lower];
        for (const i of [1, 2, 3]) {
          const name = `${side}_${finger}${i}`;
          at = from(at, axes, name, before);
          if (finger !== 'Thumb') axes = within(axes, aroundZ(-sign * 0.25));
          this.put(name, axes, at);
          before = name;
        }
      }
    }
  }

  /** Arms follow the real ones, down to the last joint of every finger. */
  private reach(hands: readonly Hand[], body: Body | null, chest: Axes, aspect: number, dt: number) {
    const spot = (i: number): Point | null => (body && body.visible[i]! > SURE ? { x: body.points[i * 3]!, y: body.points[i * 3 + 1]! } : null);
    // The figure's left arm is on the right of the picture. Hands held in front
    // of the body confuse the body tracker, so two hands are told apart by place.
    const [x0, x1] = [hands[0]?.points[0]!.x ?? 0, hands[1]?.points[0]!.x ?? 0];
    const taken = new Map(hands.slice(0, 2).map((hand, i) => {
      const isRight = hands.length > 1 ? (i ? x1 > x0 : x0 >= x1) : hand.points[0]!.x > this.project(this.centre, aspect).x;
      return [isRight ? ('L' as const) : ('R' as const), hand];
    }));
    const elbow = (side: 'L' | 'R', wrist: Point) => {
      const [a, b] = [spot(11), spot(12)];
      if (!a || !b) return null;
      const shoulder = a.x > b.x === (side === 'L') ? 11 : 12;
      const seen = spot(shoulder + 4);
      // Only trust it if its wrist is where the hand really is.
      return seen && Math.hypot(seen.x - wrist.x, seen.y - wrist.y) < 9 * this.perCentimetre ? spot(shoulder + 2) : null;
    };
    for (const side of ['L', 'R'] as const) {
      const arm = this.raised[side];
      const found = taken.get(side);
      if (found) this.follow(side, found, elbow(side, found.points[0]!), chest, aspect, arm.rows);
      arm.weight = Math.max(0, Math.min(1, arm.weight + (found ? dt : -dt) / RAISE));
      if (!arm.weight) continue;
      const first = this.index.get(`${side}_UpperArm`)! * 12;
      const t = arm.weight * arm.weight * (3 - 2 * arm.weight);
      for (let i = first; i < first + 18 * 12; i++) this.rows[i]! += (arm.rows[i]! - this.rows[i]!) * t;
    }
  }

  private follow(side: 'L' | 'R', { points, depth }: Hand, elbowSpot: Point | null, chest: Axes, aspect: number, rows: Float32Array) {
    const rest = (name: string) => this.restOf(`${side}_${name}`);
    const front = this.centre[2] + REACH;
    const perCentimetre = 0.5 / ((this.middle - REACH * FLAT) * HALF_VIEW);
    const at = points.map((p, i) => this.lift(p, front + depth[i]! / perCentimetre, aspect));
    const own = frame(rest('Hand'), rest('Index1'), rest('Little1'));
    const real = frame(at[0]!, at[5]!, at[17]!);
    const scale = Math.max(0.4, Math.min(3, Math.max(real.long / own.long, (real.wide / own.wide) * 0.92)));
    const limit = (v: number) => Math.max(scale * 0.5, Math.min(scale * 1.2, v));
    const palm = [0, 1, 2].map((k) =>
      add(add(times(real.a, own.a[k]! * limit(real.long / own.long)), times(real.b, own.b[k]! * limit(real.wide / own.wide))), times(real.n, own.n[k]! * scale)),
    ) as Axes;
    const turned = [0, 1, 2].map((k) => add(add(times(real.a, own.a[k]!), times(real.b, own.b[k]!)), times(real.n, own.n[k]!))) as Axes;
    this.put(`${side}_Hand`, palm, at[0]!, rows);
    for (const [finger, first] of FINGERS) {
      for (const i of [0, 1, 2]) {
        const joint = rest(`${finger}${i + 1}`);
        const bone = i < 2 ? sub(rest(`${finger}${i + 2}`), joint) : times(sub(joint, rest(`${finger}${i}`)), 0.92);
        const real_ = sub(at[first + i + 1]!, at[first + i]!);
        const stretch = Math.max(scale * 0.25, Math.min(scale * 1.6, size(real_) / size(bone)));
        this.put(`${side}_${finger}${i + 1}`, aimed(turned, unit(bone), real_, stretch, scale * 0.88), at[first + i]!, rows);
      }
    }

    // Behind a small window the arm goes on straight behind the hand, which keeps
    // it out of the picture. Otherwise the elbow is where the tracker sees it.
    const shoulder = this.place(`${side}_Shoulder`, rest('UpperArm'));
    const body = size(chest[0]);
    const lower = size(sub(rest('Hand'), rest('LowerArm'))) * body;
    const wrist = at[0]!;
    const straight = add(wrist, times(real.a, -lower));
    let elbow: V3 = [straight[0], straight[1], (shoulder[2] + wrist[2]) / 2];
    if (elbowSpot && this.full > 0) {
      const seen = this.lift(elbowSpot, elbow[2], aspect);
      const far = size(sub(seen, wrist)) / lower;
      if (far > 0.35 && far < 1.9) elbow = mix(elbow, seen, this.full);
    }
    const bone = (from: string, to: string, a: V3, b: V3, wide: number) => {
      const own_ = sub(rest(to), rest(from));
      this.put(`${side}_${from}`, aimed(chest, unit(own_), sub(b, a), size(sub(b, a)) / size(own_), wide), a, rows);
    };
    bone('UpperArm', 'LowerArm', shoulder, elbow, body);
    bone('LowerArm', 'Hand', elbow, wrist, Math.sqrt(body * Math.min(scale, body * 1.6)));
  }

  /** Expression and gaze: the character's own, moved by the person's. */
  private look({ mood: raw }: Face, head: Axes, time: number) {
    const [blinkL = 0, blinkR = 0, wide = 0, angry = 0, raised = 0, jaw = 0, pucker = 0, smile = 0, frown = 0, inL = 0, inR = 0, outL = 0, outR = 0, up = 0, down = 0, sneer = 0, sad = 0] = this.calm.filter(
      [
        raw.eyeBlinkLeft, raw.eyeBlinkRight, (raw.eyeWideLeft + raw.eyeWideRight) / 2, (raw.browDownLeft + raw.browDownRight) / 2,
        (raw.browOuterUpLeft + raw.browOuterUpRight) / 2, raw.jawOpen, Math.max(raw.mouthPucker, raw.mouthFunnel), (raw.mouthSmileLeft + raw.mouthSmileRight) / 2,
        (raw.mouthFrownLeft + raw.mouthFrownRight) / 2, raw.eyeLookInLeft, raw.eyeLookInRight, raw.eyeLookOutLeft, raw.eyeLookOutRight,
        (raw.eyeLookUpLeft + raw.eyeLookUpRight) / 2, (raw.eyeLookDownLeft + raw.eyeLookDownRight) / 2, (raw.mouthUpperUpLeft + raw.mouthUpperUpRight) / 2, raw.browInnerUp,
      ],
      time,
    );
    const open = smooth(0.06, 0.62, jaw);
    const round = smooth(0.25, 0.8, pucker);
    const glad = smooth(0.3, 0.85, smile);
    this.power = open * (1 - round * 0.5);
    const moved: Record<string, number> = {
      // Looking down half closes the lids, which is not a blink.
      EYE_Close_L: smooth(0.32, 0.72, blinkL - down * 0.25),
      EYE_Close_R: smooth(0.32, 0.72, blinkR - down * 0.25),
      EYE_Surprised: smooth(0.2, 0.7, wide) * 0.8,
      BRW_Angry: smooth(0.1, 0.6, angry),
      BRW_Surprised: smooth(0.35, 0.9, raised) * 0.8,
      BRW_Sorrow: smooth(0.5, 1, sad) * (1 - smooth(0.2, 0.6, raised)) * 0.5,
      MTH_A: open * (1 - round) * (1 - 0.35 * glad),
      MTH_O: open * round,
      MTH_U: round * (1 - open) * 0.8,
      MTH_Joy: open * glad * 0.35,
      MTH_Fun: glad * (1 - open) * 0.9,
      MTH_I: smooth(0.45, 0.9, sneer) * (1 - open) * (1 - round) * 0.6,
      MTH_Down: smooth(0.3, 0.8, frown) * (1 - open) * 0.7,
    };
    this.names.forEach((name, i) => {
      // Brows cannot go up and down at the same time.
      const own = (this.character.mood[name] ?? 0) * (name === 'BRW_Angry' ? 1 - moved['BRW_Surprised']! : 1);
      this.moods[i] = Math.min(1, own + (moved[name] ?? 0) * (1 - own));
    });
    this.lips = Math.max(open, moved['MTH_I']!);
    const sideways = Math.max(-1, Math.min(1, (outL + inR - inL - outR) / 1.1));
    const upwards = Math.max(-1, Math.min(1, (up - down * 0.8) / 0.8));
    const gaze = within(aroundY(sideways * 0.15), aroundX(-upwards * 0.07));
    for (const side of ['L', 'R']) {
      const name = `${side}_FaceEye`;
      this.put(name, within(head, gaze), this.place('C_Head', this.restOf(name)));
    }
  }
}
