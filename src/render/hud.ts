import { mix, type Point } from '../gesture/geometry';
import type { FrameView } from '../gesture/frame-tracker';
import { HAND } from '../gesture/hand';
import type { Colour, Ink } from './ink';

/** What to draw on top: every joint, only the four fingertips, or nothing. */
export type Marks = 'all' | 'tips' | 'none';

const WHITE: Colour = [1, 1, 1, 1];
const SOFT: Colour = [1, 1, 1, 0.82];
const ACCENT: Colour = [0.42, 0.5, 1, 1];
const NIGHT: Colour = [0.043, 0.051, 0.102, 0.9];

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
const drawHand = (ink: Ink, hand: readonly Point[], marks: Marks, outside: boolean) => {
  const at = hand.map((p) => ink.toPixels(p));
  if (marks === 'all') {
    for (const [a, b] of BONES) ink.line(at[a]!, at[b]!, 2, SOFT, { rim: 1.2, outside });
    at.forEach((p, i) => {
      if (!TIPS.has(i)) ink.dot(p, 4.2, WHITE, 0, { rim: 1.6, outside });
    });
  }
  for (const tip of TIPS) {
    const p = at[tip]!;
    const holds = HOLDS.has(tip);
    if (marks !== 'all' && !holds) continue;
    // A ring with a dot in the middle says exactly where the point is.
    ink.dot(p, holds ? 13 : 9.5, holds ? ACCENT : WHITE, holds ? 2.6 : 2, { rim: 1.4 });
    ink.dot(p, holds ? 4.2 : 3.4, WHITE, 0, { rim: 1.4 });
    if (marks === 'all') ink.text({ x: p.x + 19 * ink.unit, y: p.y - ink.lineHeight / 2 }, String(tip).padStart(2, '0'), SOFT);
  }
};

/** The window's edge: a clean line with a square handle on each corner. */
const drawWindow = (ink: Ink, corners: readonly Point[], label: string) => {
  corners.forEach((a, i) => ink.line(a, corners[(i + 1) % 4]!, 3, WHITE, { rim: 1 }));
  corners.forEach((p, i) => {
    // Thicker for a short way along both sides, like the marks in a viewfinder.
    for (const next of [corners[(i + 1) % 4]!, corners[(i + 3) % 4]!]) {
      const length = Math.hypot(next.x - p.x, next.y - p.y);
      if (length > 4) ink.line(p, mix(p, next, Math.min(0.5, (34 * ink.unit) / length)), 6, WHITE);
    }
  });
  if (!label) return;
  // The name sits on the upper left corner, just outside.
  const corner = corners.toSorted((a, b) => a.x + a.y * 1.4 - (b.x + b.y * 1.4))[0]!;
  const width = ink.measure(label) + 14 * ink.unit;
  const height = ink.lineHeight + 6 * ink.unit;
  const at = { x: corner.x, y: corner.y - height - 12 * ink.unit };
  ink.line({ x: at.x + height / 2, y: at.y + height / 2 }, { x: at.x + width - height / 2 + 2, y: at.y + height / 2 }, height / ink.unit, NIGHT);
  ink.text({ x: at.x + 8 * ink.unit, y: at.y + 3 * ink.unit }, label, WHITE);
};

export interface HudFrame {
  view: FrameView;
  marks: Marks;
  /** The name to write on the window, if any. */
  label: string;
}

/** Everything that is drawn over the picture: points, lines and the frame. */
export const drawHud = (ink: Ink, { view, marks, label }: HudFrame) => {
  const corners = view.corners.map((p) => ink.toPixels(p));
  const open = view.openness > 0;
  if (marks !== 'none') {
    for (const { points } of view.hands) drawHand(ink, points, marks, open && view.fullness < 1);
  }
  const { from, to, strength } = view.thread;
  if (strength > 0 && !open) ink.line(ink.toPixels(from), ink.toPixels(to), 2.4, [1, 1, 1, strength], { rim: 1 });
  if (open && view.fullness < 1) drawWindow(ink, corners, view.openness > 0.9 ? label : '');
  ink.flush(corners, open);
};
