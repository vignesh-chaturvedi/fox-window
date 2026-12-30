import { centre, mix, type Point } from '../../gesture/geometry';
import { OneEuro } from '../../gesture/one-euro';
import type { Face } from '../../tracking/types';

/** A turn, one scale and a move: x' = a·x − b·y + x0 and y' = b·x + a·y + y0. */
export interface Similarity {
  a: number;
  b: number;
  x: number;
  y: number;
}

export const apply = ({ a, b, x, y }: Similarity, p: Point): Point => ({ x: a * p.x - b * p.y + x, y: b * p.x + a * p.y + y });

/** The similarity that brings the first points closest to the second ones. */
export const fitPoints = (from: readonly Point[], to: readonly Point[]): Similarity => {
  const [m, n] = [centre(from), centre(to)];
  let [along, across, size] = [0, 0, 0];
  from.forEach((p, i) => {
    const [x, y, u, v] = [p.x - m.x, p.y - m.y, to[i]!.x - n.x, to[i]!.y - n.y];
    along += x * u + y * v;
    across += x * v - y * u;
    size += x * x + y * y;
  });
  const [a, b] = [along / size, across / size];
  return { a, b, x: n.x - (a * m.x - b * m.y), y: n.y - (b * m.x + a * m.y) };
};

/**
 * Where the network expects a face, from 0 to 1 across its square picture: the
 * middle of both eyes, the tip of the nose and the corners of the mouth.
 */
const EXPECTED: readonly Point[] = [
  { x: 0.3881, y: 0.4779 },
  { x: 0.6241, y: 0.4766 },
  { x: 0.5069, y: 0.6121 },
  { x: 0.4099, y: 0.7502 },
  { x: 0.6054, y: 0.7491 },
];

/** Follows the head with a square that hardly trembles. */
export class HeadCrop {
  private readonly place = new OneEuro(2, { minCutoff: 1, beta: 15, speedCutoff: 1.5 });
  private readonly shape = new OneEuro(2, { minCutoff: 0.8, beta: 8, speedCutoff: 1.5 });

  /** From picture space to the network's picture, where 0 to 1 is inside. */
  follow({ points }: Face, time: number): Similarity {
    const at = (i: number): Point => ({ x: points[i * 3]!, y: points[i * 3 + 1]! });
    const { a, b, x, y } = fitPoints([mix(at(33), at(133), 0.5), mix(at(362), at(263), 0.5), at(1), at(61), at(291)], EXPECTED);
    const scale = Math.hypot(a, b);
    // Steady the middle of the square, its size and its turn, each at its own pace.
    const [dx, dy] = [0.5 - x, 0.5 - y];
    const middle = this.place.filter([(a * dx + b * dy) / scale ** 2, (a * dy - b * dx) / scale ** 2], time, 1 / scale);
    const [size, turn] = this.shape.filter([Math.log(scale), Math.atan2(b, a)], time) as unknown as [number, number];
    const [c, s] = [Math.exp(size) * Math.cos(turn), Math.exp(size) * Math.sin(turn)];
    return { a: c, b: s, x: 0.5 - (c * middle[0]! - s * middle[1]!), y: 0.5 - (s * middle[0]! + c * middle[1]!) };
  }

  /** Call when the face is gone, so the next one is not pulled towards it. */
  forget() {
    this.place.reset();
    this.shape.reset();
  }
}
