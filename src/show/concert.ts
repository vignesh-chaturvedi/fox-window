import type { DemoSource } from '../app/demo';
import type { Player } from '../app/player';
import { harping, type Cue } from '../demo/harpist';
import type { EffectKind } from '../effects/effect';
import { mix } from '../gesture/geometry';
import { Band } from '../sound/band';
import type { Voice } from '../sound/voices';
import { arrange } from '../strings/arrange';
import { Lesson } from '../strings/lesson';
import { Ruler, SCALES, type Scale } from '../strings/notes';
import type { Song, Tuning } from '../strings/songs';
import type { Line } from '../strings/strings';
import type { Director } from './director';

const EVERY = SCALES.find(({ id }) => id === 'every')!;
/** Seconds between two effects. Faster than three a second can harm people who react to flashes. */
const REST = 0.34;

/** Everything that happens when a string is plucked, and the songs to play on them. */
export class Concert {
  readonly band = new Band();
  /** Give each string an effect of its own, shown when it is plucked. */
  worlds = true;
  /** Is it changing the effect right now? */
  isCutting = false;
  lesson: Lesson | null = null;
  /** The drawn performer, while nobody has turned the camera on. */
  demo: DemoSource | null = null;
  /** Called when a song starts, stops or ends. */
  onChange: () => void = () => {};
  /** How often strings were pulled out and plucked, for the hints. */
  made = 0;
  plucked = 0;
  private chosen: Scale = SCALES[0]!;
  /** The start of the song that the performer has been told about. */
  private directed = Number.NaN;
  private aspect = 0;
  private now = 0;
  private cutAt = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly player: Player,
    private readonly director: Director,
    private readonly effects: readonly EffectKind[],
  ) {
    const { strings, stringsView } = player;
    strings.onPluck = (line, touch) => {
      if (!this.lesson?.isPlaying) this.plucked++;
      this.band.pluck(line.id, line.note, { strength: touch.strength, side: this.sideOf(line), after: touch.after });
      stringsView.burst(line, touch);
      this.lesson?.hear(line);
      if (this.wantsWorlds) this.travel(line);
    };
    strings.onTune = (line) => this.band.tune(line.id, line.note, { strength: 0.35, side: this.sideOf(line) });
    strings.onMade = (line) => {
      this.made++;
      strings.ring(line, { strength: 0.6, at: 0.5, after: 0 });
    };
    strings.onGone = (line) => this.band.hush(line.id);
  }

  get voice() {
    return this.band.voice;
  }
  set voice(voice: Voice) {
    this.band.voice = voice;
    void this.prepare();
  }

  get scale() {
    return this.chosen;
  }
  set scale(scale: Scale) {
    this.chosen = scale;
    this.fit(true);
    void this.prepare();
  }

  /** Are effects changed by playing? Only when one fills the picture, because hands are free then. */
  get wantsWorlds() {
    return this.worlds && this.player.isFull && this.player.strings.lines.length > 0;
  }

  /** Call from a click, because only then may a page make a sound. */
  wake() {
    this.band.wake();
    void this.prepare();
  }

  /** Puts these strings up in place of whatever was there. */
  putUp(tuning: Tuning | Song) {
    const { player } = this;
    const { strings, stage } = player;
    this.takeDown();
    player.gesture.dismiss();
    // Songs need notes that a scale of five or seven may not have.
    this.chosen = EVERY;
    this.fit(true);
    for (const { a, b, note } of arrange(tuning, strings.ruler, stage.view, player.face)) strings.put(a, b, note);
    if ('melody' in tuning) {
      const lesson = new Lesson(tuning, strings);
      lesson.onEnd = () => this.onChange();
      this.lesson = lesson;
    }
    void this.prepare();
    this.onChange();
  }

  takeDown() {
    this.lesson = null;
    this.player.strings.clear();
    this.onChange();
  }

  /** The page plays the song by itself, or stops. */
  play(on: boolean) {
    this.lesson?.play(on);
    this.onChange();
  }

  /** Call once per drawn picture. */
  tick(time: number) {
    const { strings, stringsView } = this.player;
    this.now = time;
    this.fit();
    this.lesson?.tick(time);
    strings.isMuted = this.lesson?.isPlaying ?? false;
    this.direct();
    stringsView.next = this.lesson && !this.lesson.isPlaying ? this.lesson.next : null;
    this.band.attend(strings.lines.length > 0 || strings.isPinching);
  }

  /** Has the drawn performer play what the page plays. */
  private direct() {
    const { demo, lesson, player } = this;
    if (!demo) return;
    if (!player.strings.lines.length) {
      demo.hands = null;
      return;
    }
    const began = lesson?.isPlaying ? lesson.began : Number.NaN;
    if (demo.hands && Object.is(began, this.directed)) return;
    this.directed = began;
    const hands: [Cue[], Cue[]] = [[], []];
    if (lesson && !Number.isNaN(began)) {
      lesson.times.forEach((due, i) => {
        const line = player.strings.lines.find(({ note }) => note === lesson.song.melody[i]);
        if (!line) return;
        const at = mix(line.ends[0], line.ends[1], lesson.spotOf(line));
        hands[at.x < demo.aspect / 2 ? 0 : 1].push({ time: began + due, at });
      });
    }
    demo.hands = (now) => harping(...hands, now, demo.aspect);
  }

  /** The ruler depends on the shape of the picture. */
  private fit(always = false) {
    const { aspect } = this.player.stage;
    if (!always && aspect === this.aspect) return;
    this.aspect = aspect;
    this.player.strings.ruler = new Ruler(this.chosen.notes, aspect);
  }

  private prepare() {
    return this.band.prepare(new Set([...this.player.strings.lines.map(({ note }) => note), ...this.chosen.notes]));
  }

  private sideOf({ ends: [a, b] }: Line) {
    return (mix(a, b, 0.5).x / this.player.stage.aspect) * 2 - 1;
  }

  /** Every string leads somewhere else, and always to the same place. */
  private travel(line: Line) {
    const { effects, director } = this;
    if (this.now - this.cutAt < REST) return;
    this.cutAt = this.now;
    // Seven steps at a time, so that neighbours look nothing alike.
    this.isCutting = true;
    director.choose(effects[(line.id * 7) % effects.length]!);
    this.isCutting = false;
  }
}
