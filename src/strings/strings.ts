import { add, cross, distance, mix, scale, sub, type Point } from '../gesture/geometry';
import { HAND, measureHand, straightness, type Hand } from '../gesture/hand';
import { Ruler, SCALES } from './notes';
import { Pinch, PINCH } from './pinch';

/** Distances are in picture heights unless they say palms. Times are in seconds. */
export const PLAY = {
  /** As many as there are places to reach. */
  most: 12,
  /** A pinch this close to the end of a string takes hold of it: in palms, within limits. */
  reach: 0.5,
  reachLeast: 0.06,
  reachMost: 0.115,
  /** One hand that pinches firmly in the open and gets this far draws a string behind it. */
  drawn: 0.09,
  leaves: 0.02,
  /** One that crosses another string so soon after that was not drawing, but strumming. */
  strum: 0.35,
  /** An end that is taken from a little further away gets this much closer with every sight. */
  glide: 0.78,
  /** The other hand can still join in when it is this close to the loose end. */
  join: 0.4,
  /** Two hands further apart than this, in lengths of the longest string, do not mean the same one. */
  tooFar: 1.2,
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
  /** A finger that runs along a string does not pluck it. This is the sine of the least angle. */
  across: 0.4,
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

/** Where a hand began to pinch in the open, and how far apart its fingers were on the way from there. */
interface Start {
  at: Point;
  widths: number;
  count: number;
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

/** Whoever can hold an end: both hands, and a mouse. */
const MOUSE = 2;

/**
 * Strings in the air. Two hands that pinch pull one out between them, or one hand
 * draws it, and it stays where they let go. Its length is its note. Fingers that
 * cross it make it ring, and a pinch at one end takes hold of it again.
 */
export class Strings {
  readonly lines: Line[] = [];
  readonly pinches = [new Pinch(), new Pinch()] as const;
  ruler = new Ruler(SCALES[0]!.notes);
  /** Somebody asked for strings. They need no special pinch then, not even for the first one. */
  isInvited = false;
  /** Turned off, a pinch does nothing. Strings that are up can still be played. */
  canPull = true;
  /** While the page plays a song, nobody else does. */
  isMuted = false;

  onPluck: (line: Line, touch: Touch) => void = () => {};
  /** A string that somebody holds has got another note. */
  onTune: (line: Line) => void = () => {};
  onMade: (line: Line) => void = () => {};
  onGone: (line: Line) => void = () => {};

  private readonly at: [Point | null, Point | null, Point | null] = [null, null, null];
  /** Hands that pinch in the open, and where they began to. */
  private readonly free: (Start | null)[] = [null, null, null];
  /** How far the end that a hand has just taken still is from its fingers. It glides there. */
  private readonly slack: Point[] = [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }];
  /** The end that each hand would take if it pinched now, and how close it is to that. */
  private readonly aims: ({ end: End; readiness: number } | null)[] = [null, null, null];
  private readonly letGo = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY];
  private tips: ({ time: number; points: Point[] } | null)[] = [null, null];
  private readonly strokes = new Map<string, Stroke>();
  private readonly touched = new Map<number, number>();
  /** The string that is being pulled out right now, and since when. */
  private fresh: Line | null = null;
  private freshAt = 0;
  private count = 0;

  /** Are hands here for strings, and not for windows? */
  get isOpen() {
    return this.isInvited || this.lines.length > 0;
  }

  /** Is any hand pinching? Then it is not making a window. */
  get isPinching() {
    return Boolean(this.at[0] ?? this.at[1]);
  }
  get areBothPinching() {
    return Boolean(this.at[0] && this.at[1]);
  }

  /** Is a hand about to take this end? From 0, no, to 1. */
  aimAt(end: End) {
    return Math.max(0, ...this.aims.map((aim) => (aim?.end === end ? aim.readiness : 0)));
  }

  /** Are both hands about to pull a string out? */
  get isStarting() {
    return this.canPull && this.pinches.every((pinch) => pinch.isNear);
  }

  /** Where hands pinch, for drawing. */
  get grips(): readonly (Point | null)[] {
    return this.at.slice(0, MOUSE);
  }

  /** Too short to keep, once it is let go. */
  isGoing(line: Line) {
    return isHeld(line) && lengthOf(line) < this.ruler.shortest * PLAY.tooShort;
  }

  /** Takes a new sight of both hands. While they hold a window, nothing is plucked. */
  update(hands: readonly (Hand | null)[], time: number, canPluck: boolean) {
    hands.forEach((hand, i) => this.grip(i, this.canPull ? hand : null, time, this.isOpen));
    this.begin(time);
    for (const i of [0, 1]) this.draw(i, time);
    this.pull();
    const plucks = canPluck && !this.isMuted ? hands.flatMap((hand, i) => this.strike(i, hand, time)) : [];
    this.tips = hands.map((hand) => hand && { time, points: TIPS.map((tip) => hand.points[tip]!) });
    this.sound(plucks);
  }

  /** The same for a mouse or a finger on the screen, which went from one spot to another. */
  drag(from: Point, to: Point, time: number, dt: number) {
    if (this.at[MOUSE]) {
      this.at[MOUSE] = to;
      this.draw(MOUSE, time);
      this.pull();
    } else {
      const end = this.endNear(to, PLAY.reachLeast);
      this.aims[MOUSE] = end && { end, readiness: 1 };
      if (dt > 0 && dt < 0.2 && !this.isMuted) this.sound(this.brush('drag', from, to, time - dt, dt, 0.2, 0.6));
    }
  }

  /** What the mouse is doing, for its pointer. */
  get mouse(): 'holds' | 'near' | 'none' {
    return this.at[MOUSE] ? 'holds' : this.aims[MOUSE] ? 'near' : 'none';
  }

  /** Presses the mouse: takes the end that is there, or begins to draw. Says whether it did. */
  press(at: Point, canDraw: boolean) {
    const end = this.endNear(at, PLAY.reachLeast);
    if (!end && !(canDraw && this.isOpen)) return false;
    this.at[MOUSE] = at;
    this.take(MOUSE, at, end);
    return true;
  }

  lift(time: number) {
    const at = this.at[MOUSE];
    if (!at) return;
    this.at[MOUSE] = null;
    this.release(MOUSE, at, time);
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
    this.free.fill(null);
    this.aims.fill(null);
    this.fresh = null;
  }

  /** Forgets the hands, because the next picture has nothing to do with the last. */
  reset() {
    this.clear();
    this.isInvited = false;
    this.at.fill(null);
    this.tips = [null, null];
  }

  /** The nearest end that nobody holds. */
  private endNear(at: Point, reach: number): End | null {
    const ends = this.lines.flatMap((line) => line.ends).filter((end) => end.by === null && distance(end, at) < reach);
    return ends.toSorted((a, b) => distance(a, at) - distance(b, at))[0] ?? null;
  }

  /** Follows one hand: does it take hold of something, or let go? */
  private grip(i: number, hand: Hand | null, time: number, isEasy: boolean) {
    const pinch = this.pinches[i]!;
    const had = this.at[i];
    const palm = hand ? measureHand(hand).palm : 1;
    const before = this.tips[i];
    const speed = hand && before && time > before.time ? distance(hand.points[HAND.thumbTip]!, before.points[0]!) / palm / (time - before.time) : 0;
    // Large hands are close to the camera, and need more room.
    const reach = Math.max(PLAY.reachLeast, Math.min(PLAY.reachMost, PLAY.reach * palm));
    const near = hand && isEasy && !had && !this.isMuted ? this.endNear(mix(hand.points[HAND.thumbTip]!, hand.points[HAND.indexTip]!, 0.3), reach) : null;
    let at = pinch.update(hand, palm, time, { isEasy, enough: this.waits(1 - i) ? PINCH.closeSecond : near ? PINCH.closeAtEnd : 0, speed });
    const isAnother = at && had && distance(at, had) > PLAY.leap * palm;
    if (isAnother) {
      pinch.reset();
      at = null;
    }
    if (at && !had && !pinch.isSure) {
      // A thumb that rests on a curled finger is no pinch, and that hand may play.
      const other = this.pinches[1 - i]!.at;
      if (!other || distance(other, at) > PLAY.beside * palm) at = null;
    }
    this.at[i] = at;
    // Hands at play come close to many ends. One that wants to take hold of one is slow, and its fingers are closing.
    this.aims[i] = near && !at && speed < PINCH.fast ? { end: near, readiness: pinch.readiness } : null;
    if (at && !had) this.take(i, at, this.endNear(at, reach));
    else if (!at && had) this.release(i, (!isAnother && pinch.last) || had, time);
  }

  /** Does this hand pinch firmly, with nothing at the other end yet? */
  private waits(i: number) {
    return this.pinches[i]!.isFirm && Boolean(this.free[i] ?? (this.fresh?.ends.some(({ by }) => by === i) && this.fresh.ends.some(({ by }) => by === null)));
  }

  /** A hand has just pinched, at the end of a string or in the open. */
  private take(i: number, at: Point, near: End | null) {
    // A hand that comes a little late, or slipped, gets its end of the string that is being pulled out.
    const loose = this.fresh && isHeld(this.fresh) ? this.fresh.ends.find((end) => end.by === null && distance(end, at) < PLAY.join) : undefined;
    const end = loose ?? near;
    if (end) {
      end.by = i;
      this.slack[i] = sub(end, at);
    } else this.free[i] = { at: this.pinches[i]?.start ?? at, widths: 0, count: 0 };
    this.aims[i] = null;
  }

  private heldBy(i: number) {
    return this.lines.filter(({ ends }) => ends.some(({ by }) => by === i));
  }

  /** A hand lets go of whatever it held. */
  private release(i: number, spot: Point, time: number) {
    this.free[i] = null;
    const held = this.heldBy(i);
    if (held.length) this.letGo[i] = time;
    for (const line of held) {
      for (const end of line.ends) if (end.by === i) Object.assign(end, { x: spot.x, y: spot.y, by: null });
      // Two hands never open at quite the same time. If the other one has begun
      // to, it means to let go as well, and must not drag the string along.
      const other = line.ends.find(({ by }) => by !== null)?.by ?? null;
      if (other !== null && this.pinches[other]?.isOpening) {
        const last = this.pinches[other]!.last ?? this.at[other]!;
        this.pinches[other]!.drop();
        this.at[other] = null;
        this.release(other, last, time);
      } else if (!isHeld(line)) this.settle(line);
    }
  }

  /** Both hands pinch in the open: that is a new string. */
  private begin(time: number) {
    const [a, b] = this.at;
    if (!this.free[0] || !this.free[1] || !a || !b || this.lines.length >= PLAY.most) return;
    if (this.isOpen && distance(a, b) > this.ruler.longest * PLAY.tooFar) return;
    this.free[0] = this.free[1] = null;
    this.pullOut(a, b, [0, 1], time);
  }

  /** One hand pinches in the open and moves away from there: that is a new string, too. */
  private draw(i: number, time: number) {
    const [start, at] = [this.free[i], this.at[i]];
    if (!start || !at || !this.isOpen || this.lines.length >= PLAY.most) return;
    const gone = distance(start.at, at);
    if (gone < PLAY.leaves) return;
    // While the fingers close, the tracker is not sure of them. On the way it is.
    start.widths += this.pinches[i]?.width ?? 0;
    start.count++;
    if (gone < PLAY.drawn || start.count < 3) return;
    // Hands often move on before their fingers have opened. That draws nothing.
    const isMeant = start.widths / start.count < PINCH.firm;
    this.free[i] = isMeant ? null : { at, widths: 0, count: 0 };
    if (!isMeant) return;
    this.pullOut(start.at, at, [null, i], time);
  }

  private pullOut(a: Point, b: Point, by: [number | null, number], time: number) {
    const line = this.put(a, b, this.ruler.at(distance(a, b)));
    [line.ends[0].by, line.ends[1].by] = by;
    for (const i of by) if (i !== null) this.slack[i] = { x: 0, y: 0 };
    this.fresh = line;
    this.freshAt = time;
    this.onTune(line);
  }

  /** Ends that are held follow the hands, and the note follows the length. */
  private pull() {
    for (const line of this.lines) {
      if (!isHeld(line)) continue;
      for (const end of line.ends) {
        const at = end.by === null ? null : this.at[end.by];
        if (at) Object.assign(end, add(at, this.slack[end.by!]!));
      }
      this.tune(line);
    }
    this.slack.forEach((slack, i) => (this.slack[i] = scale(slack, PLAY.glide)));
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
    if (!hand || !before || time - this.letGo[i]! < PLAY.calm) return [];
    // A hand that holds a string does not play. But one that has only just begun to
    // draw may turn out to be strumming, with its fingers together as on a plectrum.
    const [held] = this.heldBy(i);
    const isDrawing = held && held === this.fresh && held.ends[0].by === null && time - this.freshAt < PLAY.strum;
    if (held && !isDrawing) return [];
    const dt = time - before.time;
    // After a gap nobody knows which way the finger went.
    if (dt <= 0 || dt > 0.12) return [];
    const { palm } = measureHand(hand);
    const plucks = TIPS.flatMap((tip, finger) => {
      // Tips of curled fingers are hidden, and only guessed.
      if (finger > 0 && straightness([3, 2, 1, 0].map((k) => hand.world[tip - k]!)) < 0.5) return [];
      return this.brush(`${i} ${finger}`, before.points[finger]!, hand.points[tip]!, before.time, dt, palm);
    }).filter(({ line }) => line !== held);
    if (plucks.length) {
      // It draws nothing until it pinches again.
      this.free[i] = null;
      if (held) {
        this.fresh = null;
        this.remove(held);
      }
    }
    return plucks;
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
      if (Math.abs(turn) < PLAY.across * Math.hypot(path.x, path.y) * Math.hypot(along.x, along.y)) return [];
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
