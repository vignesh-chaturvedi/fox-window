import { FACE_POINTS } from '../face/reference-face';
import { distance, type Point } from '../gesture/geometry';
import type { Hand } from '../gesture/hand';
import { HALF_VIEW, MOODS, type Body, type Face, type Mood, type Tracking } from '../tracking/types';

/**
 * A drawn person who makes the gesture, for visitors without a camera and for
 * tests. The drawing is made from the same points the trackers would report, so
 * every effect lines up with it exactly as it does with a real person.
 */

const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
const LIPS = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185];
const MOUTH = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191];
const EYES = [
  { lower: [33, 7, 163, 144, 145, 153, 154, 155, 133], upper: [33, 246, 161, 160, 159, 158, 157, 173, 133], x: -3.15 },
  { lower: [263, 249, 390, 373, 374, 380, 381, 382, 362], upper: [263, 466, 388, 387, 386, 385, 384, 398, 362], x: 3.15 },
];
const BROWS = [
  [46, 53, 52, 65, 55, 107, 66, 105, 63, 70],
  [276, 283, 282, 295, 285, 336, 296, 334, 293, 300],
];

const SKIN = '#e9ae86';
const SKIN_SHADE = '#c97f5c';
const SKIN_LINE = '#a9603f';
const HAIR = '#1c1a2e';
const HAIR_SHINE = '#454071';
const COAT = '#d8552f';
const COAT_SHADE = '#a83a1f';
const COAT_LIGHT = '#ec7a4c';

const ease = (t: number) => t * t * (3 - 2 * t);
const clamp = (t: number) => Math.min(1, Math.max(0, t));
/** Rises past 1 a little and settles, like a hand that stretches and relaxes. */
const spring = (t: number) => 1 - Math.pow(2, -9 * t) * Math.cos(t * 9) * (1 - t);

const elbowOf = (shoulder: Point, wrist: Point, side: -1 | 1): Point => ({
  x: (shoulder.x + wrist.x) / 2 + side * 0.2,
  y: Math.max(wrist.y, shoulder.y) + 0.1,
});

const CALM = Object.fromEntries(MOODS.map((name) => [name, 0])) as Mood;

/** How far the head is from the camera, in centimetres. */
const DISTANCE = -43;

/** Seconds from one window to the next. */
export const LOOP = 6.4;

/** How far apart the hands are at a given time: 0 touching, 1 stretched. */
const stretchAt = (time: number) => {
  const t = time % LOOP;
  if (t < 0.35) return 0;
  if (t < 1.45) return spring((t - 0.35) / 1.1);
  if (t < LOOP - 0.85) return 1;
  return 1 - ease(clamp((t - (LOOP - 0.85)) / 0.55));
};

/** Points of one hand in palm lengths: forward, then towards the thumb side. */
type Pose = readonly (readonly [number, number, number])[];
const OPEN: Pose = [
  [0, 0, 0], [0.2, 0.22, -0.05], [0.44, 0.56, -0.1], [0.68, 0.86, -0.14], [0.9, 1.1, -0.18],
  [0.98, 0.06, 0], [1.33, -0.24, -0.04], [1.54, -0.46, -0.06], [1.7, -0.66, -0.08],
  [1, -0.14, 0.02], [1.27, -0.36, -0.2], [1.07, -0.43, -0.34], [0.86, -0.32, -0.3],
  [0.93, -0.33, 0.04], [1.15, -0.55, -0.18], [0.95, -0.6, -0.3], [0.76, -0.48, -0.26],
  [0.83, -0.5, 0.06], [1, -0.69, -0.12], [0.84, -0.73, -0.22], [0.68, -0.63, -0.2],
];
const SHUT: Pose = OPEN.map((p, i) => {
  const closed: Record<number, [number, number, number]> = {
    2: [0.56, 0.42, -0.1], 3: [0.93, 0.52, -0.16], 4: [1.25, 0.46, -0.2],
    6: [1.4, 0, -0.06], 7: [1.55, 0.14, -0.1], 8: [1.62, 0.31, -0.12],
  };
  return closed[i] ?? p;
});

export interface Scene extends Tracking {
  time: number;
  face: Face;
  body: Body;
  /** 0 with the lips together, 1 with the mouth wide open. */
  mouth: number;
}

export class Performer {
  constructor(readonly aspect = 16 / 9) {}

  /**
   * Where everything is at `time`. Pure, so any moment can be drawn again. Hands
   * can be given, for someone who does more than opening windows.
   */
  pose(time: number, given?: Hand[]): Scene {
    const stretch = stretchAt(time);
    const talking = Math.max(0, Math.sin(time * 5.3) * Math.sin(time * 1.7 + 0.5));
    const mouth = 0.75 * talking;
    const face = this.face(time, mouth);
    const middle = this.project(face.matrix, [0, 0.4, 2]);
    const tilt = 0.1 * Math.sin(time * 0.9 + 0.4);
    const width = 0.03 + 0.68 * stretch;
    const at = {
      x: middle.x + 0.03 * Math.sin(time * 0.8) * stretch,
      y: middle.y + 0.012 * Math.sin(time * 1.3) + 0.05 * (1 - stretch),
    };
    const hands = given ?? ([-1, 1] as const).map((side) => this.hand(side, at, width, tilt, stretch, time));
    return { time, mouth, face, hands, body: this.body(time, hands) };
  }

  private face(time: number, mouth: number): Face {
    const yaw = 0.34 * Math.sin(time * 0.85);
    const pitch = 0.07 * Math.sin(time * 0.7 + 1);
    const roll = 0.07 * Math.sin(time * 0.6 + 2);
    const [cy, sy, cp, sp, cr, sr] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch), Math.cos(roll), Math.sin(roll)];
    // roll * yaw * pitch, column by column
    const matrix = new Float32Array([
      cr * cy, sr * cy, -sy, 0,
      cr * sy * sp - sr * cp, sr * sy * sp + cr * cp, cy * sp, 0,
      cr * sy * cp + sr * sp, sr * sy * cp - cr * sp, cy * cp, 0,
      1.2 * Math.sin(time * 0.5), 3.4 + 0.3 * Math.sin(time * 1.1), DISTANCE, 1,
    ]);
    const wink = Math.abs(((time + 1.2) % 3.3) - 0.1) / 0.1;
    const lids = clamp(1 - wink);

    const points = new Float32Array(478 * 3);
    const put = (i: number, p: readonly [number, number, number]) => {
      const q = this.project(matrix, p);
      points.set([q.x, q.y, q.z], i * 3);
    };
    for (let i = 0; i < 468; i++) {
      const p: [number, number, number] = [FACE_POINTS[i * 3]!, FACE_POINTS[i * 3 + 1]!, FACE_POINTS[i * 3 + 2]!];
      // Everything below the lip line swings down with the jaw.
      const low = clamp((-4.24 - p[1]) / 0.35) * (1 - 0.35 * clamp((Math.abs(p[0]) - 1.2) / 5));
      p[1] -= 1.9 * mouth * low;
      p[2] -= 0.7 * mouth * low;
      put(i, p);
    }
    for (const { lower, upper } of EYES) {
      upper.forEach((u, k) => {
        for (const axis of [0, 1, 2]) {
          const from = points[u * 3 + axis]!;
          points[u * 3 + axis] = from + (points[lower[k]! * 3 + axis]! - from) * lids;
        }
      });
    }
    EYES.forEach(({ x }, eye) => {
      const gaze = 0.25 * Math.sin(time * 1.1);
      const start = 468 + eye * 5;
      put(start, [x + gaze, 2.6, 3.9]);
      [[0.6, 0], [0, 0.6], [-0.6, 0], [0, -0.6]].forEach(([dx, dy], k) => put(start + 1 + k, [x + gaze + dx!, 2.6 + dy!, 3.85]));
    });
    return { points, matrix, mood: { ...CALM, jawOpen: mouth * 0.8, eyeBlinkLeft: lids, eyeBlinkRight: lids } };
  }

  private hand(side: -1 | 1, at: Point, width: number, tilt: number, stretch: number, time: number): Hand {
    const palm = 0.222;
    const wobble = 0.05 * Math.sin(time * 1.2 + side) + 0.06 * side;
    // The left-hand side points right and the other mirrors it.
    const angle = tilt + wobble * stretch;
    const forward = { x: -side * Math.cos(angle * -side), y: Math.sin(angle * -side) * 1 };
    const down = { x: -forward.y * -side, y: Math.abs(forward.x) };
    const local = OPEN.map((open, i) => open.map((v, axis) => v * stretch + SHUT[i]![axis]! * (1 - stretch)) as [number, number, number]);
    const grip = [0, 1].map((axis) => (local[4]![axis]! + local[8]![axis]!) / 2);
    const edge = { x: at.x + (side * width * Math.cos(tilt)) / 2, y: at.y + (side * width * Math.sin(tilt)) / 2 };
    const points = local.map(([f, d]) => ({
      x: edge.x + ((f - grip[0]!) * forward.x + (d - grip[1]!) * down.x) * palm,
      y: edge.y + ((f - grip[0]!) * forward.y + (d - grip[1]!) * down.y) * palm,
    }));
    const world = local.map(([f, d, z]) => ({ x: f * 0.095, y: d * 0.095, z: z * 0.095 }));
    return { points, world, depth: local.map(([, , z]) => -z * palm), side: side < 0 ? 'left' : 'right', score: 0.98 };
  }

  private body(time: number, hands: Hand[]): Body {
    const points = new Float32Array(33 * 3);
    const visible = new Float32Array(33);
    const breathe = 0.004 * Math.sin(time * 1.6);
    const middle = this.aspect / 2 + 0.01 * Math.sin(time * 0.5);
    const set = (i: number, x: number, y: number) => {
      points.set([x, y, 0], i * 3);
      visible[i] = 1;
    };
    set(11, middle - 0.33, 0.87 - breathe);
    set(12, middle + 0.33, 0.87 - breathe);
    set(23, middle - 0.2, 1.75);
    set(24, middle + 0.2, 1.75);
    visible[23] = visible[24] = 0.1;
    hands.forEach(({ points: [wrist] }, i) => {
      const elbow = elbowOf({ x: points[(11 + i) * 3]!, y: 0.95 }, wrist!, i ? 1 : -1);
      set(13 + i, elbow.x, elbow.y);
      set(15 + i, wrist!.x, wrist!.y);
    });
    return { points, visible };
  }

  /** Reference-face centimetres to picture space. */
  private project(m: Float32Array, [x, y, z]: readonly [number, number, number]) {
    const cx = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
    const cy = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
    const cz = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
    const k = 1 / (-cz * 2 * HALF_VIEW);
    return { x: this.aspect / 2 + cx * k, y: 0.5 - cy * k, z: (-cz + DISTANCE) * k };
  }

  draw(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, scene: Scene) {
    const { width, height } = ctx.canvas;
    ctx.setTransform(height, 0, 0, height, (width - height * this.aspect) / 2, 0);
    ctx.lineJoin = ctx.lineCap = 'round';
    this.room(ctx);
    this.person(ctx, scene);
    for (const hand of scene.hands) this.drawHand(ctx, hand, scene);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  /** The same person as a white shape on black. */
  drawMask(ctx: Ctx, scene: Scene) {
    const { width, height } = ctx.canvas;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, width, height);
    ctx.setTransform(height, 0, 0, height, (width - height * this.aspect) / 2, 0);
    ctx.lineJoin = ctx.lineCap = 'round';
    this.person(ctx, scene);
    for (const hand of scene.hands) this.drawHand(ctx, hand, scene);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'source-over';
  }

  private room(ctx: Ctx) {
    const wall = ctx.createLinearGradient(0, 0, this.aspect, 1);
    wall.addColorStop(0, '#5d6f86');
    wall.addColorStop(0.55, '#3f4b66');
    wall.addColorStop(1, '#2b3049');
    ctx.fillStyle = wall;
    ctx.fillRect(-1, 0, this.aspect + 2, 1);
    // Daylight from a window out of view.
    ctx.fillStyle = 'rgba(255, 232, 196, 0.13)';
    for (const x of [0.12, 0.34]) path(ctx, [[x, 0], [x + 0.17, 0], [x + 0.47, 1], [x + 0.27, 1]]);
    // A shelf with a few things on it, so the background has some detail.
    ctx.fillStyle = '#26293f';
    ctx.fillRect(1.32, 0.34, 0.5, 0.018);
    [['#d9a441', 0.05, 0.13], ['#8c4a4a', 0.035, 0.16], ['#6f8f7a', 0.045, 0.11], ['#c9c2b2', 0.03, 0.15]].reduce((x, [colour, w, h]) => {
      ctx.fillStyle = colour as string;
      ctx.fillRect(x, 0.34 - (h as number), w as number, h as number);
      return x + (w as number) + 0.006;
    }, 1.38);
    ctx.fillStyle = '#7d8f5e';
    for (let i = 0; i < 7; i++) {
      const a = -Math.PI / 2 + (i - 3) * 0.33;
      ellipse(ctx, 1.68 + Math.cos(a) * 0.05, 0.27 + Math.sin(a) * 0.06, 0.055, 0.016, a);
    }
    ctx.fillStyle = '#b5673f';
    path(ctx, [[1.645, 0.27], [1.715, 0.27], [1.705, 0.34], [1.655, 0.34]]);
  }

  private person(ctx: Ctx, { face, body, mouth }: Scene) {
    const m = face.matrix;
    const at = (x: number, y: number, z: number) => this.project(m, [x, y, z]);
    const p = (i: number) => ({ x: face.points[i * 3]!, y: face.points[i * 3 + 1]! });
    const ring = (rx: number, ry: number, cy: number, z: number, n = 36) =>
      Array.from({ length: n }, (_, i) => at(rx * Math.cos((i / n) * 2 * Math.PI), cy + ry * Math.sin((i / n) * 2 * Math.PI), z));
    const left = { x: body.points[33]!, y: body.points[34]! };
    const right = { x: body.points[36]!, y: body.points[37]! };

    // Hair behind the head, then the hood, the neck, and the coat in front.
    ctx.fillStyle = HAIR;
    smooth(ctx, ring(9.4, 10.6, 2.6, -6));
    const middle = (left.x + right.x) / 2;
    const base = (left.y + right.y) / 2;
    ctx.fillStyle = COAT_SHADE;
    smooth(ctx, [[-0.235, -0.02], [-0.18, -0.115], [0, -0.15], [0.18, -0.115], [0.235, -0.02], [0, 0.12]].map(([x, y]) => ({ x: middle + x!, y: base + y! })));
    const [jawL, jawR] = [at(-3.9, -5.6, -3), at(3.9, -5.6, -3)];
    const chin = p(152);
    const neck = new Path2D();
    neck.moveTo(jawL.x, jawL.y);
    neck.bezierCurveTo(jawL.x + 0.008, jawL.y + 0.07, middle - 0.064, base - 0.13, middle - 0.07, base - 0.075);
    neck.quadraticCurveTo(middle - 0.08, base - 0.03, middle - 0.15, base + 0.01);
    neck.lineTo(middle, base + 0.1);
    neck.lineTo(middle + 0.15, base + 0.01);
    neck.quadraticCurveTo(middle + 0.08, base - 0.03, middle + 0.07, base - 0.075);
    neck.bezierCurveTo(middle + 0.064, base - 0.13, jawR.x - 0.008, jawR.y + 0.07, jawR.x, jawR.y);
    ctx.fillStyle = SKIN_SHADE;
    ctx.fill(neck);
    ctx.save();
    ctx.clip(neck);
    ctx.fillStyle = '#a95f42';
    ellipse(ctx, chin.x + 0.012, chin.y - 0.012, 0.115, 0.062, 0);
    ctx.restore();
    // Collar bones.
    ctx.strokeStyle = 'rgba(150, 78, 52, 0.6)';
    ctx.lineWidth = 0.004;
    for (const s of [-1, 1]) stroke(ctx, [{ x: middle + s * 0.018, y: base + 0.018 }, { x: middle + s * 0.05, y: base + 0.006 }, { x: middle + s * 0.09, y: base + 0.002 }]);

    const coat = ctx.createLinearGradient(left.x, 0.8, right.x, 1);
    coat.addColorStop(0, COAT_LIGHT);
    coat.addColorStop(0.5, COAT);
    coat.addColorStop(1, COAT_SHADE);
    ctx.fillStyle = coat;
    ctx.beginPath();
    ctx.moveTo(left.x - 0.13, 1.05);
    ctx.bezierCurveTo(left.x - 0.1, base, left.x + 0.05, base - 0.02, middle - 0.15, base - 0.055);
    ctx.quadraticCurveTo(middle, base + 0.15, middle + 0.15, base - 0.055);
    ctx.bezierCurveTo(right.x - 0.05, base - 0.02, right.x + 0.1, base, right.x + 0.13, 1.05);
    ctx.fill();
    // The rim of the hood falls around the neck like a collar.
    for (const s of [-1, 1]) {
      const spot = (x: number, y: number): [number, number] => [middle + s * x, base + y];
      ctx.fillStyle = s < 0 ? COAT_LIGHT : COAT;
      ctx.beginPath();
      ctx.moveTo(...spot(0.105, -0.115));
      ctx.bezierCurveTo(...spot(0.18, -0.1), ...spot(0.235, -0.03), ...spot(0.16, 0.035));
      ctx.quadraticCurveTo(...spot(0.08, 0.1), ...spot(0.004, 0.105));
      ctx.quadraticCurveTo(...spot(0.075, 0.05), ...spot(0.1, -0.02));
      ctx.quadraticCurveTo(...spot(0.115, -0.07), ...spot(0.105, -0.115));
      ctx.fill();
    }
    ctx.strokeStyle = '#f3e6d2';
    ctx.lineWidth = 0.006;
    for (const s of [-1, 1]) stroke(ctx, [{ x: middle + s * 0.042, y: base + 0.075 }, { x: middle + s * 0.05, y: base + 0.17 }]);

    // Ears, then the head itself with light from the left.
    ctx.fillStyle = SKIN_SHADE;
    for (const s of [-1, 1]) smooth(ctx, [at(s * 7.3, 2.6, -2.5), at(s * 9, 2.9, -3.6), at(s * 9.1, 0.6, -3.6), at(s * 7.8, -1.4, -2.6)]);
    const oval = OVAL.map(p);
    const [from, to] = [at(-7.5, 0, 0), at(7.5, 0, 0)];
    const skin = ctx.createLinearGradient(from.x, from.y, to.x, to.y);
    skin.addColorStop(0, '#f4c19b');
    skin.addColorStop(0.55, SKIN);
    skin.addColorStop(1, '#cf8a66');
    ctx.fillStyle = skin;
    smooth(ctx, oval);
    // Cheeks and the shadow under the fringe.
    for (const s of [-1, 1]) {
      const c = at(s * 4.3, -1.3, 4);
      const blush = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, 0.045);
      blush.addColorStop(0, 'rgba(226, 98, 82, 0.4)');
      blush.addColorStop(1, 'rgba(226, 98, 82, 0)');
      ctx.fillStyle = blush;
      ellipse(ctx, c.x, c.y, 0.045, 0.03, 0);
    }

    // Eyes.
    EYES.forEach(({ lower, upper }, eye) => {
      const iris = p(468 + eye * 5);
      // Drawn eyes look alive when they are larger than real ones.
      const wide = (i: number): Point => ({ x: iris.x + (p(i).x - iris.x) * 1.16, y: iris.y + (p(i).y - iris.y) * 1.62 });
      const rim = [...upper, ...lower.slice(1, -1).toReversed()].map(wide);
      const size = 0.0172;
      ctx.save();
      ctx.beginPath();
      trace(ctx, rim);
      ctx.fillStyle = '#fbf4ea';
      ctx.fill();
      ctx.clip();
      ctx.fillStyle = '#3d2a24';
      ellipse(ctx, iris.x, iris.y, size, size, 0);
      ctx.fillStyle = '#7a4a2c';
      ellipse(ctx, iris.x, iris.y + size * 0.3, size * 0.72, size * 0.6, 0);
      ctx.fillStyle = '#120c0e';
      ellipse(ctx, iris.x, iris.y, size * 0.48, size * 0.48, 0);
      ctx.fillStyle = '#fff';
      ellipse(ctx, iris.x - size * 0.35, iris.y - size * 0.4, size * 0.26, size * 0.26, 0);
      ctx.restore();
      ctx.strokeStyle = '#2a1a1c';
      ctx.lineWidth = 0.0055;
      stroke(ctx, upper.map(wide));
      ctx.strokeStyle = 'rgba(120, 62, 44, 0.55)';
      ctx.lineWidth = 0.002;
      stroke(ctx, lower.map(wide));
      stroke(ctx, upper.slice(1, -1).map((i) => ({ x: wide(i).x, y: wide(i).y - 0.0085 })));
    });
    ctx.fillStyle = '#2b2030';
    for (const brow of BROWS) smooth(ctx, brow.map(p));

    // Nose: one soft shadow and two nostrils.
    ctx.fillStyle = 'rgba(176, 98, 68, 0.38)';
    smooth(ctx, [at(0.5, 2.6, 5), at(1, -0.2, 6.6), at(1.9, -1.5, 5.2), at(0.6, -2, 6.3), at(0.2, -0.8, 7.3)]);
    ctx.fillStyle = '#8f4a35';
    for (const s of [-1, 1]) {
      const n = at(s * 0.78, -1.95, 5.9);
      ellipse(ctx, n.x, n.y, 0.0052, 0.003, -s * 0.25);
    }

    // Mouth.
    ctx.fillStyle = '#c4574c';
    smooth(ctx, LIPS.map(p));
    ctx.save();
    ctx.beginPath();
    trace(ctx, MOUTH.map(p));
    ctx.fillStyle = '#4a1420';
    ctx.fill();
    ctx.clip();
    if (mouth > 0.12) {
      const top = p(13);
      ctx.fillStyle = '#fdf6ea';
      ellipse(ctx, top.x, top.y - 0.002, 0.034, 0.011, 0);
      const low = p(14);
      ctx.fillStyle = '#cf5f62';
      ellipse(ctx, low.x, low.y + 0.004, 0.026, 0.013, 0);
    }
    ctx.restore();

    // Hair in front: a fringe in locks and two side pieces.
    const root = (x: number) => at(x, 11.4 - 0.05 * x * x, 1.5);
    ctx.fillStyle = HAIR;
    smooth(ctx, [at(-8.9, 3, -2), at(-8.8, 8.4, -1), at(-5.4, 12.6, -1), at(0, 14, -1), at(5.4, 12.6, -1), at(8.9, 8.4, -1), at(9, 3, -2), at(7.6, 6.4, 2.6), at(4, 8.6, 4.6), at(0, 9, 5), at(-4, 8.6, 4.6), at(-7.6, 6.4, 2.6)]);
    for (const [x, tip, low] of [[-6.6, -7.7, 2.8], [-4.6, -5.9, 4.4], [-2.6, -3.4, 4.9], [-0.6, -0.9, 4.6], [1.5, 1.9, 5], [3.6, 4.7, 4.6], [5.8, 7.1, 3.4]] as const) {
      const [a, b] = [root(x - 1.9), root(x + 1.9)];
      const end = at(tip, low, 5 - Math.abs(x) * 0.45);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo((a.x + end.x) / 2 - 0.004, (a.y + end.y) / 2 + 0.03, end.x, end.y);
      ctx.quadraticCurveTo((b.x + end.x) / 2 + 0.006, (b.y + end.y) / 2 + 0.02, b.x, b.y);
      ctx.fill();
    }
    for (const s of [-1, 1]) smooth(ctx, [at(s * 7.4, 6.5, 1), at(s * 9.4, 5, -2), at(s * 9.3, -3, -2.4), at(s * 7.9, -6.6, -1), at(s * 8, -1, -0.6), at(s * 7.7, 2, 0.6)]);
    ctx.strokeStyle = HAIR_SHINE;
    ctx.lineWidth = 0.011;
    stroke(ctx, [-5.6, -4, -2.4].map((x) => at(x, 10.9 - 0.13 * x * x * 0.7, 2)));
    ctx.lineWidth = 0.008;
    stroke(ctx, [0.6, 2, 3.4].map((x) => at(x, 11.1 - 0.09 * x * x, 2)));
  }

  private drawHand(ctx: Ctx, { points: p, side }: Hand, { body }: Scene) {
    const s = side === 'left' ? -1 : 1;
    const shoulder = { x: body.points[side === 'left' ? 33 : 36]!, y: 0.95 };
    const wrist = p[0]!;
    const elbow = elbowOf(shoulder, wrist, s);
    ctx.fillStyle = COAT_SHADE;
    capsule(ctx, shoulder, elbow, 0.085, 0.08);
    ctx.fillStyle = s < 0 ? COAT_LIGHT : COAT;
    const cuff = { x: wrist.x + (elbow.x - wrist.x) * 0.16, y: wrist.y + (elbow.y - wrist.y) * 0.16 };
    capsule(ctx, elbow, cuff, 0.085, 0.062);
    ctx.fillStyle = COAT_SHADE;
    capsule(ctx, cuff, { x: cuff.x + (elbow.x - wrist.x) * 0.05, y: cuff.y + (elbow.y - wrist.y) * 0.05 }, 0.066, 0.066);

    const fingers: [number[], number[]][] = [
      [[17, 18, 19, 20], [0.024, 0.021, 0.019, 0.016]],
      [[13, 14, 15, 16], [0.026, 0.024, 0.021, 0.018]],
      [[9, 10, 11, 12], [0.027, 0.025, 0.022, 0.019]],
      [[5, 6, 7, 8], [0.027, 0.024, 0.021, 0.017]],
      [[1, 2, 3, 4], [0.036, 0.03, 0.025, 0.02]],
    ];
    // A finger that reaches for the thumb passes in front of its neighbour.
    if (distance(p[12]!, p[4]!) < 0.09) fingers.splice(2, 2, fingers[3]!, fingers[2]!);
    const chain = ([joints, sizes]: [number[], number[]], grow: number, dx = 0, dy = 0) => {
      for (let i = 1; i < joints.length; i++) {
        const [a, b] = [p[joints[i - 1]!]!, p[joints[i]!]!];
        capsule(ctx, { x: a.x + dx, y: a.y + dy }, { x: b.x + dx, y: b.y + dy }, sizes[i - 1]! + grow, sizes[i]! + grow);
      }
    };
    const palm = (grow: number) => {
      capsule(ctx, wrist, p[5]!, 0.042 + grow, 0.03 + grow);
      capsule(ctx, wrist, p[9]!, 0.042 + grow, 0.03 + grow);
      capsule(ctx, wrist, p[13]!, 0.042 + grow, 0.029 + grow);
      capsule(ctx, wrist, p[17]!, 0.04 + grow, 0.027 + grow);
      capsule(ctx, p[1]!, p[5]!, 0.034 + grow, 0.026 + grow);
      capsule(ctx, cuff, wrist, 0.042 + grow, 0.042 + grow);
    };
    ctx.fillStyle = SKIN_LINE;
    palm(0.0028);
    ctx.fillStyle = SKIN_SHADE;
    palm(0);
    ctx.fillStyle = SKIN;
    capsule(ctx, { x: wrist.x, y: wrist.y - 0.004 }, { x: p[9]!.x, y: p[9]!.y - 0.004 }, 0.034, 0.026);
    capsule(ctx, { x: wrist.x, y: wrist.y - 0.004 }, { x: p[13]!.x, y: p[13]!.y - 0.004 }, 0.034, 0.024);
    for (const finger of fingers) {
      ctx.fillStyle = SKIN_LINE;
      chain(finger, 0.0028);
      ctx.fillStyle = SKIN_SHADE;
      chain(finger, 0);
      ctx.fillStyle = SKIN;
      chain(finger, -0.003, -0.0015, -0.003);
    }
  }
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const path = (ctx: Ctx, points: [number, number][]) => {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fill();
};
const trace = (ctx: Ctx, points: Point[]) => {
  points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
};
/** A closed curve that passes through the middle of every edge. */
const smooth = (ctx: Ctx, points: Point[]) => {
  ctx.beginPath();
  points.forEach((p, i) => {
    const next = points[(i + 1) % points.length]!;
    const middle = { x: (p.x + next.x) / 2, y: (p.y + next.y) / 2 };
    if (i === 0) {
      const last = points[points.length - 1]!;
      ctx.moveTo((last.x + p.x) / 2, (last.y + p.y) / 2);
    }
    ctx.quadraticCurveTo(p.x, p.y, middle.x, middle.y);
  });
  ctx.fill();
};
const stroke = (ctx: Ctx, points: Point[]) => {
  ctx.beginPath();
  points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.stroke();
};
const ellipse = (ctx: Ctx, x: number, y: number, rx: number, ry: number, turn: number) => {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2);
  ctx.fill();
};
/** A rounded bar that can be thicker at one end. */
const capsule = (ctx: Ctx, a: Point, b: Point, ra: number, rb: number) => {
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  ctx.beginPath();
  ctx.arc(a.x, a.y, ra, angle + Math.PI / 2, angle - Math.PI / 2);
  ctx.arc(b.x, b.y, rb, angle - Math.PI / 2, angle + Math.PI / 2);
  ctx.closePath();
  ctx.fill();
};
