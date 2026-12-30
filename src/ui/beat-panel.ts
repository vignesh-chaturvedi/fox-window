import type { Director } from '../show/director';
import { find, say } from './dom';

/** Taps for a tempo, and the switch that cuts effects to it. */
export class BeatPanel {
  private readonly note = find('tempo');
  private readonly label = find('beat-label');
  private readonly toggle = find<HTMLInputElement>('beating');

  constructor(
    private readonly director: Director,
    private readonly changed: () => void,
  ) {
    // Pointer down, not click: a beat is when the finger lands.
    find('tap').addEventListener('pointerdown', () => this.tap());
    find('tap').addEventListener('keydown', ({ key, repeat }) => {
      if (!repeat && (key === ' ' || key === 'Enter')) this.tap();
    });
    this.toggle.addEventListener('change', () => this.set(this.toggle.checked));
  }

  tap() {
    const { tempo } = this.director;
    const had = tempo.bpm > 0;
    tempo.tap(performance.now() / 1000);
    if (tempo.bpm > 0 && !had) this.set(true);
    else this.show();
  }

  set(on: boolean) {
    this.director.onTheBeat = on;
    this.show();
    this.changed();
  }

  private show() {
    const { onTheBeat, tempo } = this.director;
    const bpm = Math.round(tempo.bpm);
    this.toggle.disabled = !bpm;
    this.toggle.checked = onTheBeat;
    say(this.note, bpm ? `${bpm} beats a minute` : 'Tap at least three times.');
    say(this.label, onTheBeat ? `${bpm} BPM` : 'Beat');
  }
}
