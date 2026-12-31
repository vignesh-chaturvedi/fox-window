import { add, cross, sub, times, unit, type V3 } from '../vector';

/** Which joints pull on a point, and how much of 255 each of them gets. */
export type Pulls = readonly (readonly [joint: number, share: number])[];

export interface Traits {
  /** Width of the ink line around it, 0 to 1. */
  line: number;
  /** How far it swings when the head moves, 0 to 1. */
  swing: number;
  /** A random number, so that neighbours can differ. */
  seed: number;
  /** What it swings with, see `Swinger` in rig.ts. */
  group: number;
}

export interface Range {
  first: number;
  count: number;
}

/** Floats per point: place, direction, texture, traits. Joints and shares follow in bytes. */
export const FLOATS = 14;

/**
 * Which way the surface looks at every point: the sum of the faces around it,
 * large ones counting more. Points in the same place share it, so that no seam
 * can be seen.
 */
export const directionsOf = (at: readonly V3[], corners: readonly number[]): V3[] => {
  const same = new Map<string, V3>();
  const sums = at.map((p) => {
    const key = p.map((v) => Math.round(v * 150)).join();
    const found = same.get(key) ?? ([0, 0, 0] as V3);
    same.set(key, found);
    return found;
  });
  for (let i = 0; i < corners.length; i += 3) {
    const [a, b, c] = [corners[i]!, corners[i + 1]!, corners[i + 2]!];
    const face = cross(sub(at[b]!, at[a]!), sub(at[c]!, at[a]!));
    for (const sum of new Set([sums[a]!, sums[b]!, sums[c]!])) for (const k of [0, 1, 2] as const) sum[k] += face[k];
  }
  return sums.map(unit);
};

/** Collects points and triangles. All lengths are in centimetres. */
export class Sculpture {
  readonly pieces = new Map<string, Range>();
  private readonly at: V3[] = [];
  private readonly rest: number[] = [];
  private readonly pulls: Pulls[] = [];
  private readonly corners: number[] = [];

  get points() {
    return this.at.length;
  }

  /** Everything made during `make` can be drawn on its own, under this name. */
  piece(name: string, make: () => void) {
    const first = this.corners.length;
    make();
    this.pieces.set(name, { first, count: this.corners.length - first });
  }

  point(at: V3, u: number, v: number, pulls: Pulls, { line, swing, seed, group }: Traits) {
    this.rest.push(u, v, line, swing, seed, group);
    this.pulls.push(pulls);
    return this.at.push(at) - 1;
  }

  triangle(a: number, b: number, c: number) {
    this.corners.push(a, b, c);
  }

  /** Puts everything into lists for the graphics chip. */
  finish() {
    const { at, rest, pulls, corners } = this;
    const directions = directionsOf(at, corners);
    const buffer = new ArrayBuffer(at.length * FLOATS * 4);
    const floats = new Float32Array(buffer);
    const bytes = new Uint8Array(buffer);
    at.forEach((p, i) => {
      floats.set([...p, ...directions[i]!, ...rest.slice(i * 6, i * 6 + 6)], i * FLOATS);
      pulls[i]!.forEach(([joint, share], k) => {
        bytes[(i * FLOATS + 12) * 4 + k] = joint;
        bytes[(i * FLOATS + 13) * 4 + k] = share;
      });
    });
    return { points: floats, corners: Uint32Array.from(corners) };
  }
}

export interface Lock {
  /** Its middle line, from the root to the tip. */
  path: readonly V3[];
  width: number;
  thick: number;
  /** The flat side faces away from here. */
  from: V3;
  pulls: Pulls;
  /** 0 for a lock that hangs still. */
  swing?: number;
  seed: number;
  group: number;
  /** Higher keeps it wide for longer before it runs into a point. */
  blunt?: number;
  /** Turns the flat side around the middle line, in radians. */
  twist?: number;
  /** Corners of its cross-section. */
  sides?: number;
}

const swell = (t: number, blunt: number) => (0.5 + 0.5 * Math.sin((Math.min(1, t / 0.5) * Math.PI) / 2)) * (1 - t ** blunt);

/** A lock of hair: flat, a little domed on the outside, with a sharp tip. */
export const lock = (into: Sculpture, { path, width, thick, from, pulls, swing = 1, seed, group, blunt = 2.6, twist = 0, sides = 8 }: Lock) => {
  const last = path.length - 1;
  let before: number[] = [];
  path.forEach((p, i) => {
    const t = i / last;
    const along = unit(sub(path[Math.min(last, i + 1)]!, path[Math.max(0, i - 1)]!));
    const away = sub(p, from);
    const across = unit(cross(along, away));
    const out = cross(across, along);
    const [c, s] = [Math.cos(twist), Math.sin(twist)];
    const wide = add(times(across, c), times(out, s));
    const high = sub(times(out, c), times(across, s));
    const traits: Traits = { line: 1 - 0.75 * t ** 3, swing: swing * t * t, seed, group };
    if (i === last) {
      const tip = into.point(p, 0, 1, pulls, traits);
      before.forEach((a, k) => into.triangle(before[(k + 1) % sides]!, a, tip));
      return;
    }
    const full = swell(t, blunt);
    const [w, h] = [width * 0.5 * full, thick * 0.5 * (0.3 + 0.7 * full)];
    const ring = Array.from({ length: sides }, (_, k) => {
      const a = (k / sides) * 2 * Math.PI;
      const x = Math.cos(a);
      // The edges bend towards the head, as hair does.
      const y = Math.sin(a) * (Math.sin(a) > 0 ? 1 : 0.5) - 0.45 * x * x;
      return into.point(add(p, add(times(wide, x * w), times(high, y * h))), x, t, pulls, traits);
    });
    ring.forEach((a, k) => {
      if (!before.length) return;
      const next = (k + 1) % sides;
      into.triangle(before[next]!, before[k]!, a);
      into.triangle(before[next]!, a, ring[next]!);
    });
    before = ring;
  });
};

/** Points along a smooth curve through `through`, evenly many between each two. */
export const curve = (through: readonly V3[], steps: number): V3[] => {
  const n = through.length - 1;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const s = (i / steps) * n;
    const k = Math.min(n - 1, Math.floor(s));
    const t = s - k;
    const [b, c] = [through[k]!, through[k + 1]!];
    const a = through[k - 1] ?? add(b, sub(b, c));
    const d = through[k + 2] ?? add(c, sub(c, b));
    return [0, 1, 2].map((j) => 0.5 * (2 * b[j]! + (c[j]! - a[j]!) * t + (2 * a[j]! - 5 * b[j]! + 4 * c[j]! - d[j]!) * t * t + (3 * b[j]! - a[j]! - 3 * c[j]! + d[j]!) * t ** 3)) as V3;
  });
};

/** The same random numbers every time, so a character never changes. */
export const dice = (seed: number) => {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
