import { FACE_POINTS } from '../../face/reference-face';
import { HALF_VIEW, type Face } from '../../tracking/types';

/** The inverse of a matrix made of a rotation, one scale and a move. */
export const invert = (m: Float32Array): Float32Array => {
  const s = 1 / (m[0]! ** 2 + m[1]! ** 2 + m[2]! ** 2);
  const out = new Float32Array(16);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) out[c * 4 + r] = m[r * 4 + c]! * s;
  for (let r = 0; r < 3; r++) out[12 + r] = -(out[r]! * m[12]! + out[4 + r]! * m[13]! + out[8 + r]! * m[14]!);
  out[15] = 1;
  return out;
};

const clamp = (x: number, low: number, high: number) => Math.min(high, Math.max(low, x));

/**
 * Compares this person's face with the reference face: width at the temples and
 * at the jaw, height of the brow and of the chin, and the jaw's angle in radians.
 */
export const measureFace = ({ points, matrix }: Face, inverse: Float32Array, aspect: number) => {
  const real = (i: number) => {
    const [x, y, z] = [FACE_POINTS[i * 3]!, FACE_POINTS[i * 3 + 1]!, FACE_POINTS[i * 3 + 2]!];
    const depth = matrix[2]! * x + matrix[6]! * y + matrix[10]! * z + matrix[14]!;
    const cx = (points[i * 3]! - aspect / 2) * 2 * HALF_VIEW * -depth;
    const cy = (0.5 - points[i * 3 + 1]!) * 2 * HALF_VIEW * -depth;
    return [0, 1].map((r) => inverse[r]! * cx + inverse[4 + r]! * cy + inverse[8 + r]! * depth + inverse[12 + r]!) as [number, number];
  };
  const gap = Math.max(0, real(13)[1] - real(14)[1] - 0.5);
  const width = (a: number, b: number) => Math.abs(real(a)[0] - real(b)[0]) / Math.abs(FACE_POINTS[a * 3]! - FACE_POINTS[b * 3]!);
  return [
    clamp(width(127, 356), 0.85, 1.2),
    clamp(width(172, 397), 0.8, 1.2),
    clamp(real(10)[1] / FACE_POINTS[31]!, 0.85, 1.2),
    // The chin drops with the jaw, so take that away before comparing.
    clamp((real(152)[1] + gap * 0.9) / FACE_POINTS[457]!, 0.85, 1.2),
    clamp(Math.asin(clamp(gap / 7.6, 0, 0.6)), 0, 0.6),
  ];
};
