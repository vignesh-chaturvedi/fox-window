import { add, cross, distance, scale, sub, type Point } from '../gesture/geometry';
import { HAND, measureHand, straightness, type Hand } from '../gesture/hand';
import { Ruler, SCALES } from './notes';
import { Pinch } from './pinch';

/** Distances are in picture heights unless they say palms. Times are in seconds. */
export const PLAY = {
  /** As many as there are places to reach. */
  most: 12,
  /** A pinch this close to the end of a string takes hold of it. */
  reach: 0.055,
  /** Hands this close that both seem to pinch do so, in palms, even if it does not look like it. */
  beside: 1.8,
  /** A string pulled in shorter than this share of the shortest one is thrown away. */
  tooShort: 0.62,
  /** Nearly level or upright strings become exactly so, in radians. */
  tidy: 0.13,
  /** Fingertips that pass this far beyond an end still catch the string. */
  margin: 0.03,
  /** In palms a second. A slower finger moves a hand, it does not pluck. */
  slowest: 3,
  hardest: 15,
  /** In palms. A hand that is suddenly this far away is another hand, */
  leap: 3,
  /** and a fingertip that gets this far in one picture was not really there. */
  blink: 2,
  /** A finger on its way back is slower than the stroke before it, and stays silent. */
  back: 0.72,
  backWithin: 0.9,
  /** Two fingers that brush past together are one pluck. */
  together: 0.07,
  /** A hand that has just let go is still full of movement. */
  calm: 0.22,
} as const;

const TIPS = [HAND.thumbTip, HAND.indexTip, HAND.middleTip, HAND.ringTip, HAND.littleTip];

export interface End extends Point {
  /** Which hand holds it: 0, 1 or none. */
  by: number | null;
}

/** How a string is swinging. */
export interface Swing {
  /** Set by the first picture that shows it. */
  since: number;
  strength: number;
  /** Where along the string it was plucked, from 0 to 1, and to which side it was pushed. */
  at: number;
  way: 1 | -1;
}

export interface Line {
  id: number;
  ends: [End, End];
  note: number;
  swing: Swing | null;
}

export interface Touch {
  /** From 0 to 1. */
  strength: number;
  /** Where along the string, from 0 to 1. */
  at: number;
  /** Seconds after the first string that was plucked in the same moment. */
  after: number;
}

interface Pluck {
  line: Line;
  when: number;
  at: number;
  way: 1 | -1;
  strength: number;
}

interface Stroke {
  time: number;
  speed: number;
  way: number;
}

export const lengthOf = ({ ends: [a, b] }: Line) => distance(a, b);
export const isHeld = ({ ends }: Line) => ends.some(({ by }) => by !== null);

/**
 * Strings in the air. Two hands that pinch pull one out between them, and it
 * stays where they let go. Its length is its note. Fingers that cross it make it
 * ring, and a pinch at one end takes hold of it again.
 */
export class Strings {
  readonly lines: Line[] = [];
  readonly pinches = [new Pinch(), new Pinch()] as const;
  ruler = new Ruler(SCALES[0]!.notes);
  /** Turned off, a pinch does nothing. Strings that are up can still be played. */
  canPull = true;
  /** While the page plays a song, nobody else does. */
  isMuted = false;

  onPluck: (line: Line, touch: Touch) => void = () => {};
  /** A string that somebody holds has got another note. */
  onTune: (line: Line) => void = () => {};
  onMade: (line: Line) => void = () => {};
  onGone: (line: Line) => void = () => {};

  private readonly at: [Point | null, Point | null] = [null, null];
  /** Hands that pinch in the open, waiting for the other one. */
  private readonly free = [false, false];
  private readonly letGo = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY];
  private tips: ({ time: number; points: Point[] } | null)[] = [null, null];
  private readonly strokes = new Map<string, Stroke>();
  private readonly touched = new Map<number, number>();
  /** The string that is being pulled out right now. */
  private fresh: Line | null = null;
  private count = 0;

  /** Is any hand pinching? Then it is not making a window. */
  get isPinching() {
    return this.at.some(Boolean);
  }
  get areBothPinching() {
    return this.at.every(Boolean);
  }

  /** Are both hands about to pull a string out? */
  get isStarting() {
    return this.canPull && this.pinches.every((pinch) => pinch.isNear);
  }

  /** Where hands pinch, for drawing. */
  get grips(): readonly (Point | null)[] {
    return this.at;
  }

  /** Too short to keep, once it is let go. */
  isGoing(line: Line) {
    return isHeld(line) && lengthOf(line) < this.ruler.shortest * PLAY.tooShort;
  }

  /** Takes a new sight of both hands. While they hold a window, nothing is plucked. */
  update(hands: readonly (Hand | null)[], time: number, canPluck: boolean) {
    hands.forEach((hand, i) => this.grip(i, this.canPull ? hand : null, time));
    this.pull();
    const plucks = canPluck && !this.isMuted ? hands.flatMap((hand, i) => this.strike(i, hand, time)) : [];
    this.tips = hands.map((hand) => hand && { time, points: TIPS.map((tip) => hand.points[tip]!) });
    this.sound(plucks);
  }

  /** The same for a mouse or a finger on the screen, which went from one spot to another. */
  drag(from: Point, to: Point, time: number, dt: number) {
    if (dt > 0 && dt < 0.2) this.sound(this.brush('drag', from, to, time - dt, dt, 0.2, 0.6));
  }

  /** Within one picture, strings ring in the order in which they were reached. */
  private sound(plucks: Pluck[]) {
    plucks.sort((a, b) => a.when - b.when);
    for (const { line, when, at, way, strength } of plucks) this.ring(line, { strength, at, after: when - plucks[0]!.when }, way);
  }

  /** Puts a string up without hands, for a song. */
  put(a: Point, b: Point, note: number): Line {
    const line: Line = { id: ++this.count, ends: [{ ...a, by: null }, { ...b, by: null }], note, swing: null };
    this.lines.push(line);
    return line;
  }

  /** Makes a string swing and tells everyone. */
  ring(line: Line, touch: Touch, way: 1 | -1 = 1) {
    line.swing = { since: Number.NaN, strength: touch.strength, at: touch.at, way };
    this.onPluck(line, touch);
  }

  remove(line: Line) {
    const at = this.lines.indexOf(line);
    if (at < 0) return;
    this.lines.splice(at, 1);
    this.onGone(line);
  }

  clear() {
    while (this.lines.length) this.remove(this.lines[0]!);
    this.free.fill(false);
  }

  /** Forgets the hands, because the next picture has nothing to do with the last. */
  reset() {
    this.clear();
    this.at.fill(null);
    this.tips = [null, null];
  }

  /** Follows one hand: does it take hold of something, or let go? */
  private grip(i: number, hand: Hand | null, time: number) {
    const pinch = this.pinches[i]!;
    const had = this.at[i];
    const palm = hand ? measureHand(hand).palm : 1;
    let at = pinch.update(hand, palm, time);
    if (at && had && distance(at, had) > PLAY.leap * palm) {
      pinch.reset();
      at = null;
    }
    if (at && !had && !pinch.isSure) {
      // A thumb that rests on a curled finger is no pinch, and that hand may play.
      const other = this.pinches[1 - i]!.at;
      if (!other || distance(other, at) > PLAY.beside * palm) at = null;
    }
    this.at[i] = at;
    if (at && !had) {
      const near = this.lines
        .flatMap((line) => line.ends)
        .filter((end) => end.by === null)
        .toSorted((a, b) => distance(a, at) - distance(b, at))[0];
      // Fingers that slip while pulling a string out get their end back.
      const slipped = this.fresh && isHeld(this.fresh) ? this.fresh.ends.find(({ by }) => by === null) : undefined;
      if (slipped) slipped.by = i;
      else if (near && distance(near, at) < PLAY.reach) near.by = i;
      else this.free[i] = true;
      if (this.free[0] && this.free[1]) this.begin();
    } else if (!at && had) this.release(i, pinch.last && distance(pinch.last, had) < palm ? pinch.last : had, time);
  }

  /** A hand lets go of whatever it held. */
  private release(i: number, spot: Point, time: number) {
    this.free[i] = false;
    this.letGo[i] = time;
    for (const line of this.lines.filter(({ ends }) => ends.some(({ by }) => by === i))) {
      for (const end of line.ends) if (end.by === i) Object.assign(end, { x: spot.x, y: spot.y, by: null });
      // Two hands never open at quite the same time. If the other one has begun
      // to, it means to let go as well, and must not drag the string along.
      const other = line.ends.find(({ by }) => by !== null)?.by ?? null;
      if (other !== null && this.pinches[other]!.isOpening) {
        const last = this.pinches[other]!.last ?? this.at[other]!;
        this.pinches[other]!.drop();
        this.at[other] = null;
        this.release(other, last, time);
      } else if (!isHeld(line)) this.settle(line);
    }
  }

  /** Both hands pinch in the open: that is a new string. */
  private begin() {
    this.free.fill(false);
    if (this.lines.length >= PLAY.most) return;
    const [a, b] = this.at as [Point, Point];
    const line = this.put(a, b, this.ruler.at(distance(a, b)));
    line.ends[0].by = 0;
    line.ends[1].by = 1;
    this.fresh = line;
    this.onTune(line);
  }

  /** Ends that are held follow the hands, and the note follows the length. */
  private pull() {
    for (const line of this.lines) {
      if (!isHeld(line)) continue;
      for (const end of line.ends) {
        const at = end.by === null ? null : this.at[end.by];
        if (at) Object.assign(end, { x: at.x, y: at.y });
      }
      this.tune(line);
    }
  }

  private tune(line: Line) {
    const note = this.ruler.at(lengthOf(line), line.note);
    if (note === line.note) return;
    line.note = note;
    if (!this.isGoing(line)) this.onTune(line);
  }

  /** Nobody holds it any more, so it stays, unless it was pushed together. */
  private settle(line: Line) {
    if (lengthOf(line) < this.ruler.shortest * PLAY.tooShort) return this.remove(line);
    const [a, b] = line.ends;
    const middle = scale(add(a, b), 0.5);
    const half = scale(sub(b, a), 0.5);
    const long = Math.hypot(half.x, half.y);
    const level = Math.abs(half.y) < Math.abs(half.x) * Math.tan(PLAY.tidy);
    const upright = Math.abs(half.x) < Math.abs(half.y) * Math.tan(PLAY.tidy);
    if (level || upright) {
      const arm = level ? { x: Math.sign(half.x) * long, y: 0 } : { x: 0, y: Math.sign(half.y) * long };
      Object.assign(a, sub(middle, arm));
      Object.assign(b, add(middle, arm));
    }
    this.tune(line);
    if (this.fresh === line) this.onMade(line);
    this.fresh = null;
  }

  /** Which strings did the fingertips of this hand cross since the last picture? */
  private strike(i: number, hand: Hand | null, time: number) {
    const before = this.tips[i];
    if (!hand || !before || this.at[i] || time - this.letGo[i]! < PLAY.calm) return [];
    const dt = time - before.time;
    // After a gap nobody knows which way the finger went.
    if (dt <= 0 || dt > 0.12) return [];
    const { palm } = measureHand(hand);
    return TIPS.flatMap((tip, finger) => {
      // Tips of curled fingers are hidden, and only guessed.
      if (finger > 0 && straightness([3, 2, 1, 0].map((k) => hand.world[tip - k]!)) < 0.5) return [];
      return this.brush(`${i} ${finger}`, before.points[finger]!, hand.points[tip]!, before.time, dt, palm);
    });
  }

  /** Every string between two spots, for something that moved from one to the other. */
  private brush(finger: string, from: Point, to: Point, time: number, dt: number, palm: number, slowest: number = PLAY.slowest): Pluck[] {
    const path = sub(to, from);
    const speed = Math.hypot(path.x, path.y) / dt / palm;
    if (speed < slowest || speed * dt > PLAY.blink) return [];
    return this.lines.flatMap((line) => {
      const [a, b] = line.ends;
      const along = sub(b, a);
      const turn = cross(path, along);
      if (Math.abs(turn) < 1e-9) return [];
      const share = cross(sub(a, from), along) / turn;
      const at = cross(sub(a, from), path) / turn;
      const extra = PLAY.margin / Math.hypot(along.x, along.y);
      if (share <= 0 || share > 1 || at < -extra || at > 1 + extra) return [];
      const way = turn > 0 ? 1 : -1;
      const when = time + share * dt;
      if (!this.counts(`${finger} ${line.id}`, line.id, { time: when, speed, way })) return [];
      const strength = Math.min(1, Math.sqrt((speed - slowest * 0.5) / (PLAY.hardest - slowest * 0.5)));
      return [{ line, when, at: Math.max(0.02, Math.min(0.98, at)), way, strength }];
    });
  }

  /** Is this a stroke of its own, or the way back, or one more finger on the same string? */
  private counts(finger: string, line: number, stroke: Stroke) {
    const last = this.strokes.get(finger);
    const isBack = last && last.way !== stroke.way && stroke.time - last.time < PLAY.backWithin && stroke.speed < last.speed * PLAY.back;
    if (isBack) return false;
    this.strokes.set(finger, stroke);
    const touched = this.touched.get(line) ?? Number.NEGATIVE_INFINITY;
    if (Math.abs(stroke.time - touched) < PLAY.together) return false;
    this.touched.set(line, stroke.time);
    return true;
  }
}
