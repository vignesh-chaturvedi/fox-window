import { FACE_UV } from '../../face/reference-face';

const SIZE = 1024;
type Spot = [x: number, y: number];

const RED = '#c4182c';
const GOLD = '#c99a3f';
const INK = '#1d1420';

const EYE_RINGS = [
  [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7],
  [263, 466, 388, 387, 386, 385, 384, 398, 362, 382, 381, 380, 374, 373, 390, 249],
];

/**
 * Paints the mask flat, in the texture space of the reference face. Every
 * stroke is placed by face points, so it lands on the same part of any face.
 */
export const paintMask = (): OffscreenCanvas => {
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const ctx = canvas.getContext('2d')!;
  const at = (i: number): Spot => [FACE_UV[i * 2]! * SIZE, (1 - FACE_UV[i * 2 + 1]!) * SIZE];
  const unit = Math.hypot(at(33)[0] - at(263)[0], at(33)[1] - at(263)[1]) / 10;
  const from = (i: number, dx = 0, dy = 0): Spot => [at(i)[0] + dx * unit, at(i)[1] + dy * unit];
  /** The same point on the other half of the face. */
  const flip = ([x, y]: Spot, side: number): Spot => (side < 0 ? [x, y] : [SIZE - x, y]);

  const blob = (points: Spot[], tension = 0.5) => {
    ctx.beginPath();
    const n = points.length;
    points.forEach((p, i) => {
      const [before, next, after] = [points[(i + n - 1) % n]!, points[(i + 1) % n]!, points[(i + 2) % n]!];
      if (i === 0) ctx.moveTo(...p);
      ctx.bezierCurveTo(
        p[0] + ((next[0] - before[0]) * tension) / 3, p[1] + ((next[1] - before[1]) * tension) / 3,
        next[0] - ((after[0] - p[0]) * tension) / 3, next[1] - ((after[1] - p[1]) * tension) / 3,
        next[0], next[1],
      );
    });
  };
  /** A brush stroke: thin where it starts, full in the middle, gone at the end. */
  const brush = (a: Spot, b: Spot, c: Spot, width: number, colour: string) => {
    ctx.fillStyle = colour;
    const side = (s: number) =>
      Array.from({ length: 17 }, (_, i): Spot => {
        const t = i / 16;
        const k = 1 - t;
        const x = k * k * a[0] + 2 * k * t * b[0] + t * t * c[0];
        const y = k * k * a[1] + 2 * k * t * b[1] + t * t * c[1];
        const dx = 2 * k * (b[0] - a[0]) + 2 * t * (c[0] - b[0]);
        const dy = 2 * k * (b[1] - a[1]) + 2 * t * (c[1] - b[1]);
        const w = (width * unit * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.72)), 0.9)) / 2 / Math.hypot(dx, dy);
        return [x - dy * w * s, y + dx * w * s];
      });
    ctx.beginPath();
    [...side(1), ...side(-1).toReversed()].forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)));
    ctx.fill();
  };

  // Outline of the half mask: forehead, temples, cheeks, and under the muzzle.
  const edge: Spot[] = [from(10, 0, 0.35), from(109, 0, 0.3), from(67, 0.1, 0.2), from(103, 0.15, 0.1), from(54, 0.2, 0), from(21, 0.25, 0), from(162, 0.25, 0), from(127, 0.25, 0), from(234, 0.35, 0.1), from(93, 0.7, -0.35), from(147, -0.2, -0.75), from(207, -0.3, -0.7), from(206, 0.1, -0.05), from(92, 0.35, -0.45), from(37, -0.1, -0.35)];
  const outline = [...edge, from(0, 0, -0.42), ...edge.slice(1).toReversed().map((p) => flip(p, 1))];
  ctx.fillStyle = '#f8f4ec';
  blob(outline, 0.9);
  ctx.fill();
  ctx.save();
  blob(outline, 0.9);
  ctx.clip();

  // A breath of warmth, so the white is porcelain and not paper.
  for (const s of [-1, 1]) {
    const [x, y] = flip(from(205, 0, 0), s);
    const warm = ctx.createRadialGradient(x, y, 0, x, y, 2.1 * unit);
    warm.addColorStop(0, 'rgba(214, 92, 92, 0.26)');
    warm.addColorStop(1, 'rgba(214, 92, 92, 0)');
    ctx.fillStyle = warm;
    ctx.fillRect(0, 0, SIZE, SIZE);
  }

  for (const s of [-1, 1]) {
    const p = (i: number, dx = 0, dy = 0) => flip(from(i, dx, dy), s);
    // Eyes: a red flick that climbs towards the temple, lined in gold.
    brush(p(133, 0.75, 0.55), p(159, 0.2, -1.05), p(127, 0.35, -1.75), 1.35, RED);
    brush(p(133, 0.55, 0.5), p(145, 0.1, 1.15), p(127, 0.55, -1.35), 0.95, RED);
    brush(p(133, 0.4, -0.55), p(159, 0.1, -1.95), p(162, 0.35, -0.2), 0.2, GOLD);
    // Brow spots, painted high as at the old court.
    ctx.fillStyle = RED;
    const [bx, by] = p(105, 0.55, -1.15);
    ctx.beginPath();
    ctx.ellipse(bx, by, 0.62 * unit, 0.34 * unit, s * 0.32, 0, Math.PI * 2);
    ctx.fill();
    // Whisker marks.
    brush(p(203, -0.2, -0.05), p(50, 0.2, 0.75), p(234, 0.55, 0.05), 0.36, RED);
    brush(p(203, -0.05, 0.42), p(205, -0.1, 0.55), p(132, 0.95, -1.05), 0.32, RED);
    brush(p(206, 0.05, -0.1), p(207, 0.3, -0.35), p(147, -0.3, -0.95), 0.24, RED);
    // Forehead flames on both sides of the centre.
    brush(p(9, -0.5, -0.45), p(108, -0.45, 0.1), p(109, -0.35, 0.65), 0.42, RED);
  }
  // Centre flame, nose and the line under it.
  brush(from(9, 0, -0.05), from(151, 0.62, 0.25), from(10, 0, 0.95), 0.78, RED);
  brush(from(9, 0, -0.05), from(151, -0.62, 0.25), from(10, 0, 0.95), 0.78, RED);
  ctx.fillStyle = GOLD;
  ctx.beginPath();
  ctx.ellipse(...from(9, 0, 0.45), 0.13 * unit, 0.13 * unit, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = INK;
  blob([from(4, -0.68, -0.32), from(4, 0, -0.5), from(4, 0.68, -0.32), from(4, 0.42, 0.28), from(4, 0, 0.52), from(4, -0.42, 0.28)], 0.95);
  ctx.fill();
  brush(from(2, 0, -0.3), from(164, 0.02, 0), from(0, 0, -0.35), 0.16, INK);

  // One crack, mended with gold.
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 0.07 * unit;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  [from(284, 0.2, -0.3), from(333, 0.5, -0.1), from(299, -0.35, 0.4), from(334, 0.55, -0.75), from(296, 0.35, -0.55)].forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)));
  ctx.moveTo(...from(299, -0.35, 0.4));
  ctx.lineTo(...from(297, 0.35, 0.75));
  ctx.stroke();
  ctx.restore();

  // Eye holes, with a dark rim that gives the mask some thickness.
  for (const ring of EYE_RINGS) {
    const points = ring.map((i) => at(i));
    const middle = points.reduce(([x, y], p) => [x + p[0] / points.length, y + p[1] / points.length] as Spot, [0, 0] as Spot);
    const grown = (k: number) => points.map(([x, y]): Spot => [middle[0] + (x - middle[0]) * k, middle[1] + (y - middle[1]) * (k + (k - 1) * 1.1)]);
    ctx.fillStyle = INK;
    blob(grown(1.3), 0.95);
    ctx.fill();
    ctx.globalCompositeOperation = 'destination-out';
    blob(grown(1.14), 0.95);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  }
  return canvas;
};
