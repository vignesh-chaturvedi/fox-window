import { centre, distance, isSimple, mix, type Point, type Quad } from './geometry';
import { measureHand, type Hand, type HandShape } from './hand';
import { OneEuro } from './one-euro';
import { outlineOf, type Grip, type Outline } from './outline';

/** Sizes are in palms and times in seconds, so they hold at any distance. */
export const TUNING = {
  /** Window area, in palm areas, needed to open and to stay open. */
  openSize: 0.9,
  closeSize: 0.42,
  /** Thumb to index distance that both hands need to open a window, and when care is needed. */
  openSpread: 0.38,
  openWithCare: 0.8,
  /** A straight finger measures 1, a fist about 0.35. */
  straight: 0.8,
  /** How long a pose must hold before it counts. */
  openAfter: 0.09,
  closeAfter: 0.07,
  /** After hands met, a window can open for this long even when care is needed. */
  meeting: 1.5,
  /** The same for one that fills the picture, because a pinch may be on its way, and when care is needed. */
  closeFull: 0.2,
  closeWithCare: 0.4,
  /** A hand that vanishes this briefly is treated as still there. */
  grace: 0.35,
  /** Two results closer than this are one hand seen twice, */
  duplicate: 0.45,
  /** and so are two left hands, or two right ones, that are this close. */
  sameSide: 1.5,
  /** A second hand that is this much smaller, within a palm of the first, is only some of its fingers. */
  ghost: 0.7,
  /** A hand that jumps further than this in one frame is probably a mistake. */
  leap: 1.6,
  /** How long the window takes to snap open, shut, and over the whole picture. */
  openTime: 0.18,
  closeTime: 0.09,
  takeoverTime: 0.3,
  /** Points of a hand that was not seen for this long are not shown. */
  stale: 0.12,
  /** Distance to the side of the picture, as a share of its width. */
  edge: 0.035,
  edgeWhenLost: 0.13,
} as const;

/** Steady at rest, and within two pixels of a hand that moves slowly. */
export const SMOOTHING = { minCutoff: 2.2, beta: 11, speedCutoff: 3 };

/** x, y, width and height in picture space. */
export type Bounds = readonly [number, number, number, number];

export type FrameEvent =
  /** A window has just opened. */
  | 'opened'
  /** The person brought their hands together. */
  | 'closed'
  /** A hand went missing for too long. */
  | 'lost'
  /** The window was stretched past the sides and now fills the picture. */
  | 'takeover';

export interface FrameView {
  /** `searching`: fewer than two hands. `ready`: two hands, no window yet. */
  phase: 'searching' | 'ready' | 'open' | 'full';
  /** The window as it should be drawn right now. */
  corners: Quad;
  /** 0 shut, 1 fully open, eased in between. */
  openness: number;
  /** 0 between the hands, 1 over the whole picture. */
  fullness: number;
  /** A line of light between two pinched hands, and how strong it is. */
  thread: { from: Point; to: Point; strength: number };
  /** Every hand in view, steadied. */
  hands: Hand[];
  grip: Grip;
  /** Hands hold a window that may not open, because they did not meet first. */
  isRefused: boolean;
  /** What changed since the last look, if anything did. */
  event: FrameEvent | null;
}

interface Slot {
  hand: Hand;
  shape: HandShape;
  seenAt: number;
  /** The last result was thrown away because it leapt. */
  doubted: boolean;
  /** Takes the tremble out of its points. */
  calm: OneEuro;
}
type Slots = [Slot | null, Slot | null];

const ORIGIN: Point = { x: 0, y: 0 };
const ease = (t: number) => t * t * (3 - 2 * t);
/** Almost there at once, then settles. */
const snap = (t: number) => (t >= 1 ? 1 : 1 - 2 ** (-9 * t));
const approach = (from: number, to: number, step: number) =>
  from < to ? Math.min(to, from + step) : Math.max(to, from - step);

/** Pairs each corner of a window with a corner of the picture, without twisting. */
const spreadTo = (corners: Quad, [x, y, w, h]: Bounds): Quad => {
  const out = 0.012;
  const rect: Quad = [
    { x: x - out, y: y - out },
    { x: x + w + out, y: y - out },
    { x: x + w + out, y: y + h + out },
    { x: x - out, y: y + h + out },
  ];
  let best = rect;
  let least = Infinity;
  for (const order of [rect, rect.toReversed()]) {
    for (let turn = 0; turn < 4; turn++) {
      const turned = order.map((_, i) => order[(i + turn) % 4]!) as Quad;
      const total = turned.reduce((sum, p, i) => sum + distance(p, corners[i]!), 0);
      if (total < least) {
        least = total;
        best = turned;
      }
    }
  }
  return best;
};

/** Replaces a hand's points by calmer ones, and measures it again. */
const steady = (slot: Slot, time: number): Slot => {
  const { points, depth } = slot.hand;
  const flat = slot.calm.filter(points.flatMap(({ x, y }, i) => [x, y, depth[i]!]), time, slot.shape.palm);
  const hand = { ...slot.hand, points: points.map((_, i) => ({ x: flat[i * 3]!, y: flat[i * 3 + 1]! })), depth: depth.map((_, i) => flat[i * 3 + 2]!) };
  return { ...slot, hand, shape: measureHand(hand) };
};

const away = (slot: Slot | null, next: Slot) =>
  slot ? distance(slot.shape.palmCentre, next.shape.palmCentre) : 0;

/** Turns raw hands, frame by frame, into one calm window. */
export class FrameTracker {
  /** The whole picture, as far as the camera sees. */
  bounds: Bounds = [0, 0, 16 / 9, 1];
  /** What else the hands are doing: nothing, or something with one hand or both, or both are about to. */
  busy: 'none' | 'one' | 'both' | 'soon' = 'none';
  /**
   * There are other things in the air to touch. A window then only opens between
   * hands that met first, so that playing never opens one by accident.
   */
  careful = false;
  private met = Number.NEGATIVE_INFINITY;
  private refused = false;

  private slots: Slots = [null, null];
  /** Time of the last tracking result. */
  private now = 0;
  private outline: Outline | null = null;
  private open = false;
  private full = false;
  private since = Number.NaN;
  private outside = Number.NaN;
  private event: FrameEvent | null = null;

  private corners: Quad = [ORIGIN, ORIGIN, ORIGIN, ORIGIN];
  private progress = 0;
  private takeover = 0;
  private thread = 0;
  private last = Number.NaN;

  /** Takes a new tracking result. `time` in seconds. */
  update(hands: readonly Hand[], time: number) {
    this.now = time;
    this.assign(hands, time);
    const [a, b] = this.slots;
    const outline = a && b ? outlineOf(a.hand, b.hand, a.shape, b.shape, this.outline?.grip ?? null) : null;
    // Hands also come together to start on something else. That does not count.
    if (this.busy !== 'none') this.met = Number.NEGATIVE_INFINITY;
    else if (outline?.met) this.met = time;
    // Both hands have started on something else, so the window makes way.
    if (this.busy === 'both' && this.open && !this.full) this.shut('lost');

    if (!outline) {
      if (this.open && !this.full) {
        // Hands that leave past both sides meant to stretch it all the way.
        if (this.reaches(TUNING.edgeWhenLost)) this.fill();
        else this.shut('lost');
      }
      this.since = Number.NaN;
    } else {
      this.corners = outline.corners;
      if (this.held(this.open ? this.isShut(outline) : this.framing(outline) && this.isAsked(outline, time), time)) {
        if (this.open) this.shut('closed');
        else {
          this.open = true;
          this.event = 'opened';
        }
        this.since = Number.NaN;
      } else if (this.open && !this.full && this.reaches(TUNING.edge)) {
        this.fill();
      } else if (this.full) {
        this.comeBack(outline, time);
      }
    }
    this.refused = this.careful && !this.open && outline !== null && this.framing(outline) && this.isWide && !this.isAsked(outline, time);
    this.outline = outline;
  }

  /** Moves the animation on. Call once per drawn frame. */
  tick(time: number): FrameView {
    const dt = Number.isNaN(this.last) ? 0 : Math.min(Math.max(time - this.last, 0), 0.1);
    this.last = time;
    this.progress = approach(this.progress, this.open ? 1 : 0, dt / (this.open ? TUNING.openTime : TUNING.closeTime));
    this.takeover = approach(this.takeover, this.full ? 1 : 0, dt / TUNING.takeoverTime);
    const [a, b] = this.slots;
    // Next to strings, one more line would look like another one.
    const pinched = !this.open && !this.careful && this.busy === 'none' && this.outline !== null && Math.max(a!.shape.spread, b!.shape.spread) < 0.62;
    this.thread = approach(this.thread, pinched ? 1 : 0, dt / 0.12);

    // A window opens from the seam between the hands, like an eye.
    const c = this.corners;
    const from = mix(c[0], c[3], 0.5);
    const to = mix(c[1], c[2], 0.5);
    const middle = centre(c);
    const seam = this.outline?.grip === 'director' ? [middle, middle, middle, middle] : [from, to, to, from];
    const swing = this.open ? snap(this.progress) : ease(this.progress);
    let corners = c.map((p, i) => mix(seam[i]!, p, swing)) as Quad;
    if (!isSimple(corners)) corners = c.map((p) => mix(middle, p, swing)) as Quad;
    const fullness = ease(this.takeover);
    if (fullness > 0) {
      const all = spreadTo(c, this.bounds);
      corners = corners.map((p, i) => mix(p, all[i]!, fullness)) as Quad;
    }

    const event = this.event;
    this.event = null;
    return {
      phase: this.full ? 'full' : this.open ? 'open' : this.outline ? 'ready' : 'searching',
      corners,
      openness: ease(this.progress),
      fullness,
      thread: { from, to, strength: this.thread },
      hands: this.slots.flatMap((slot) => (slot && this.now - slot.seenAt < TUNING.stale ? [slot.hand] : [])),
      grip: this.outline?.grip ?? 'stretch',
      isRefused: this.refused,
      event,
    };
  }

  /** Both hands as they are now, each always in the same place, or nothing where one is missing. */
  get pair(): readonly [Hand | null, Hand | null] {
    const [a, b] = this.slots.map((slot) => (slot && this.now - slot.seenAt < TUNING.stale ? slot.hand : null));
    return [a ?? null, b ?? null];
  }

  /** Forgets everything, because the next picture has nothing to do with the last. */
  reset() {
    this.slots = [null, null];
    this.outline = null;
    this.open = this.full = false;
    this.since = this.outside = Number.NaN;
    this.progress = this.takeover = this.thread = 0;
    this.event = null;
  }

  /** Fills the picture without hands, or goes back to it. */
  takeOver(on: boolean) {
    if (on === this.full) return;
    if (!on) return this.shut('lost');
    const [x, y, w, h] = this.bounds;
    // Without a window to start from, it grows out of the middle.
    if (!this.open) this.corners = [[0.4, 0.4], [0.6, 0.4], [0.6, 0.6], [0.4, 0.6]].map(([u, v]) => ({ x: x + w * u!, y: y + h * v! })) as Quad;
    this.open = true;
    this.fill();
  }

  /** Lets go of a window between hands, but not of one that fills the picture. */
  dismiss() {
    if (this.open && !this.full) this.shut('lost');
  }

  private shut(event: FrameEvent) {
    this.open = false;
    this.full = false;
    this.event = event;
  }

  private fill() {
    this.full = true;
    this.outside = Number.NaN;
    this.event = 'takeover';
  }

  /** Do the window's sides come this close to both sides of the picture? */
  private reaches(margin: number) {
    const [x, , width] = this.bounds;
    const xs = this.corners.map((p) => (p.x - x) / width);
    return Math.min(...xs) < margin && Math.max(...xs) > 1 - margin;
  }

  /** Is there no window left between the hands? */
  private isShut(outline: Outline) {
    if (outline.size >= TUNING.closeSize) return false;
    // One that fills the picture does not need the hands, and they may be at play.
    return !this.full || (this.busy === 'none' && (!this.careful || outline.met));
  }

  /** Is this pose meant to open a window? If care is needed, hands have to meet first, and part again. */
  private isAsked(outline: Outline, time: number) {
    return this.busy === 'none' && (!this.careful || (this.isWide && !outline.met && time - this.met < TUNING.meeting));
  }

  /** Are both hands wide open? Those that play or pinch only half are. */
  private get isWide() {
    return this.slots.every((slot) => slot !== null && slot.shape.spread > TUNING.openWithCare);
  }

  /** From the whole picture back to the hands, once they frame something again. */
  private comeBack(outline: Outline, time: number) {
    if (this.careful) return;
    if (!this.framing(outline) || this.reaches(TUNING.edgeWhenLost + 0.04)) {
      this.outside = Number.NaN;
      return;
    }
    if (Number.isNaN(this.outside)) this.outside = time;
    if (time - this.outside > 0.4) this.full = false;
  }

  private framing(outline: Outline): boolean {
    const [a, b] = this.slots as [Slot, Slot];
    return (
      outline.size > TUNING.openSize &&
      Math.min(a.shape.spread, b.shape.spread) > TUNING.openSpread &&
      Math.min(a.shape.indexStraight, b.shape.indexStraight) > TUNING.straight
    );
  }

  /** Has `condition` been true for long enough to act on? */
  private held(condition: boolean, time: number): boolean {
    if (!condition) {
      this.since = Number.NaN;
      return false;
    }
    if (Number.isNaN(this.since)) this.since = time;
    const closing = this.careful ? TUNING.closeWithCare : this.full ? TUNING.closeFull : TUNING.closeAfter;
    return time - this.since >= (this.open ? closing : TUNING.openAfter);
  }

  /** Keeps each hand in its own slot, so corners never trade places. */
  private assign(hands: readonly Hand[], time: number) {
    const found = hands.map((hand): Slot => ({ hand, shape: measureHand(hand), seenAt: time, doubted: false, calm: new OneEuro(63, SMOOTHING) }));
    if (found.length > 1) {
      const [p, q] = found as [Slot, Slot];
      const apart = distance(p.shape.palmCentre, q.shape.palmCentre);
      const least = p.hand.side === q.hand.side ? TUNING.sameSide : TUNING.duplicate;
      const [small, large] = [Math.min(p.shape.palm, q.shape.palm), Math.max(p.shape.palm, q.shape.palm)];
      const isGhost = small < TUNING.ghost * large && apart < large;
      if (isGhost || apart < least * small) {
        found.sort((s, t) => (isGhost ? t.shape.palm - s.shape.palm : t.hand.score - s.hand.score));
        found.length = 1;
      }
    }

    const [a, b] = this.slots;
    const next: Slots = [null, null];
    if (found.length >= 2) {
      const [p, q] = found as [Slot, Slot];
      const straight =
        a || b
          ? away(a, p) + away(b, q) <= away(a, q) + away(b, p)
          : p.shape.palmCentre.x <= q.shape.palmCentre.x;
      [next[0], next[1]] = straight ? [p, q] : [q, p];
    } else if (found.length === 1) {
      const only = found[0]!;
      const near = 1.5 * only.shape.palm;
      const first = a && b ? away(a, only) <= away(b, only) : a ? away(a, only) < near : !b || away(b, only) >= near;
      next[first ? 0 : 1] = only;
    }
    this.slots = this.slots.map((old, i) => this.trust(old, next[i]!, time)) as Slots;
  }

  /** Prefers the new sighting, unless it leaps or there is none. */
  private trust(old: Slot | null, next: Slot | null, time: number): Slot | null {
    const alive = old && time - old.seenAt <= TUNING.grace ? old : null;
    if (!next) return alive;
    if (!alive || alive.doubted) return steady(next, time);
    const frames = Math.max(1, (time - alive.seenAt) * 30);
    const leapt = distance(alive.shape.palmCentre, next.shape.palmCentre) > TUNING.leap * alive.shape.palm * frames;
    const grown = next.shape.palm / alive.shape.palm;
    const doubtful = leapt || grown > 1 + 0.6 * frames || grown < 1 / (1 + 0.6 * frames);
    // One odd result is ignored. Two in a row are believed.
    return doubtful ? { ...alive, doubted: true } : steady({ ...next, calm: alive.calm }, time);
  }
}
