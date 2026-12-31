import type { Point } from '../gesture/geometry';
import type { Ruler } from './notes';
import type { Tuning } from './songs';

export interface Place {
  a: Point;
  b: Point;
  note: number;
}

/** Distances are in picture heights. */
const ROWS = { most: 0.135, top: 0.17, bottom: 0.76 };
/** Half the width of a face, and some air. */
const FACE = 0.23;
const RIM = 0.05;

/**
 * Finds a place for every string: in two columns next to the face, where both
 * hands reach them, or below it when the picture is too narrow for that. `view`
 * is the part of the picture on show.
 */
export const arrange = ({ left, right }: Pick<Tuning, 'left' | 'right'>, ruler: Ruler, [x, y, width, height]: readonly [number, number, number, number], face?: Point | null): Place[] => {
  const middle = face && face.x > x + width * 0.3 && face.x < x + width * 0.7 ? face.x : x + width / 2;
  if (width < height * 1.2) {
    const all = [...right, ...left];
    const from = y + height * Math.max(0.52, Math.min(0.62, (face ? face.y - y : 0.35) + 0.24));
    const gap = Math.min(0.085, (y + height * 0.95 - from) / Math.max(1, all.length - 1));
    return all.map((note, i) => {
      const half = Math.min(ruler.lengthOf(note), width - 2 * RIM) / 2;
      const at = from + i * gap;
      return { a: { x: x + width / 2 - half, y: at }, b: { x: x + width / 2 + half, y: at }, note };
    });
  }
  const column = (notes: readonly number[], side: -1 | 1) => {
    const gap = Math.min(ROWS.most, (ROWS.bottom - ROWS.top) / Math.max(1, notes.length - 1));
    const start = (ROWS.top + ROWS.bottom) / 2 - (gap * (notes.length - 1)) / 2 - 0.03;
    const inner = middle + side * FACE;
    const room = side < 0 ? inner - x - RIM : x + width - RIM - inner;
    return notes.map((note, i) => {
      const outer = inner + side * Math.min(ruler.lengthOf(note), room);
      const at = y + height * (start + i * gap);
      return { a: { x: Math.min(inner, outer), y: at }, b: { x: Math.max(inner, outer), y: at }, note };
    });
  };
  return [...column(left, -1), ...column(right, 1)];
};
