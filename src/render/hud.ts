import { contains, mix, type Point } from '../gesture/geometry';
import type { FrameView } from '../gesture/frame-tracker';
import { HAND } from '../gesture/hand';
import type { Colour, Ink } from './ink';

/** What to draw on top: every joint, only the four fingertips, or nothing. */
export type Marks = 'all' | 'tips' | 'none';

const WHITE: Colour = [1, 1, 1, 1];
const SOFT: Colour = [1, 1, 1, 0.82];
const ACCENT: Colour = [0.42, 0.5, 1, 1];

/** Pairs of joints with a bone between them. */
const BONES: readonly (readonly [number, number])[] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [9, 10], [10, 11], [11, 12],
  [13, 14], [14, 15], [15, 16],
  [0, 17], [17, 18], [18, 19], [19, 20],
  [5, 9], [9, 13], [13, 17],
];
const TIPS = new Set<number>([HAND.thumbTip, HAND.indexTip, HAND.middleTip, HAND.ringTip, HAND.littleTip]);
/** The two fingers that hold the window. */
const HOLDS = new Set<number>([HAND.thumbTip, HAND.indexTip]);

/** Every joint of the hand as a precise point, joined by thin lines. */
const drawHand = (ink: Ink, at: readonly Point[], marks: Marks, open: boolean) => {
  const side = open ? 'outside' : 'anywhere';
  if (marks === 'all') {
    for (const [a, b] of BONES) ink.line(at[a]!, at[b]!, 2, SOFT, { rim: 1.2, side });
    at.forEach((p, i) => {
      if (!TIPS.has(i)) ink.dot(p, 4.2, WHITE, 0, { rim: 1.6, side });
    });
  }
  for (const tip of TIPS) {
    const p = at[tip]!;
    const holds = HOLDS.has(tip);
    if (marks !== 'all' && !holds) continue;
    // A ring with a dot in the middle says exactly where the point is.
    ink.dot(p, holds ? 13 : 9.5, holds ? ACCENT : WHITE, holds ? 2.6 : 2, { rim: 1.4 });
    ink.dot(p, holds ? 4.2 : 3.4, WHITE, 0, { rim: 1.4 });
    // On an open window, numbers would run into its edge, and on fingertips that touch, into each other.
    const touches = [...TIPS].some((other) => other !== tip && Math.hypot(at[other]!.x - p.x, at[other]!.y - p.y) < 30 * ink.unit);
    if (marks === 'all' && ink.isRoomy && !touches && !(holds && open)) ink.text({ x: p.x + 19 * ink.unit, y: p.y - ink.lineHeight / 2 }, String(tip).padStart(2, '0'), SOFT);
  }
};

/** The window's edge: a clean line with a square handle on each corner. */
const drawEdge = (ink: Ink, corners: readonly Point[]) => {
  corners.forEach((a, i) => ink.line(a, corners[(i + 1) % 4]!, 3, WHITE, { rim: 1 }));
  corners.forEach((p, i) => {
    // Thicker for a short way along both sides, like the marks in a viewfinder.
    for (const next of [corners[(i + 1) % 4]!, corners[(i + 3) % 4]!]) {
      const length = Math.hypot(next.x - p.x, next.y - p.y);
      if (length > 4) ink.line(p, mix(p, next, Math.min(0.5, (34 * ink.unit) / length)), 6, WHITE);
    }
  });
};

export interface HudFrame {
  view: FrameView;
  marks: Marks;
  /** The name to write on the window, if any. */
  label: string;
}

/** Everything that is drawn over the picture: points, lines and the frame. */
export class Hud {
  /** Which corner the name sits on. It stays there for as long as it can. */
  private corner = 0;

  draw(ink: Ink, { view, marks, label }: HudFrame) {
    const corners = view.corners.map((p) => ink.toPixels(p));
    const hands = marks === 'none' ? [] : view.hands.map(({ points }) => points.map((p) => ink.toPixels(p)));
    const open = view.openness > 0;
    for (const hand of hands) drawHand(ink, hand, marks, open && view.fullness < 1);
    const { from, to, strength } = view.thread;
    if (strength > 0 && !open) ink.line(ink.toPixels(from), ink.toPixels(to), 2.4, [1, 1, 1, strength], { rim: 1 });
    if (open && view.fullness < 1) {
      drawEdge(ink, corners);
      if (label && view.openness > 0.9) this.write(ink, corners, label, marks === 'all' ? hands.flat() : []);
    }
    ink.flush(corners, open);
  }

  /** The name goes just outside a corner, wherever no finger is in the way. */
  private write(ink: Ink, corners: readonly Point[], label: string, busy: readonly Point[]) {
    const { unit } = ink;
    const { width, height } = ink.tagSize(label);
    const gap = 12 * unit;
    const places = ([[-1, -1], [1, -1], [-1, 1], [1, 1]] as const).map(([side, end]) => {
      const lean = ({ x, y }: Point) => x * side + y * end * 1.4;
      const { x, y } = corners.toSorted((a, b) => lean(b) - lean(a))[0]!;
      return { x: side < 0 ? x : x - width, y: end < 0 ? y - height - gap : y + gap };
    });
    const room = 14 * unit;
    const isFree = ({ x, y }: Point) =>
      x > 0 && y > 0 && x + width < ink.width && y + height < ink.height &&
      !busy.some((p) => p.x > x - room && p.x < x + width + room && p.y > y - room && p.y < y + height + room) &&
      ![[x, y], [x + width, y], [x, y + height], [x + width, y + height]].some(([px, py]) => contains(corners, { x: px!, y: py! }));
    if (!isFree(places[this.corner]!)) this.corner = Math.max(0, places.findIndex(isFree));
    ink.tag(places[this.corner]!, label, WHITE);
  }
}
