import type { EffectFrame } from '../effects/effect';
import { distance, mix, type Point } from '../gesture/geometry';
import { HAND, straightness, type Hand } from '../gesture/hand';
import type { GL } from '../render/gl';
import type { Colour, Ink } from '../render/ink';
import { Ribbon } from '../render/ribbon';
import { nameOf } from './notes';
import { isHeld, lengthOf, type Line, type Strings, type Touch } from './strings';

const WHITE: Colour = [1, 1, 1, 1];
const SOFT: Colour = [1, 1, 1, 0.6];
const NIGHT: Colour = [0.043, 0.051, 0.102, 0.78];

/** From low to high: ember, rose, violet, blue, ice. */
const HUES = [[1, 0.34, 0.2], [1, 0.28, 0.6], [0.66, 0.36, 1], [0.32, 0.5, 1], [0.2, 0.86, 1], [0.62, 1, 0.9]] as const;
const [LOWEST, HIGHEST] = [57, 90];

/** Every note has a colour, so strings of the same note look the same. */
export const colourOf = (note: number, alpha = 1): Colour => {
  const at = Math.max(0, Math.min(0.9999, (note - LOWEST) / (HIGHEST - LOWEST))) * (HUES.length - 1);
  const [low, high] = [HUES[Math.floor(at)]!, HUES[Math.floor(at) + 1]!];
  const share = at - Math.floor(at);
  return [low[0] + (high[0] - low[0]) * share, low[1] + (high[1] - low[1]) * share, low[2] + (high[2] - low[2]) * share, alpha];
};

/** Pieces that a swinging string is drawn in. */
const PIECES = 44;
/** A pinch this close to a thumb belongs to that hand, in picture heights. */
const HOLD = 0.1;
/** Seconds that a fingertip's trail lasts. */
const TRAIL = 0.2;
const TIPS = [HAND.thumbTip, HAND.indexTip, HAND.middleTip, HAND.ringTip, HAND.littleTip];

interface Burst {
  at: Point;
  colour: Colour;
  strength: number;
  /** Not a number until it is first drawn. */
  since: number;
  /** Angle, speed and length of each spark. */
  sparks: readonly (readonly [number, number, number])[];
}

/** Everything there is to see of the strings. */
export class StringsView {
  /** The string to play next, while a song is on. */
  next: Line | null = null;
  private readonly ribbon: Ribbon;
  private bursts: Burst[] = [];
  private readonly trails = new Map<string, { at: Point; time: number }[]>();

  constructor(gl: GL) {
    this.ribbon = new Ribbon(gl);
  }

  /** A ring and a few sparks where a string was plucked. */
  burst(line: Line, { at, strength }: Touch) {
    const sparks = Array.from({ length: 7 + Math.round(strength * 7) }, () => [Math.random() * Math.PI * 2, 0.05 + 0.16 * Math.random(), 0.006 + 0.012 * Math.random()] as const);
    this.bursts.push({ at: mix(line.ends[0], line.ends[1], at), colour: colourOf(line.note), strength, since: Number.NaN, sparks });
  }

  draw(ink: Ink, strings: Strings, { view, time }: EffectFrame) {
    // A hand that holds a string is not playing.
    const free = view.hands.filter(({ points }) => !strings.grips.some((grip) => grip && distance(grip, points[HAND.thumbTip]!) < HOLD));
    if (strings.lines.length) this.drawTrails(ink, free, time);
    for (const line of strings.lines) this.drawLine(ink, strings, line, time);
    for (const grip of strings.grips) {
      if (!grip) continue;
      const at = ink.toPixels(grip);
      ink.dot(at, 15, WHITE, 2.6, { rim: 1.4 });
      ink.dot(at, 4.4, WHITE, 0, { rim: 1.4 });
    }
    this.drawBursts(ink, time);
    this.ribbon.flush(ink.width, ink.height);
  }

  private drawLine(ink: Ink, strings: Strings, line: Line, time: number) {
    const { unit } = ink;
    const [a, b] = line.ends.map((end) => ink.toPixels(end)) as [Point, Point];
    const held = isHeld(line);
    const going = strings.isGoing(line);
    // While a song waits for one string, the others step back, unless they ring.
    const isStill = !line.swing || time - line.swing.since > 0.7;
    const back = this.next !== null && this.next !== line && isStill ? 0.42 : 1;
    const colour = colourOf(line.note, going ? 0.35 : back);
    const { points, envelope } = this.shape(ink, line, a, b, time);
    for (const { curve, alpha } of envelope) this.ribbon.add(curve, 0.7 * unit, { colour: [colour[0], colour[1], colour[2], alpha * back] });
    this.ribbon.add(points, (this.next === line ? 3.6 : 2.7) * unit, { colour, core: 1 });
    for (const [i, end] of [a, b].entries()) {
      // An end that a hand could take now opens up, so one can see where to pinch.
      const isAimedAt = strings.isAimedAt(line.ends[i]!);
      ink.dot(end, isAimedAt ? 17 : 7, isAimedAt ? WHITE : [colour[0], colour[1], colour[2], back], 2.4, { rim: 1.2 });
      ink.dot(end, isAimedAt ? 4.4 : 2.8, [1, 1, 1, isAimedAt ? 1 : back], 0);
    }
    if (held) this.drawRuler(ink, strings, line, a, b, going);
    else {
      const name = nameOf(line.note);
      const { width, height } = ink.tagSize(name);
      const upright = Math.abs(b.y - a.y) > Math.abs(b.x - a.x);
      const [first] = upright ? [a, b].toSorted((p, q) => p.y - q.y) : [a, b].toSorted((p, q) => p.x - q.x);
      const at = upright ? { x: first!.x + 12 * unit, y: first!.y } : { x: first!.x - 2 * unit, y: first!.y - height - 11 * unit };
      at.x = Math.max(2, Math.min(ink.width - width - 2, at.x));
      const rings = line.swing && !(time - line.swing.since > 0.22);
      ink.tag(at, name, [1, 1, 1, Math.max(back, 0.6)], 'anywhere', rings || this.next === line ? { back: [colour[0] * 0.72, colour[1] * 0.72, colour[2] * 0.72, 1] } : {});
    }
    if (this.next === line) {
      // Two rings close in on the string that is wanted, again and again.
      const middle = mix(a, b, 0.5);
      for (const shift of [0, 0.5]) {
        const share = (time * 0.9 + shift) % 1;
        ink.dot(middle, 12 + 34 * (1 - share), [1, 1, 1, share * 0.9], 2.2);
      }
    }
  }

  /**
   * A plucked string starts as a corner where the finger was. That corner is a
   * sum of waves, each with its own speed and each fading, the finest ones first.
   */
  private shape(ink: Ink, line: Line, a: Point, b: Point, time: number) {
    const { swing } = line;
    const rest = { points: [a, b], envelope: [] as { curve: Point[]; alpha: number }[] };
    if (!swing) return rest;
    if (Number.isNaN(swing.since)) swing.since = time;
    const age = time - swing.since;
    if (age > 2.4) {
      line.swing = null;
      return rest;
    }
    const long = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const [nx, ny] = [-(b.y - a.y) / long, (b.x - a.x) / long];
    const height = Math.min(ink.width, ink.height);
    const most = swing.strength * swing.way * Math.min(0.036 * height, 0.17 * long);
    const speed = 7 + (5 * (line.note - LOWEST)) / (HIGHEST - LOWEST);
    const p = Math.max(0.12, Math.min(0.88, swing.at));
    const waves = [1, 2, 3, 4, 5].map((n) => ({
      n,
      level: ((2 / (n * n * Math.PI * Math.PI * p * (1 - p))) * Math.sin(n * Math.PI * p)) * Math.exp(-age * (1.5 + 2.6 * (n - 1))),
      turn: Math.cos(2 * Math.PI * Math.min(n * speed, 24 + n) * age),
    }));
    const along = (height_: (s: number) => number) =>
      Array.from({ length: PIECES + 1 }, (_, i) => {
        const s = i / PIECES;
        const y = height_(s);
        return { x: a.x + (b.x - a.x) * s + nx * y, y: a.y + (b.y - a.y) * s + ny * y };
      });
    const points = along((s) => most * waves.reduce((sum, { n, level, turn }) => sum + level * turn * Math.sin(n * Math.PI * s), 0));
    const fade = Math.exp(-age * 3.4);
    const envelope = fade < 0.05 ? [] : [1, 0.55, -0.55, -1].map((share) => ({ alpha: 0.62 * fade, curve: along((s) => most * share * Math.exp(-age * 1.5) * 0.9 * Math.sin(Math.PI * s)) }));
    return { points, envelope };
  }

  /** While a string is pulled: its note in large letters, and marks for the notes around it. */
  private drawRuler(ink: Ink, strings: Strings, line: Line, a: Point, b: Point, going: boolean) {
    const { unit } = ink;
    const { ruler } = strings;
    // The marks start at an end that nobody holds, or else at the left one.
    const [from, to] = (line.ends[0].by === null ? true : line.ends[1].by === null ? false : a.x <= b.x) ? [a, b] : [b, a];
    const long = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    const [dx, dy] = [(to.x - from.x) / long, (to.y - from.y) / long];
    const [nx, ny] = dx >= 0 ? [-dy, dx] : [dy, -dx];
    const perHeight = long / Math.max(1e-6, lengthOf(line));
    const now = ruler.notes.indexOf(line.note);
    if (!going) {
      for (const [i, note] of ruler.notes.entries()) {
        const away = Math.abs(i - now);
        if (away > 3) continue;
        const at = { x: from.x + dx * ruler.lengthOf(note) * perHeight, y: from.y + dy * ruler.lengthOf(note) * perHeight };
        const size = (i === now ? 15 : 8) * unit;
        ink.line({ x: at.x + nx * 7 * unit, y: at.y + ny * 7 * unit }, { x: at.x + nx * (7 * unit + size), y: at.y + ny * (7 * unit + size) }, 2, colourOf(note, i === now ? 1 : 0.95 - 0.2 * away), { rim: 1 });
        if (away !== 1 || !ink.isRoomy) continue;
        const name = nameOf(note);
        ink.text({ x: at.x + nx * 30 * unit - ink.measure(name) / 2, y: at.y + ny * 30 * unit - ink.lineHeight / 2 }, name, SOFT);
      }
    }
    const words = going ? 'LET GO' : nameOf(line.note);
    const { width, height } = ink.tagSize(words, !going);
    const middle = mix(a, b, 0.5);
    ink.tag({ x: middle.x - width / 2, y: middle.y - height - 20 * unit }, words, WHITE, 'anywhere', { back: NIGHT, isLarge: !going });
  }

  private drawBursts(ink: Ink, time: number) {
    const size = Math.min(ink.width, ink.height);
    this.bursts = this.bursts.filter((burst) => {
      if (Number.isNaN(burst.since)) burst.since = time;
      const age = time - burst.since;
      if (age > 0.5) return false;
      const { colour, strength, sparks } = burst;
      const at = ink.toPixels(burst.at);
      const open = 1 - Math.exp(-age * 9);
      const fade = Math.max(0, 1 - age / 0.42);
      ink.dot(at, 10 + 62 * strength * open, [1, 1, 1, 0.85 * fade], 1.8);
      for (const [angle, speed, long] of sparks) {
        const far = (0.012 + speed * (0.4 + strength) * open) * size;
        const [x, y] = [Math.cos(angle), Math.sin(angle)];
        const drop = 0.09 * age * age * size;
        const start = { x: at.x + x * far, y: at.y + y * far + drop };
        const tail = long * size * fade;
        ink.line(start, { x: start.x + x * tail, y: start.y + y * tail }, 2, [0.4 + 0.6 * colour[0], 0.4 + 0.6 * colour[1], 0.4 + 0.6 * colour[2], fade], { rim: 0.6 });
      }
      return fade > 0;
    });
  }

  /** Quick fingertips leave a line behind them, so one can see how they moved. */
  private drawTrails(ink: Ink, hands: readonly Hand[], time: number) {
    const seen = new Set<string>();
    hands.forEach(({ points, world }, hand) => {
      TIPS.forEach((tip) => {
        // Only fingers that could pluck. Curled ones just come along.
        if (tip !== HAND.thumbTip && straightness([3, 2, 1, 0].map((k) => world[tip - k]!)) < 0.6) return;
        const key = `${hand} ${tip}`;
        seen.add(key);
        const trail = this.trails.get(key) ?? [];
        this.trails.set(key, trail);
        const at = points[tip]!;
        const last = trail.at(-1);
        // Hands come and go in any order. A trail does not jump to another one.
        if (last && Math.hypot(last.at.x - at.x, last.at.y - at.y) > 0.3) trail.length = 0;
        if (!last || last.at.x !== at.x || last.at.y !== at.y) trail.push({ at, time });
        while (trail.length && time - trail[0]!.time > TRAIL) trail.shift();
        const long = trail.reduce((sum, { at: p }, i) => (i ? sum + Math.hypot(p.x - trail[i - 1]!.at.x, p.y - trail[i - 1]!.at.y) : 0), 0);
        if (trail.length > 1 && long > 0.035) this.ribbon.add(trail.map(({ at: p }) => ink.toPixels(p)), (share) => 2.6 * ink.unit * share, { colour: [1, 1, 1, 0.9] });
      });
    });
    for (const key of this.trails.keys()) if (!seen.has(key)) this.trails.delete(key);
  }
}
