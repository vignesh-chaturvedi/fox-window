import type { Player } from '../app/player';
import type { Concert } from '../show/concert';
import { VOICES } from '../sound/voices';
import { nameOf, Ruler, SCALES, type Scale } from '../strings/notes';
import { SONGS, TUNINGS, type Song } from '../strings/songs';
import { colourOf } from '../strings/view';
import { find, memory, say } from './dom';

const css = (note: number, alpha = 1) => {
  const [r, g, b] = colourOf(note);
  return `rgb(${[r, g, b].map((v) => Math.round(v * 255)).join(' ')} / ${alpha})`;
};
const element = <K extends keyof HTMLElementTagNameMap>(name: K, text = '', className = '') => {
  const made = document.createElement(name);
  if (text) made.textContent = text;
  if (className) made.className = className;
  return made;
};

/** The panel for strings, and the handbook that explains them. */
export class StringsPanel {
  private readonly tuning = find<HTMLSelectElement>('tuning');
  private readonly voice = find<HTMLSelectElement>('voice');
  private readonly scale = find<HTMLSelectElement>('scale');
  private readonly bar = find('concert');
  private readonly title = find('concert-title');
  private readonly listen = find('listen');
  private readonly full = find('fill');
  private readonly note = find('lesson');
  private readonly down = find('take-down');
  private readonly done = find('done');
  private readonly handbook = find<HTMLDialogElement>('handbook');
  private id = '';

  /** `changed` is called when effects may be needed that were not needed before. */
  constructor(
    private readonly concert: Concert,
    private readonly player: Player,
    private readonly changed: () => void,
  ) {
    const { strings } = player;
    const panel = find('strings');
    // Whoever opens this wants strings, and need not know a special pinch for the first one.
    panel.addEventListener('toggle', (event) => {
      if ((event as ToggleEvent).newState !== 'open' || concert.demo) return;
      strings.isInvited = true;
      player.gesture.dismiss();
    });

    const songs = element('optgroup');
    songs.label = 'Songs';
    songs.append(...SONGS.map(({ id, name }) => new Option(name, id)));
    const others = element('optgroup');
    others.label = 'To play what you like';
    others.append(...TUNINGS.map(({ id, name }) => new Option(name, id)));
    this.tuning.append(new Option('My own', ''), songs, others);
    this.voice.append(...VOICES.map(({ id, name }) => new Option(name, id)));
    this.scale.append(...SCALES.map(({ id, name }) => new Option(name, id)));

    const voice = VOICES.find(({ id }) => id === memory.get('voice'));
    if (voice) concert.voice = voice;
    const scale = SCALES.find(({ id }) => id === memory.get('scale'));
    if (scale) concert.scale = scale;

    this.tuning.addEventListener('change', () => {
      this.put(this.tuning.value);
      // The panel would cover half of the strings.
      if (this.tuning.value) panel.hidePopover();
    });
    this.voice.addEventListener('change', () => {
      concert.wake();
      concert.voice = VOICES[this.voice.selectedIndex]!;
      memory.set('voice', concert.voice.id);
    });
    this.scale.addEventListener('change', () => {
      concert.wake();
      concert.scale = SCALES[this.scale.selectedIndex]!;
      memory.set('scale', concert.scale.id);
    });
    this.listen.addEventListener('click', () => this.toggle());
    this.down.addEventListener('click', () => this.takeDown());
    this.done.addEventListener('click', () => this.takeDown());
    this.full.addEventListener('click', () => this.fill());
    const worlds = find<HTMLInputElement>('worlds');
    worlds.checked = memory.get('worlds') !== 'no';
    const stringing = find<HTMLInputElement>('stringing');
    stringing.checked = memory.get('stringing') !== 'no';
    const set = () => {
      concert.worlds = worlds.checked;
      strings.canPull = stringing.checked;
      memory.set('worlds', worlds.checked ? 'yes' : 'no');
      memory.set('stringing', stringing.checked ? 'yes' : 'no');
      changed();
    };
    worlds.addEventListener('change', set);
    stringing.addEventListener('change', set);
    set();

    concert.onChange = () => this.show();
    find('handbook-open').addEventListener('click', () => {
      panel.hidePopover();
      this.explain();
      this.handbook.showModal();
    });
    find('handbook-close').addEventListener('click', () => this.handbook.close());
    this.show();
  }

  /** The song or tuning whose strings are up, or nothing. */
  get current() {
    return this.player.strings.lines.length ? this.id : '';
  }

  /** Forgets it, because the strings are about to go. */
  reset() {
    this.id = '';
    this.concert.takeDown();
  }

  /** Puts up the strings of a song or a tuning. */
  put(id: string) {
    const { concert } = this;
    const tuning = [...SONGS, ...TUNINGS].find((one) => one.id === id);
    this.id = tuning ? id : '';
    if (!tuning && !this.player.strings.lines.length) return;
    concert.wake();
    if (tuning) concert.putUp(tuning);
    else concert.takeDown();
    this.changed();
  }

  /** Takes the strings down. If there are none, nobody wants any for now. */
  takeDown() {
    if (this.player.strings.lines.length) this.concert.takeDown();
    else this.player.strings.isInvited = false;
  }

  /** Plays the song, or stops it. */
  toggle() {
    const { lesson } = this.concert;
    if (!lesson) return;
    this.concert.wake();
    this.concert.play(!lesson.isPlaying);
  }

  /** Fills the picture with an effect, or shows the camera again. */
  fill() {
    this.player.fill(!this.player.isFull);
  }

  /** Call once per drawn picture. */
  watch() {
    const { lesson } = this.concert;
    const { strings } = this.player;
    const count = strings.lines.length;
    this.bar.hidden = !strings.isOpen;
    this.down.hidden = this.full.hidden = !count;
    this.done.hidden = Boolean(count);
    // Hands that pull a string need the whole picture.
    if (strings.isPinching && count && find('strings').matches(':popover-open')) find('strings').hidePopover();
    if (!count) {
      say(this.title, 'Strings');
      say(this.note, 'Pinch in the air and pull.');
      return;
    }
    say(this.full, this.player.isFull ? 'Show the camera' : 'Play with effects');
    say(this.title, lesson?.song.name ?? TUNINGS.find(({ id }) => id === this.id)?.name ?? (count === 1 ? 'One string' : `${count} strings`));
    if (!lesson) say(this.note, 'Flick a string to play it.');
    else if (lesson.isPlaying) say(this.note, 'Listen, and watch which string moves.');
    else if (lesson.isLearnt && !lesson.done) say(this.note, 'You played it all. Once more?');
    else say(this.note, `Pluck the string with the rings. ${lesson.done} of ${lesson.song.melody.length}`);
  }

  private show() {
    const { lesson, voice, scale } = this.concert;
    this.voice.value = voice.id;
    this.scale.value = scale.id;
    this.listen.hidden = !lesson;
    say(this.listen, lesson?.isPlaying ? 'Stop' : 'Play it for me');
    this.tuning.value = this.current;
  }

  /** Fills the handbook when it is first opened. */
  private explain() {
    const lengths = find<HTMLSelectElement>('lengths-scale');
    if (!lengths.options.length) {
      lengths.append(...SCALES.map(({ id, name }) => new Option(name, id)));
      lengths.addEventListener('change', () => this.measure(SCALES[lengths.selectedIndex]!));
      find('songs').append(...SONGS.map((song) => this.score(song)));
    }
    lengths.value = this.concert.scale.id;
    this.measure(this.concert.scale);
  }

  /** One bar per note, as long as its string next to the others. */
  private measure({ notes }: Scale) {
    const ruler = new Ruler(notes);
    const rows = notes.toReversed().map((note) => {
      const row = element('div', '', 'length');
      const bar = element('i');
      bar.style.width = `${(ruler.lengthOf(note) / ruler.longest) * 100}%`;
      bar.style.background = css(note);
      // A part of the picture's width is something one can see on the screen.
      row.append(element('b', nameOf(note)), bar, element('span', `${Math.round((ruler.lengthOf(note) / (16 / 9)) * 100)}%`));
      return row;
    });
    find('lengths').replaceChildren(element('p', 'How much of the picture’s width the string takes, for a wide camera picture.'), ...rows);
  }

  private score(song: Song) {
    const box = element('details');
    const start = element('button', 'Put up the strings');
    start.type = 'button';
    start.addEventListener('click', () => {
      this.handbook.close();
      this.put(song.id);
    });
    const notes = element('p', '', 'melody');
    notes.append(
      ...song.melody.map((note, i) => {
        const chip = element('span', nameOf(note));
        chip.style.background = css(note, 0.32);
        chip.style.flexGrow = String(song.beats[i]);
        return chip;
      }),
    );
    box.append(element('summary', `${song.name}, ${song.left.length + song.right.length} strings`), notes, start);
    return box;
  }
}

