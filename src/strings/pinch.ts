import { distance, mix, type Point } from '../gesture/geometry';
import { HAND, straightness, type Hand } from '../gesture/hand';

/** Distances are in palms and times in seconds. */
export const PINCH = {
  /** Fingertips this close are touching. The tracker often cannot see where exactly the hidden one is. */
  close: 0.38,
  /** They let go once they are this much further apart than they were, within limits. */
  open: 0.3,
  openLeast: 0.36,
  openMost: 0.6,
  /** Before they can touch again, they must have been this far apart. */
  apart: 0.46,
  /** A pinching finger bends a little. One that is more curled than this only has the thumb resting on it. */
  straight: 0.56,
  /** From here on they are about to. */
  opening: 0.12,
  /** Fingers this close will touch in a moment, if the index finger stays out of it. */
  soon: 0.6,
  /** The window's pinch uses the index finger, so here it must be out of the way. Below 0.3, one gets mistaken for the other. */
  away: 0.33,
  clear: 0.08,
  /** How long a touch must last, and how long letting go. */
  after: 0.07,
  letGo: 0.035,
  /** When the index finger lets go, the others are often still close for a moment. */
  indexTouch: 0.22,
  indexRest: 0.2,
} as const;

interface Step {
  time: number;
  at: Point;
  firm: boolean;
}

/** Watches one hand for a thumb that touches the middle or ring finger. */
export class Pinch {
  /** Which fingertips count. */
  fingers: readonly number[] = [HAND.middleTip, HAND.ringTip];
  private held = false;
  /** How close they have been, and are now. */
  private low = 1;
  private gap = 1;
  private index = 1;
  private sure = false;
  private since = Number.NaN;
  private dropped = false;
  private indexAt = Number.NEGATIVE_INFINITY;
  private steps: Step[] = [];

  /** Where the two fingers meet, or nothing if they do not. */
  update(hand: Hand | null, palm: number, time: number): Point | null {
    if (!hand) {
      this.reset();
      return null;
    }
    const thumb = hand.points[HAND.thumbTip]!;
    const finger = this.fingers.reduce((best, i) => (distance(hand.points[i]!, thumb) < distance(hand.points[best]!, thumb) ? i : best));
    const tip = hand.points[finger]!;
    const gap = distance(tip, thumb) / palm;
    const index = this.fingers.includes(HAND.indexTip) ? Infinity : distance(hand.points[HAND.indexTip]!, thumb) / palm;
    if (index < PINCH.indexTouch) this.indexAt = time;

    if (gap > PINCH.apart) this.dropped = false;
    const isNew = !this.dropped && gap < PINCH.close && index > PINCH.away && index > gap + PINCH.clear && time - this.indexAt > PINCH.indexRest;
    this.gap = gap;
    this.index = index;
    if (this.held) this.low = Math.min(this.low, gap);
    const limit = Math.max(PINCH.openLeast, Math.min(PINCH.openMost, this.low + PINCH.open));
    const touches = this.held ? gap < limit : isNew;
    if (touches === this.held) this.since = Number.NaN;
    else {
      if (Number.isNaN(this.since)) this.since = time;
      if (time - this.since >= (touches ? PINCH.after : PINCH.letGo)) {
        this.held = touches;
        this.since = Number.NaN;
        this.dropped = !touches && gap <= PINCH.apart;
        if (touches) {
          this.steps = [];
          this.low = gap;
          this.sure = false;
        }
      }
    }
    if (!this.held) return null;
    this.sure ||= straightness([3, 2, 1, 0].map((k) => hand.world[finger - k]!)) > PINCH.straight;
    // Fingers that are already apart no longer say where the string ends.
    if (gap >= limit && this.steps.length) return this.steps.at(-1)!.at;
    // The thumb is in plain view. The finger behind it is often a guess.
    const at = mix(thumb, tip, 0.3);
    this.steps.push({ time, at, firm: gap < PINCH.close });
    if (this.steps.length > 12) this.steps.shift();
    return at;
  }

  /** Is it more than a thumb that rests on a curled finger, as when a hand points at something? */
  get isSure() {
    return this.held && this.sure;
  }

  /** Where they touch now, sure or not. */
  get at(): Point | null {
    return this.held ? (this.steps.at(-1)?.at ?? null) : null;
  }

  /** Are the fingers about to touch, or touching already? */
  get isNear() {
    return this.held || (this.gap < PINCH.soon && this.index > PINCH.away && this.index > this.gap + PINCH.clear);
  }

  /** Have the fingers started to open? One hand is often a little later than the other. */
  get isOpening() {
    return this.held && this.gap > Math.max(0.2, this.low + PINCH.opening);
  }

  /** Forgets what it saw, for a hand that is not the same one any more. */
  reset() {
    this.held = this.dropped = false;
    this.since = Number.NaN;
    this.gap = 1;
  }

  /** Lets go at once. The fingers have to part before they can pinch again. */
  drop() {
    this.held = false;
    this.since = Number.NaN;
    this.dropped = true;
  }

  /**
   * Where the fingers were just before they let go. Opening them moves both, so
   * the very last spots are not where the person wanted the string to end.
   */
  get last(): Point | null {
    const firm = this.steps.findLast((step) => step.firm);
    if (!firm) return this.steps.at(-1)?.at ?? null;
    return (this.steps.findLast((step) => step.firm && step.time < firm.time - 0.03) ?? firm).at;
  }
}
