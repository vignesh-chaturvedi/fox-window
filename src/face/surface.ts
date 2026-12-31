import { FACE_TRIANGLES, FACE_UV } from './reference-face';

/** Numbers per corner: place (3), the way it faces (3), and its spot on the flat face (2). */
export const STRIDE = 8;
/** Every triangle has corners of its own. */
export const CORNERS = FACE_TRIANGLES.length;

const COUNT = FACE_UV.length / 2;
const facing = new Float32Array(COUNT * 3);

/**
 * Spreads a tracked face out into loose triangles. Directions are x to the right,
 * y down and z towards the viewer, smoothed over neighbouring triangles.
 */
export const spreadFace = (points: Float32Array, out: Float32Array) => {
  facing.fill(0);
  for (let i = 0; i < CORNERS; i += 3) {
    const [a, b, c] = [FACE_TRIANGLES[i]! * 3, FACE_TRIANGLES[i + 1]! * 3, FACE_TRIANGLES[i + 2]! * 3];
    const [ux, uy, uz] = [points[b]! - points[a]!, points[b + 1]! - points[a + 1]!, points[b + 2]! - points[a + 2]!];
    const [vx, vy, vz] = [points[c]! - points[a]!, points[c + 1]! - points[a + 1]!, points[c + 2]! - points[a + 2]!];
    const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (const at of [a, b, c]) {
      facing[at]! += nx;
      facing[at + 1]! += ny;
      facing[at + 2]! += nz;
    }
  }
  for (let i = 0; i < COUNT * 3; i += 3) {
    const size = Math.hypot(facing[i]!, facing[i + 1]!, facing[i + 2]!) || 1;
    facing[i]! /= size;
    facing[i + 1]! /= size;
    facing[i + 2]! /= size;
  }
  for (let i = 0, at = 0; i < CORNERS; i++, at += STRIDE) {
    const point = FACE_TRIANGLES[i]!;
    for (let k = 0; k < 3; k++) out[at + k] = points[point * 3 + k]!;
    out[at + 3] = facing[point * 3]!;
    out[at + 4] = facing[point * 3 + 1]!;
    out[at + 5] = -facing[point * 3 + 2]!;
    out[at + 6] = FACE_UV[point * 2]!;
    out[at + 7] = FACE_UV[point * 2 + 1]!;
  }
};
