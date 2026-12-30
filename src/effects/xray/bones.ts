import { add, distance, mix, scale, sub, unit, type Point } from '../../gesture/geometry';
import type { Hand } from '../../gesture/hand';
import type { Body, Face } from '../../tracking/types';

/** Numbers per vertex: x, y, across, radius, hollow, weight. */
export const STRIDE = 6;
const LIMIT = 12000;

interface Shape {
  /** Radius along the bone, from 0 at one end to 1 at the other. */
  radius: (t: number) => number;
  /** Share of the bone that is marrow, which barely stops X-rays. */
  hollow: number;
  /** How strongly a given thickness shows up. */
  weight: number;
}

/** How sure the tracker must be of a shoulder or an elbow. */
const SURE = 0.4;

const spot = ({ points }: Body, i: number): Point => ({ x: points[i * 3]!, y: points[i * 3 + 1]! });

/** The elbow that belongs to a hand, if it is in the picture. */
export const elbowOf = ({ points: [wrist] }: Hand, palm: number, body: Body | null): Point | null => {
  if (!body) return null;
  // Points 15 and 16 are the wrists as the body tracker sees them.
  const [near, gap] = [15, 16].map((i) => [i, distance(spot(body, i), wrist!)] as const).toSorted((a, b) => a[1] - b[1])[0]!;
  const elbow = near - 2;
  return gap < palm && body.visible[elbow]! > SURE ? spot(body, elbow) : null;
};

/** Long bones are thin in the middle and knobbly at both ends. */
const longBone = (size: number, knob = 0.5) => (t: number) =>
  size * (1 + knob * (Math.exp(-((t / 0.16) ** 2)) + Math.exp(-(((1 - t) / 0.16) ** 2))));

/** Two ends of a bone, a little short of the joints on both sides. */
const between = (a: Point, b: Point, gap: number) => [mix(a, b, gap), mix(a, b, 1 - gap)] as const;

/** Collects every bone of one frame as strips of triangles. */
export class Bones {
  readonly data = new Float32Array(LIMIT * STRIDE);
  count = 0;

  clear() {
    this.count = 0;
  }

  /** A bone that follows a line of points, rounded at both ends. */
  add(line: readonly Point[], { radius, hollow, weight }: Shape) {
    const steps = line.length;
    let length = 0;
    const along = line.map((p, i) => (i ? (length += distance(p, line[i - 1]!)) : 0));
    if (length < 1e-5 || this.count + steps * 2 + 2 > LIMIT) return;
    for (let i = 0; i < steps; i++) {
      const t = along[i]! / length;
      const heading = unit(sub(line[Math.min(i + 1, steps - 1)]!, line[Math.max(i - 1, 0)]!));
      const full = radius(t);
      const cap = Math.min(1, Math.min(along[i]!, length - along[i]!) / full);
      const r = full * Math.sqrt(Math.max(0, 1 - (1 - cap) ** 2));
      const shaft = hollow * Math.min(1, Math.min(t, 1 - t) / 0.14);
      const p = line[i]!;
      for (const side of [-1, 1]) {
        const vertex = [p.x - heading.y * r * side, p.y + heading.x * r * side, side, r, shaft, weight];
        // Repeat the first and last vertex, so separate bones are not joined.
        const copies = (i === 0 && side === -1) || (i === steps - 1 && side === 1) ? 2 : 1;
        for (let k = 0; k < copies; k++) this.data.set(vertex, this.count++ * STRIDE);
      }
    }
  }

  straight(a: Point, b: Point, shape: Shape, steps = 12) {
    // Ends need more points than the middle, to come out round.
    const line = Array.from({ length: steps + 1 }, (_, i) => mix(a, b, 0.5 - 0.5 * Math.cos((i / steps) * Math.PI)));
    this.add(line, shape);
  }

  curve(p: readonly [Point, Point, Point, Point], shape: Shape, steps = 18) {
    const line = Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps;
      const k = 1 - t;
      const [a, b, c, d] = [k * k * k, 3 * k * k * t, 3 * k * t * t, t * t * t];
      return {
        x: a * p[0].x + b * p[1].x + c * p[2].x + d * p[3].x,
        y: a * p[0].y + b * p[1].y + c * p[2].y + d * p[3].y,
      };
    });
    this.add(line, shape);
  }

  /** Finger bones, palm bones, wrist and the start of the forearm. */
  hand({ points: p }: Hand, palm: number, elbow: Point | null) {
    const cm = 9.5 / palm;
    const shape = (size: number, hollow = 0.55, weight = 3.4): Shape => ({ radius: longBone(size / cm), hollow, weight: weight * cm });

    const fingers = [
      { joints: [1, 2, 3, 4], sizes: [0.42, 0.36, 0.3] },
      { joints: [5, 6, 7, 8], sizes: [0.36, 0.3, 0.24] },
      { joints: [9, 10, 11, 12], sizes: [0.38, 0.31, 0.25] },
      { joints: [13, 14, 15, 16], sizes: [0.35, 0.29, 0.24] },
      { joints: [17, 18, 19, 20], sizes: [0.3, 0.25, 0.21] },
    ];
    for (const { joints, sizes } of fingers) {
      sizes.forEach((size, i) => {
        const [a, b] = between(p[joints[i]!]!, p[joints[i + 1]!]!, 0.05);
        // Fingertips end in a small tuft.
        this.straight(a, i === sizes.length - 1 ? mix(a, b, 0.86) : b, shape(size));
      });
    }

    const wrist = p[0]!;
    const forward = unit(sub(p[9]!, wrist));
    const across = unit(sub(p[5]!, p[17]!));
    const bases = [5, 9, 13, 17].map((knuckle, i) => add(mix(wrist, p[knuckle]!, 0.34), scale(across, (0.1 - i * 0.055) * palm)));
    bases.forEach((base, i) => {
      const [a, b] = between(base, p[[5, 9, 13, 17][i]!]!, 0.02);
      this.straight(a, b, shape(0.36 - i * 0.02));
    });
    // Eight small wrist bones in two rows.
    const pebble = (forwards: number, sideways: number, size: number) => {
      const at = add(wrist, add(scale(forward, forwards * palm), scale(across, sideways * palm)));
      const half = scale(across, size / cm);
      this.straight(sub(at, half), add(at, half), { radius: () => (size * 0.85) / cm, hollow: 0.35, weight: 2 * cm }, 10);
    };
    for (const [f, s, size] of [[0.23, 0.2, 0.6], [0.24, 0.07, 0.55], [0.24, -0.06, 0.6], [0.22, -0.19, 0.55], [0.09, 0.14, 0.65], [0.1, 0, 0.6], [0.08, -0.13, 0.52], [0.13, -0.21, 0.36]] as const) pebble(f, s, size);
    // Radius and ulna, running back to the elbow, or straight on if it is not
    // in the picture.
    const end = elbow ?? sub(wrist, scale(forward, 2.4 * palm));
    const back = unit(sub(end, wrist));
    const side = scale({ x: -back.y, y: back.x }, Math.sign(across.y * back.x - across.x * back.y) || 1);
    for (const [s, size] of [[0.12, 0.62], [-0.14, 0.42]] as const) {
      const a = add(wrist, add(scale(back, 0.05 * palm), scale(side, s * palm)));
      const b = add(end, scale(side, s * 0.5 * palm));
      this.straight(a, b, { radius: (t) => (size / cm) * (1.5 - 0.75 * Math.min(1, t / 0.22) + 0.2 * t), hollow: 0.62, weight: 2.4 * cm }, 16);
    }
  }

  /** Neck, collar bones, ribs, breastbone and upper arms. */
  torso(body: Body | null, face: Face | null, aspect: number) {
    const head = face && { x: face.points[152 * 3]!, y: face.points[152 * 3 + 1]!, tall: Math.hypot(face.points[30]! - face.points[456]!, face.points[31]! - face.points[457]!) };
    let [a, b]: [Point, Point] = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
    /** Elbows on the left and on the right of the picture. */
    let elbows: (Point | null)[] = [null, null];
    if (body && Math.min(body.visible[11]!, body.visible[12]!) > SURE) {
      [a, b] = [spot(body, 11), spot(body, 12)];
      elbows = [13, 14].map((i) => (body.visible[i]! > SURE ? spot(body, i) : null));
      if (a.x > b.x) {
        [a, b] = [b, a];
        elbows.reverse();
      }
    } else if (head) {
      // No shoulders to go by: shoulders are about two face heights apart.
      a = { x: head.x - head.tall * 0.95, y: head.y + head.tall * 0.62 };
      b = { x: head.x + head.tall * 0.95, y: head.y + head.tall * 0.62 };
    } else return;

    const wide = distance(a, b);
    if (wide < 0.05 || wide > aspect * 1.5) return;
    const right = unit(sub(b, a));
    const down = { x: -right.y, y: right.x };
    const middle = mix(a, b, 0.5);
    const place = (x: number, y: number) => add(middle, add(scale(right, x * wide), scale(down, y * wide)));
    const cm = 38 / wide;
    // Proportions below are in shoulder widths, measured on BodyParts3D.
    const vertebra = (at_: Point, heading: Point, width: number, height: number, weight: number) => {
      const half = scale({ x: -heading.y, y: heading.x }, width / 2 / cm);
      this.straight(sub(at_, half), add(at_, half), { radius: () => height / 2 / cm, hollow: 0.55, weight: weight * cm }, 10);
    };
    // Neck: seven bones between the skull and the ribs, bending with the head.
    const base = place(0, -0.165);
    const top = head ? { x: head.x, y: head.y - head.tall * 0.2 } : place(0, -0.44);
    const neck = unit(sub(base, top));
    const pitch = distance(top, base) / 6.5;
    // The upper two sit behind the jaw, where the skull is already bright.
    for (let i = 0; i < 7; i++) vertebra(add(top, scale(neck, pitch * i)), neck, 2.5 + i * 0.22, pitch * cm * 0.72, i < 2 ? 0.3 : 0.7);
    for (let i = 0; i < 12; i++) vertebra(place(0, -0.145 + i * 0.073), down, 2.7 + i * 0.1, 2.15, 0.75);

    const reach = [0.21, 0.29, 0.33, 0.355, 0.384, 0.406, 0.414, 0.401, 0.39, 0.373, 0.336, 0.26];
    for (const s of [-1, 1]) {
      reach.forEach((x, i) => {
        const last = i < 7 ? 152 : i < 10 ? 140 : i === 10 ? 105 : 80;
        const rib = Array.from({ length: 25 }, (_, k) => {
          const turn = 4 + ((last - 4) * k) / 24;
          return place(s * (0.037 + (x - 0.037) * Math.sin((turn * Math.PI) / 180)), -0.18 + 0.075 * i + ((0.18 + 0.025 * i) * turn) / 150);
        });
        this.add(rib, { radius: (t) => (0.46 + 0.16 * t) / cm, hollow: 0.5, weight: 1.15 * cm });
      });
      this.curve([place(s * 0.05, -0.01), place(s * 0.18, 0.012), place(s * 0.29, -0.095), place(s * 0.43, -0.1)], { radius: longBone(0.52 / cm, 0.4), hollow: 0.5, weight: 1.35 * cm });
      // Shoulder blade edge, then the upper arm.
      this.curve([place(s * 0.44, -0.02), place(s * 0.33, 0.1), place(s * 0.24, 0.24), place(s * 0.29, 0.38)], { radius: () => 0.34 / cm, hollow: 0.4, weight: 0.8 * cm });
      this.straight(place(s * 0.5, -0.02), elbows[s < 0 ? 0 : 1] ?? place(s * 0.56, 0.93), { radius: (t) => (1.0 / cm) * (2.1 - 1.1 * Math.min(1, t / 0.1) + 0.5 * Math.max(0, (t - 0.85) / 0.15)), hollow: 0.6, weight: 0.95 * cm }, 20);
    }
    // Breastbone: a wide handle on a narrow blade.
    this.straight(place(0, -0.03), place(0, 0.42), { radius: (t) => (t < 0.28 ? 2.5 - 2.6 * t : 1.55 + 0.35 * Math.sin(t * 5)) / cm, hollow: 0.75, weight: 0.42 * cm }, 18);
  }
}
