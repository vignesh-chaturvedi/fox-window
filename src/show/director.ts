import type { EffectKind } from '../effects/effect';
import type { FrameView } from '../gesture/frame-tracker';
import { Tempo } from './tempo';

/** Decides which effect the window shows, and when that changes. */
export class Director {
  readonly tempo = new Tempo();
  /** Show something new each time the hands close and open again. */
  changing = true;
  /** Called whenever another effect is chosen. */
  onChange: (kind: EffectKind) => void = () => {};
  /** Called on every beat, while the window is open. */
  onBeat: () => void = () => {};

  private beating = false;
  private beat = 0;

  constructor(
    private readonly effects: readonly EffectKind[],
    private now: EffectKind,
  ) {}

  get current() {
    return this.now;
  }

  /** What comes after the current one. */
  get next(): EffectKind {
    const { effects, now } = this;
    return effects[(effects.indexOf(now) + 1) % effects.length]!;
  }

  /** Are effects being cut to a beat? */
  get onTheBeat() {
    return this.beating;
  }
  set onTheBeat(on: boolean) {
    this.beating = on && this.tempo.bpm > 0;
    this.beat = Number.POSITIVE_INFINITY;
  }

  choose(kind: EffectKind) {
    if (kind === this.now) return;
    this.now = kind;
    this.onChange(kind);
  }

  /** Call once per drawn frame. */
  watch({ event, phase }: Pick<FrameView, 'event' | 'phase'>, time: number) {
    if (this.beating) {
      const beat = Math.floor(this.tempo.at(time));
      const cut = beat > this.beat;
      this.beat = beat;
      if (!cut || (phase !== 'open' && phase !== 'full')) return;
      this.choose(this.next);
      this.onBeat();
      return;
    }
    // A hand that got lost did not ask for anything. Hands that met did.
    if (event === 'closed' && this.changing) this.choose(this.next);
  }
}
