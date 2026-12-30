import type { FrameView } from '../gesture/frame-tracker';

const HINTS = {
  start: 'Hold both hands up, on either side of your face.',
  other: 'Now bring up your other hand.',
  stretch: 'Stretch your thumbs and index fingers apart.',
  light: 'Can’t see your hands. Try more light, or step back a little.',
  again: 'Bring your hands together and open them again for the next one.',
  full: 'Stretch past both edges to fill the whole picture.',
  release: 'Lower your hands if you like. Touch them together to go back.',
} as const;

/** Seconds something must be missing before a hint helps more than it annoys. */
const PATIENCE = 2;
const DARK = 9;
const SHOW = 5;

/**
 * Says what to do next, and only when the person seems stuck. The three lessons
 * after the first window are given once each.
 */
export class Coach {
  private since = Number.NaN;
  private state = '';
  private windows = 0;
  private opened = Number.NaN;
  private readonly given = new Set<string>();
  private lesson: { text: string; until: number } | null = null;

  /** `hands` is how many are in the picture. Returns what to say, or nothing. */
  watch({ phase, event }: Pick<FrameView, 'phase' | 'event'>, hands: number, time: number): string | null {
    const open = phase === 'open' || phase === 'full';
    const state = open ? phase : hands >= 2 ? 'ready' : hands === 1 ? 'one' : 'none';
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
      if (phase === 'full') this.teach('release', time, waited > 1);
      else if (this.windows === 1) this.teach('again', time, time - this.opened > 3);
      else if (this.windows >= 3) this.teach('full', time, time - this.opened > 1.5);
      return this.lesson && time < this.lesson.until ? this.lesson.text : null;
    }
    this.lesson = null;
    if (waited < PATIENCE) return null;
    if (state === 'ready') return HINTS.stretch;
    if (state === 'one') return HINTS.other;
    // Someone who knows how it works does not need to be told again.
    if (this.windows > 0) return null;
    return waited > DARK ? HINTS.light : HINTS.start;
  }

  private teach(name: keyof typeof HINTS, time: number, now: boolean) {
    if (!now || this.given.has(name)) return;
    this.given.add(name);
    this.lesson = { text: HINTS[name], until: time + SHOW };
  }
}
