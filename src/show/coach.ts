import type { FrameView } from '../gesture/frame-tracker';

const HINTS = {
  start: 'Hold both hands up, on either side of your face.',
  other: 'Now bring up your other hand.',
  stretch: 'Stretch your thumbs and index fingers apart.',
  finger: 'Open your fingers for a window. For a string, pinch with the middle finger instead.',
  light: 'Can’t see your hands. Try more light, or step back a little.',
  again: 'Bring your hands together and open them again for the next one.',
  full: 'Stretch past both edges to fill the whole picture.',
  release: 'Lower your hands if you like. Touch them together to go back.',
  worlds: 'Each string brings an effect of its own. Touch your hands together to go back.',
  invite: 'Now try music: press Strings, then pinch in the air and pull.',
  second: 'Pinch with thumb and middle finger of the other hand too.',
  pull: 'Pinch in the air and pull. A string comes out.',
  keep: 'Longer is lower, shorter is higher. Let go, and it stays.',
  flick: 'Flick it with a fingertip.',
  change: 'Pinch near an end to move it. Push both ends together to throw it away.',
  meet: 'To open a window, let your fingertips meet first.',
} as const;
type Hint = keyof typeof HINTS;

/** Seconds something must be missing before a hint helps more than it annoys. */
const PATIENCE = 2;
const DARK = 9;
const SHOW = 5;

/** What the hands have to do with strings. */
export interface StringNews {
  /** Somebody asked for strings. */
  isInvited: boolean;
  /** Hands that pinch right now. */
  pinching: number;
  /** Strings in the air, how many were ever pulled out, and how often one was plucked. */
  up: number;
  made: number;
  plucked: number;
}
/** What it needs to know about the window. */
type Glance = Pick<FrameView, 'phase' | 'event'> & Partial<Pick<FrameView, 'isRefused' | 'thread'>>;
const NO_STRINGS: StringNews = { isInvited: false, pinching: 0, up: 0, made: 0, plucked: 0 };

/**
 * Says what to do next, and only when the person seems stuck. Lessons are given
 * once each.
 */
export class Coach {
  private since = Number.NaN;
  private state = '';
  private windows = 0;
  private opened = Number.NaN;
  private readonly given = new Set<string>();
  private lesson: { text: string; until: number } | null = null;

  /** `hands` is how many are in the picture. Returns what to say, or nothing. */
  watch({ phase, event, isRefused = false, thread }: Glance, hands: number, time: number, strings = NO_STRINGS): string | null {
    const open = phase === 'open' || phase === 'full';
    const playing = strings.isInvited || strings.up > 0 || strings.pinching > 0;
    // Both index fingers on their thumbs. That holds a window shut, and pulls no string.
    const pinched = thread !== undefined && thread.strength > 0.9;
    const state = open ? phase : isRefused ? 'refused' : playing ? `strings ${strings.pinching} ${Math.min(1, strings.up)}` : pinched ? 'pinched' : hands >= 2 ? 'ready' : hands === 1 ? 'one' : 'none';
    if (state !== this.state) {
      this.state = state;
      this.since = time;
    }
    if (event === 'opened') {
      this.windows++;
      this.opened = time;
    }
    const waited = time - this.since;

    if (open) {
      if (phase === 'full') this.teach(strings.up ? 'worlds' : 'release', time, waited > 1);
      else if (this.windows === 1) this.teach('again', time, time - this.opened > 3);
      else if (this.windows >= 3) this.teach('full', time, time - this.opened > 1.5);
      return this.said(time);
    }
    if (playing || isRefused) return this.playing(strings, waited, isRefused, time);
    if (this.windows >= 2 && !strings.made && !this.given.has('invite')) this.teach('invite', time, waited > 1);
    if (this.lesson?.text === HINTS.invite && time < this.lesson.until) return this.lesson.text;
    this.lesson = null;
    if (state === 'pinched') return waited > 1.2 ? HINTS.finger : null;
    if (waited < PATIENCE) return null;
    if (state === 'ready') return HINTS.stretch;
    if (state === 'one') return HINTS.other;
    // Someone who knows how it works does not need to be told again.
    if (this.windows > 0) return null;
    return waited > DARK ? HINTS.light : HINTS.start;
  }

  /** Strings are taught one step at a time, each when it is about to be needed. */
  private playing({ isInvited, pinching, up, made, plucked }: StringNews, waited: number, isRefused: boolean, time: number) {
    if (isRefused) return waited > 1.2 ? (up ? HINTS.meet : HINTS.pull) : null;
    if (!up && isInvited) return waited > 0.5 ? HINTS.pull : null;
    if (pinching === 1 && !up) return waited > 1 ? HINTS.second : null;
    if (pinching && up && !made) this.teach('keep', time, waited > 0.4);
    else if (!pinching && made && !plucked) return waited > 0.8 ? HINTS.flick : null;
    else if (!pinching && made >= 2 && plucked >= 6) this.teach('change', time, waited > 1);
    return this.said(time);
  }

  private said(time: number) {
    return this.lesson && time < this.lesson.until ? this.lesson.text : null;
  }

  private teach(name: Hint, time: number, now: boolean) {
    if (!now || this.given.has(name)) return;
    this.given.add(name);
    this.lesson = { text: HINTS[name], until: time + SHOW };
  }
}
