/** A longer pause than this starts a new count. */
const PAUSE = 2;
const FASTEST = 60 / 220;
const SLOWEST = 60 / 40;
/** Older taps are forgotten, so the tempo follows the person. */
const KEEP = 8;

/** Finds a steady beat in a few taps. All times are in seconds. */
export class Tempo {
  private taps: number[] = [];
  private period = 0;
  private start = 0;

  /** Beats a minute, or 0 before there are enough taps. */
  get bpm() {
    return this.period ? 60 / this.period : 0;
  }

  tap(time: number) {
    const last = this.taps.at(-1);
    if (last !== undefined && time - last > PAUSE) this.taps = [];
    this.taps.push(time);
    if (this.taps.length > KEEP) this.taps.shift();
    if (this.taps.length < 3) return;
    // The straight line through all taps is steadier than any gap between two.
    const n = this.taps.length;
    const middle = (n - 1) / 2;
    const mean = this.taps.reduce((sum, t) => sum + t, 0) / n;
    let [top, bottom] = [0, 0];
    this.taps.forEach((t, i) => {
      top += (i - middle) * (t - mean);
      bottom += (i - middle) ** 2;
    });
    this.period = Math.min(SLOWEST, Math.max(FASTEST, top / bottom));
    this.start = mean + middle * this.period;
  }

  /** How many beats have passed since the last tap, with the part after the comma. */
  at(time: number) {
    return this.period ? (time - this.start) / this.period : 0;
  }

  clear() {
    this.taps = [];
    this.period = 0;
  }
}
