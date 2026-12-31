import type { Packed } from '../packed';
import { add, dot, mix, smooth, sub, times, type V3 } from '../vector';
import { directionsOf, type Pulls, type Sculpture } from './sculpture';

/** Written by scripts/make-figure.mjs. */
export interface FigureFile {
  /** Centimetres and share of the texture in one step. */
  point: number;
  uv: number;
  joints: [name: string, x: number, y: number, z: number][];
  moods: string[];
  parts: { name: string; points: number; indices: number; joint?: number; moods?: number[] }[];
  /** Length of the packed numbers. The pictures follow. */
  numbers: number;
  pictures: Record<string, number>;
}

interface Part {
  places: V3[];
  uv: [number, number][];
  corners: number[];
  pulls: Pulls[];
  /** How far each mood moves every point. */
  moods: Map<number, V3[]>;
}

/** Pieces of the face that move with its mood. */
const FACE = ['skin', 'white', 'iris', 'mouth', 'brow', 'lash', 'line'];
/** Pieces with an outline that would otherwise show corners. */
const ROUND = new Set(['skin', 'ears', 'neck', 'hood', 'top', 'laces']);

/** Sample models have the round face of a child. This makes it a grown-up's. */
const older = ([x, y, z]: V3): V3 => {
  // A longer jaw, a little narrower.
  const down = Math.max(0, 159 - y);
  let [nx, ny] = [x * (1 - 0.05 * smooth(0, 9, down)), y - down * 0.085];
  // Smaller, calmer eyes.
  const side = Math.sign(x) || 1;
  const [ex, ey] = [side * 3.85, 160.2];
  const near = 1 - smooth(2.2, 5.2, Math.hypot((x - ex) * 0.8, y - ey));
  nx += (ex - x) * 0.05 * near;
  ny += (ey - y) * 0.13 * near;
  return [nx, ny, z];
};

/** The corner of the eye runs out along the face, instead of standing off it. */
const tucked = ([x, y, z]: V3): V3 => {
  const over = Math.max(0, Math.abs(x) - 6.3) * 0.62;
  return [x - Math.sign(x) * over, y, z + over * 0.8];
};

/** The figure both characters are built on. */
export class Base {
  readonly joints: { name: string; at: V3 }[];
  readonly moods: string[];
  readonly parts = new Map<string, Part>();
  private readonly pictures = new Map<string, Blob>();

  constructor(file: Packed<FigureFile>) {
    const { point, uv, joints, moods, parts, numbers, pictures } = file.head;
    this.joints = joints.map(([name, ...at]) => ({ name, at }));
    this.moods = moods;
    for (const { name, points, indices, joint, moods: moved = [] } of parts) {
      const places = Array.from({ length: points }, (): V3 => [0, 0, 0]);
      for (const k of [0, 1, 2] as const) file.column(points, (v, i) => (places[i]![k] = v * point));
      const onTexture = places.map((): [number, number] => [0, 0]);
      for (const k of [0, 1] as const) file.column(points, (v, i) => (onTexture[i]![k] = v * uv));
      const corners: number[] = [];
      file.corners(indices, (p) => corners.push(p));
      const pulls = places.map(() => (joint === undefined ? Array.from({ length: 4 }, (): [number, number] => [0, 0]) : [[joint, 255] as [number, number]]));
      if (joint === undefined) for (const k of [0, 1, 2, 3]) for (const which of [0, 1] as const) file.column(points, (v, i) => (pulls[i]![k]![which] = v));
      const steps = new Map(moved.map((mood) => [mood, places.map((): V3 => [0, 0, 0])]));
      for (const list of steps.values()) for (const k of [0, 1, 2] as const) file.column(points, (v, i) => (list[i]![k] = v * point));
      const part: Part = { places, uv: onTexture, corners, pulls, moods: steps };
      if (FACE.includes(name)) {
        // Brows lie on the skin. A little further out, they cannot sink into it.
        const grown = name === 'line' || name === 'lash' ? (p: V3) => older(tucked(p)) : name === 'brow' ? (p: V3) => add(older(p), [0, 0, 0.22]) : older;
        for (const list of steps.values()) list.forEach((move, i) => (list[i] = sub(grown(add(places[i]!, move)), grown(places[i]!))));
        part.places = places.map(grown);
      }
      this.parts.set(name, ROUND.has(name) ? rounded(part) : part);
    }
    let at = numbers;
    for (const [name, size] of Object.entries(pictures)) {
      this.pictures.set(name, new Blob([file.rest(at, size)], { type: 'image/webp' }));
      at += size;
    }
  }

  /** The shading of the cloth's folds, or the shapes of the lines around the eyes. */
  picture(name: 'folds' | 'lines') {
    return createImageBitmap(this.pictures.get(name)!, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  }

  /**
   * Adds the face, which has to come first, and returns what each mood moves:
   * three numbers for every point so far.
   */
  addFace(into: Sculpture) {
    // Ink belongs around the head, not around the holes for eyes and mouth.
    const starts = FACE.map((name) => this.add(into, name, { line: ([x, y, z]) => (name === 'skin' ? Math.max(smooth(5.5, 7.5, Math.abs(x)) * smooth(2, 5, z), smooth(152, 150, y), 0.4 * smooth(10.6, 11.4, z)) : 0) }));
    const count = into.points;
    return this.moods.map((_, mood) => {
      const moves = new Float32Array(count * 3);
      FACE.forEach((name, i) => this.parts.get(name)!.moods.get(mood)?.forEach((move, k) => moves.set(move, (starts[i]! + k) * 3)));
      return moves;
    });
  }

  /** Adds one piece. `keep` can leave out triangles, by the places of their corners. */
  add(into: Sculpture, name: string, { keep, line = 1, group = 5, swing = () => 0, as = name }: { keep?: (corners: V3[]) => boolean; line?: number | ((at: V3) => number); group?: number; swing?: (at: V3) => number; as?: string } = {}) {
    const { places, uv, corners, pulls } = this.parts.get(name)!;
    const start = into.points;
    into.piece(as, () => {
      places.forEach((p, i) => {
        into.point([...p], uv[i]![0], uv[i]![1], pulls[i]!, { line: typeof line === 'number' ? line : line(p), swing: swing(p), seed: 0.5, group });
      });
      for (let i = 0; i < corners.length; i += 3) {
        const three = [corners[i]!, corners[i + 1]!, corners[i + 2]!] as const;
        if (!keep || keep(three.map((c) => places[c]!))) into.triangle(start + three[0], start + three[1], start + three[2]);
      }
    });
    return start;
  }
}

/** Splits every triangle into four, and lets the new points follow the curve. */
const rounded = ({ places, uv, corners, pulls, moods }: Part): Part => {
  const directions = directionsOf(places, corners);
  const middles = new Map<string, number>();
  const made: Part = { places: [...places], uv: [...uv], corners: [], pulls: [...pulls], moods: new Map([...moods].map(([mood, list]) => [mood, [...list]])) };
  const middle = (a: number, b: number) => {
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    const found = middles.get(key);
    if (found !== undefined) return found;
    const [p, q, n, m] = [places[a]!, places[b]!, directions[a]!, directions[b]!];
    const flat = mix(p, q, 0.5);
    // Each end pulls the middle towards its own surface (Boubekeur and Alexa, 2008).
    const onP = sub(flat, times(n, dot(sub(flat, p), n)));
    const onQ = sub(flat, times(m, dot(sub(flat, q), m)));
    const at = made.places.push(mix(flat, mix(onP, onQ, 0.5), 0.75)) - 1;
    made.uv.push([(uv[a]![0] + uv[b]![0]) / 2, (uv[a]![1] + uv[b]![1]) / 2]);
    made.pulls.push(halfway(pulls[a]!, pulls[b]!));
    for (const list of made.moods.values()) list.push(mix(list[a]!, list[b]!, 0.5));
    middles.set(key, at);
    return at;
  };
  for (let i = 0; i < corners.length; i += 3) {
    const [a, b, c] = [corners[i]!, corners[i + 1]!, corners[i + 2]!];
    const [ab, bc, ca] = [middle(a, b), middle(b, c), middle(c, a)];
    made.corners.push(a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca);
  }
  return made;
};

/** Shares of the joints for a point between two others. */
const halfway = (a: Pulls, b: Pulls): Pulls => {
  const sum = new Map<number, number>();
  for (const [joint, share] of [...a, ...b]) if (share) sum.set(joint, (sum.get(joint) ?? 0) + share / 2);
  const best = [...sum].toSorted((x, y) => y[1] - x[1]).slice(0, 4);
  const total = best.reduce((t, [, share]) => t + share, 0);
  const shares = best.map(([joint, share]): [number, number] => [joint, Math.round((share / total) * 255)]);
  shares[0]![1] += 255 - shares.reduce((t, [, share]) => t + share, 0);
  return shares;
};
