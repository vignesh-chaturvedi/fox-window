import type { Song } from './songs';
import type { Line, Strings } from './strings';

/** Beats of silence before the page starts to play by itself. */
const COUNT_IN = 1;

const middleOf = ({ ends: [a, b] }: Line) => (a.x + b.x) / 2;

/**
 * A song, note by note. It shows which string comes next and waits for it, for
 * as long as it takes. Or it plays the song itself, to show how it goes.
 */
export class Lesson {
  /** How many notes are done. */
  done = 0;
  /** Somebody has just played it to the end. */
  isLearnt = false;
  onEnd: () => void = () => {};
  private playing = false;
  private started = Number.NaN;

  constructor(
    readonly song: Song,
    private readonly strings: Strings,
  ) {}

  get isPlaying() {
    return this.playing;
  }

  /** When it started to play, or not a number if it did not. */
  get began() {
    return this.started;
  }

  /** Where a thumb would pluck this string: near its outer end, where the hand is. */
  spotOf(line: Line) {
    const { lines } = this.strings;
    const all = lines.reduce((sum, one) => sum + middleOf(one), 0) / lines.length;
    return middleOf(line) < all ? 0.32 : 0.68;
  }

  /** The string to pluck next, if it is still there. */
  get next(): Line | null {
    const note = this.song.melody[this.done];
    return this.strings.lines.find((line) => line.note === note) ?? null;
  }

  /** Someone plucked a string. Only the right one moves the song on. */
  hear(line: Line) {
    if (this.playing || line.note !== this.song.melody[this.done]) return;
    this.isLearnt = this.done === this.song.melody.length - 1;
    this.step();
  }

  /** Plays it from the start, or stops. */
  play(on: boolean) {
    this.playing = on;
    this.isLearnt = false;
    this.started = Number.NaN;
    this.done = 0;
  }

  /** When each note is due, in seconds from the start. */
  get times(): number[] {
    const { beats, tempo } = this.song;
    let at = COUNT_IN;
    return beats.map((length) => {
      const due = (at * 60) / tempo;
      at += length;
      return due;
    });
  }

  /** Call once per drawn picture. */
  tick(time: number) {
    if (!this.playing) return;
    if (Number.isNaN(this.started)) this.started = time;
    const due = this.times;
    while (this.playing && due[this.done] !== undefined && time - this.started >= due[this.done]!) {
      const line = this.next;
      // The first note of a bar is a little stronger, so that it swings.
      if (line) this.strings.ring(line, { strength: this.done % 4 === 0 ? 0.85 : 0.68, at: this.spotOf(line), after: 0 }, this.done % 2 ? 1 : -1);
      this.step();
    }
  }

  private step() {
    this.done++;
    if (this.done < this.song.melody.length) return;
    this.done = 0;
    this.playing = false;
    this.onEnd();
  }
}
