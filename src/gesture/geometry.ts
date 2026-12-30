/**
 * Everything here works in "picture space": x to the right and y down, both
 * measured in picture heights. Distances are therefore not distorted by the
 * aspect ratio, and a number means the same thing at any resolution.
 */
export interface Point {
  x: number;
  y: number;
}

export type Quad = [Point, Point, Point, Point];

export const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
export const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
export const scale = (a: Point, k: number): Point => ({ x: a.x * k, y: a.y * k });
export const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
export const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export const mix = (a: Point, b: Point, t: number): Point => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});
export const unit = (a: Point): Point => {
  const length = Math.hypot(a.x, a.y);
  return length > 1e-9 ? { x: a.x / length, y: a.y / length } : { x: 0, y: 0 };
};

export const centre = (points: readonly Point[]): Point => {
  let x = 0;
  let y = 0;
  for (const p of points) {
    x += p.x;
    y += p.y;
  }
  return { x: x / points.length, y: y / points.length };
};

/** Shoelace area. Always positive, whichever way round the corners go. */
export const area = (points: readonly Point[]): number => {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    sum += cross(points[i]!, points[(i + 1) % points.length]!);
  }
  return Math.abs(sum) / 2;
};

/** Do the segments a-b and c-d cross each other? */
export const segmentsCross = (a: Point, b: Point, c: Point, d: Point): boolean => {
  const side = (p: Point, q: Point, r: Point) => cross(sub(q, p), sub(r, p));
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
};

/** True when no two edges of the polygon cross, so it is not a bow-tie. */
export const isSimple = ([a, b, c, d]: Quad): boolean =>
  !segmentsCross(a, b, c, d) && !segmentsCross(b, c, d, a);

/** The same corners in order around their middle, which can never cross. */
export const byAngle = (corners: Quad): Quad => {
  const middle = centre(corners);
  const angle = (p: Point) => Math.atan2(p.y - middle.y, p.x - middle.x);
  return corners.toSorted((p, q) => angle(p) - angle(q)) as Quad;
};

/** Where the line through p along u meets the line through q along v. */
export const lineMeet = (p: Point, u: Point, q: Point, v: Point): Point | null => {
  const denominator = cross(u, v);
  if (Math.abs(denominator) < 1e-6) return null;
  const t = cross(sub(q, p), v) / denominator;
  return { x: p.x + u.x * t, y: p.y + u.y * t };
};

/** Is p inside the polygon? Works for any simple polygon. */
export const contains = (polygon: readonly Point[], p: Point): boolean => {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
};
