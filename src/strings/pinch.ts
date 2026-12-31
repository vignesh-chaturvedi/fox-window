import { distance, mix, type Point } from '../gesture/geometry';
import { HAND, straightness, type Hand } from '../gesture/hand';

/** Distances are in palms and times in seconds. */
export const PINCH = {
  /** Fingertips this close are touching. The tracker often cannot see where exactly the middle one is. */
  close: 0.38,
  /** The index finger is in plain view, and is often close to the thumb while a hand plays. */
  closeIndex: 0.27,
  /** While one hand pinches firmly, the other one often only half does. */
  closeSecond: 0.43,
  /** Next to the end of a string it is clear what a hand wants. */
  closeAtEnd: 0.36,
  /** Fingers that mean it are at 0.12 to 0.14 on average. Lazy ones, on their way to somewhere else, at 0.21 or more. */
  firm: 0.18,
  /** They let go once they are this much further apart than they were, within limits. */
  open: 0.3,
  openLeast: 0.36,
  openMost: 0.6,
  /** People stop before they let go. While a hand is this fast, in palms a second, its fingers only look open. */
  fast: 1.5,
  openFast: 0.16,
  /** A slower hand keeps still. */
  still: 1.5,
  /** To touch again they must come this much closer than they were in between. Few people open their fingers wide. */
  again: 0.1,
  /** A pinching finger bends a little. One that is more curled than this only has the thumb resting on it. */
  straight: 0.56,
  /** From here on they are about to. */
  opening: 0.12,
  /** Fingers this close will touch in a moment. */
  soon: 0.6,
  soonIndex: 0.5,
  /** The window's pinch uses the index finger, so next to a window it must be out of the way. Below 0.3, one gets mistaken for the other. */
  away: 0.33,
  clear: 0.08,
  /** How long a touch must last, and how long letting go. */
  after: 0.07,
  letGo: 0.06,
  /** When the index finger lets go, the others are often still close for a moment. */
  indexTouch: 0.22,
  indexRest: 0.2,
} as const;

interface Step {
  time: number;
  at: Point;
  gap: number;
}
/** Letting go takes this long, in seconds, and it may take that long until a touch is noticed. */
const OPENING = 0.2;
const NOTICED = 0.35;

/**
 * Watches one hand for a thumb that touches another finger. Where hands may also
 * make a window, only the middle and ring finger count, because the index finger
 * holds the window. Where they may not, any finger will do.
 */
export class Pinch {
  private held = false;
  private easy = true;
  /** How close they have been, and are now. */
  private low = 1;
  private gap = 1;
  private index = 1;
  private sure = false;
  /** It only counts because the other hand pinches. */
  private helped = false;
  private since = Number.NaN;
  /** The furthest apart they have been since they last touched. */
  private high = 1;
  private indexAt = Number.NEGATIVE_INFINITY;
  private steps: Step[] = [];

  /**
   * Where the fingers meet, or nothing if they do not. A hand that keeps still may
   * do so less clearly when its partner already pinches, or at the end of a
   * string: `enough` is how close is close then. `speed` is in palms a second.
   */
  update(hand: Hand | null, palm: number, time: number, { isEasy = false, enough = 0, speed = 0 } = {}): Point | null {
    if (!hand) {
      this.reset();
      return null;
    }
    const thumb = hand.points[HAND.thumbTip]!;
    const gapTo = (i: number) => distance(hand.points[i]!, thumb) / palm;
    const index = gapTo(HAND.indexTip);
    const other = gapTo(HAND.ringTip) < gapTo(HAND.middleTip) ? HAND.ringTip : HAND.middleTip;
    // Fingers that pinch together with the index finger count as one with it.
    const finger = isEasy && index < gapTo(other) + PINCH.close - PINCH.closeIndex ? HAND.indexTip : other;
    const tip = hand.points[finger]!;
    const gap = isEasy ? Math.min(index, gapTo(other)) : gapTo(other);
    if (index < PINCH.indexTouch) this.indexAt = time;

    // Fingers that closed a window a moment ago are not pinching anything yet.
    this.high = isEasy && !this.easy ? gap : Math.max(this.high, gap);
    this.easy = isEasy;
    const isClear = index < PINCH.closeIndex || gapTo(other) < PINCH.close;
    const touchesNow = isEasy
      ? isClear || (speed < PINCH.still && gap < enough)
      : gap < PINCH.close && index > PINCH.away && index > gap + PINCH.clear && time - this.indexAt > PINCH.indexRest;
    this.gap = gap;
    this.index = index;
    if (this.held) this.low = Math.min(this.low, gap);
    const limit = Math.max(PINCH.openLeast, Math.min(PINCH.openMost, this.low + PINCH.open)) + (speed > PINCH.fast ? PINCH.openFast : 0);
    const touches = this.held ? gap < limit : touchesNow && gap < this.high - PINCH.again;
    // The thumb is in plain view. The finger behind it is often a guess.
    const at = mix(thumb, tip, 0.3);
    this.steps.push({ time, at, gap });
    if (this.steps.length > 14) this.steps.shift();
    if (touches === this.held) this.since = Number.NaN;
    else {
      if (Number.isNaN(this.since)) this.since = time;
      if (time - this.since >= (touches ? PINCH.after : PINCH.letGo)) {
        this.held = touches;
        this.since = Number.NaN;
        this.high = gap;
        if (touches) {
          this.start = this.steps.find((step) => step.time > time - NOTICED && step.gap < PINCH.close)?.at ?? at;
          this.steps = [{ time, at, gap }];
          this.low = gap;
          this.sure = false;
          this.helped = isEasy && !isClear && enough === PINCH.closeSecond;
        }
      }
    }
    if (!this.held) return null;
    if (gap < PINCH.closeIndex) this.helped = false;
    this.sure ||= straightness([3, 2, 1, 0].map((k) => hand.world[finger - k]!)) > PINCH.straight;
    return at;
  }

  /** Where the fingers first touched. That is noticed a little later. */
  start: Point | null = null;

  /** Is it more than a thumb that rests on a curled finger, as when a hand points at something? */
  get isSure() {
    return this.held && this.sure;
  }

  /** Do the fingers mean it, or are they only close by chance? */
  get isFirm() {
    return this.held && this.gap < PINCH.firm;
  }

  /** How far apart they are now, in palms. */
  get width() {
    return this.gap;
  }

  /** Where they touch now, sure or not. */
  get at(): Point | null {
    return this.held ? (this.steps.at(-1)?.at ?? null) : null;
  }

  /** How close the index finger is to touching the thumb, from 0, not at all, to 1. */
  get readiness() {
    return Math.max(0, Math.min(1, (PINCH.soonIndex - this.index) / (PINCH.soonIndex - PINCH.firm)));
  }

  /** Are the fingers about to touch, or touching already? */
  get isNear() {
    if (this.held) return true;
    if (this.easy) return this.index < PINCH.soonIndex || this.gap < PINCH.soon;
    return this.gap < PINCH.soon && this.index > PINCH.away && this.index > this.gap + PINCH.clear;
  }

  /** Have the fingers started to open? One hand is often a little later than the other. */
  get isOpening() {
    return this.held && (this.helped || this.gap > Math.max(0.2, this.low + PINCH.opening));
  }

  /** Forgets what it saw, for a hand that is not the same one any more. */
  reset() {
    this.held = false;
    this.easy = true;
    this.steps = [];
    this.since = Number.NaN;
    this.gap = this.index = this.high = 1;
  }

  /** Lets go at once. The fingers have to part before they can pinch again. */
  drop() {
    this.held = false;
    this.since = Number.NaN;
    this.high = this.gap;
  }

  /**
   * Where the fingers were before they let go. Opening them moves both, and many
   * hands are on their way already. So it is not the very last spot, but the last
   * one where they were as close as they got.
   */
  get last(): Point | null {
    const end = this.steps.at(-1);
    if (!end) return null;
    const recent = this.steps.filter(({ time }) => time > end.time - OPENING);
    const least = Math.min(...recent.map(({ gap }) => gap));
    return recent.findLast(({ gap }) => gap < least + 0.05)!.at;
  }
}
