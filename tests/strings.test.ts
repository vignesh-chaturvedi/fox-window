import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { harping, pinching } from '../src/demo/harpist';
import { FrameTracker, type FrameEvent } from '../src/gesture/frame-tracker';
import { distance, mix, type Point } from '../src/gesture/geometry';
import type { Hand } from '../src/gesture/hand';
import { arrange } from '../src/strings/arrange';
import { Lesson } from '../src/strings/lesson';
import { nameOf, noteOf, notesOf, pitchOf, Ruler, SCALES } from '../src/strings/notes';
import { share } from '../src/strings/share';
import { SONGS, TUNINGS, type Song } from '../src/strings/songs';
import { lengthOf, PLAY, Strings } from '../src/strings/strings';
import { framing } from './hands';

const FPS = 30;
const MIDDLE = 16 / 18;
const every = SCALES.find(({ id }) => id === 'every')!;
const all = [...SONGS, ...TUNINGS];

/** Hands, strings and window together, as in the app. */
class Room {
  readonly gesture = new FrameTracker();
  readonly strings = new Strings();
  readonly events: FrameEvent[] = [];
  readonly heard: string[] = [];
  readonly gone: string[] = [];
  time = 0;
  private holdsWindow = false;

  constructor() {
    this.strings.onPluck = ({ note }) => this.heard.push(nameOf(note));
    this.strings.onGone = ({ note }) => this.gone.push(nameOf(note));
  }

  /** `hands` gets the seconds since this step began. */
  play(seconds: number, hands: (t: number) => Hand[]) {
    const from = this.time;
    for (let i = 1; i <= Math.round(seconds * FPS); i++) {
      this.time = from + i / FPS;
      share(this.gesture, this.strings, hands(i / FPS), this.time, this.holdsWindow);
      const view = this.gesture.tick(this.time);
      this.holdsWindow = view.phase === 'open';
      if (view.event) this.events.push(view.event);
    }
    return this;
  }

  /** Pulls a string out between two hands, and lets go. */
  pull(from: number, to: number, y = 0.4) {
    const at = (half: number, open: number) => pinching({ x: MIDDLE - half / 2, y }, { x: MIDDLE + half / 2, y }, open, 'middle');
    // Hands come together, and the fingers close on the way.
    return this.play(0.4, (t) => at(0.6 + (from - 0.6) * (t / 0.4), 1 - t / 0.4))
      .play(0.2, () => at(from, 0))
      .play(0.8, (t) => at(from + (to - from) * Math.min(1, t / 0.6), 0))
      .play(0.3, (t) => at(to, Math.min(1, t / 0.15)))
      .play(0.6, () => []);
  }
}

describe('notes', () => {
  it('have the names and pitches of a piano', () => {
    expect(noteOf('A4')).toBe(69);
    expect(pitchOf(noteOf('A4'))).toBe(440);
    expect(pitchOf(noteOf('A5'))).toBe(880);
    for (let note = 48; note < 96; note++) expect(noteOf(nameOf(note))).toBe(note);
    expect(notesOf('D#5 D♯5')).toEqual([75, 75]);
    expect(() => noteOf('H2')).toThrow('H2 is not a note');
  });
});

describe('the ruler', () => {
  it.each(SCALES)('gives every note of "$name" a length of its own', ({ notes }) => {
    const ruler = new Ruler(notes);
    expect(notes.map((note) => ruler.at(ruler.lengthOf(note)))).toEqual(notes);
    expect(ruler.lengthOf(notes[0]!)).toBeCloseTo(ruler.longest, 9);
    expect(ruler.lengthOf(notes.at(-1)!)).toBeCloseTo(ruler.shortest, 9);
  });

  it('keeps a note until the hands clearly want another one', () => {
    const ruler = new Ruler(every.notes);
    const [low, high] = [every.notes[8]!, every.notes[9]!];
    const between = (ruler.lengthOf(low) + ruler.lengthOf(high)) / 2;
    expect(ruler.at(between - 0.05 * ruler.step, low)).toBe(low);
    expect(ruler.at(between + 0.05 * ruler.step, high)).toBe(high);
    expect(ruler.at(between - 0.2 * ruler.step, low)).toBe(high);
  });

  it('is shorter in an upright picture', () => {
    expect(new Ruler(every.notes, 9 / 16).longest).toBeLessThan(9 / 16);
  });

  it('is what the handbook says', () => {
    const rows = readFileSync(new URL('../docs/strings.md', import.meta.url), 'utf8').split('\n');
    const notes = [...new Set(SCALES.flatMap((scale) => scale.notes))].toSorted((a, b) => b - a);
    for (const note of notes) {
      const shares = SCALES.map((scale) => (scale.notes.includes(note) ? `${Math.round((new Ruler(scale.notes).lengthOf(note) / (16 / 9)) * 100)}%` : ''));
      expect(rows).toContain(`| ${[nameOf(note), ...shares].join(' | ')} |`);
    }
    for (const { name, left, right } of all) expect(rows).toContain(`| ${name} | ${left.map(nameOf).join(' ')} | ${right.map(nameOf).join(' ')} |`);
    for (const { melody } of SONGS) expect(rows).toContain(melody.map(nameOf).join(' '));
  });
});

describe('songs', () => {
  it.each(SONGS)('$name can be played on its strings', ({ melody, beats, left, right }) => {
    expect(beats).toHaveLength(melody.length);
    expect(Math.min(...beats)).toBeGreaterThan(0);
    expect(new Set([...left, ...right])).toEqual(new Set(melody));
  });

  it.each(all)('$name fits into every picture', ({ left, right }) => {
    expect(left.length + right.length).toBeLessThanOrEqual(PLAY.most);
    for (const aspect of [16 / 9, 4 / 3, 3 / 4, 9 / 16]) {
      const ruler = new Ruler(every.notes, aspect);
      for (const face of [null, { x: aspect * 0.4, y: 0.4 }, { x: aspect * 0.6, y: 0.5 }]) {
        const places = arrange({ left, right }, ruler, [0, 0, aspect, 1], face);
        expect(places.map(({ note }) => note).toSorted()).toEqual([...left, ...right].toSorted());
        for (const { a, b } of places) {
          expect(a.x).toBeLessThan(b.x);
          for (const { x, y } of [a, b]) expect(x > 0.02 && x < aspect - 0.02 && y > 0.05 && y < 0.97).toBe(true);
        }
      }
    }
  });
});

describe('pulling a string next to windows, with thumb and middle finger', () => {
  it('makes one whose length is its note, and it stays', () => {
    const { strings, events } = new Room().pull(0.2, 0.6);
    expect(strings.lines).toHaveLength(1);
    const [line] = strings.lines;
    expect(lengthOf(line!)).toBeCloseTo(0.6, 1);
    expect(line!.note).toBe(strings.ruler.at(lengthOf(line!)));
    expect(line!.ends.every(({ by }) => by === null)).toBe(true);
    // Open hands made a window, as always. It made way for the string.
    expect(events).toEqual(['opened', 'lost']);
  });

  it('gives a higher note the shorter it is', () => {
    const notes = [0.2, 0.32, 0.45, 0.6].map((long) => new Room().pull(0.18, long).strings.lines[0]!.note);
    expect(notes).toEqual(notes.toSorted((a, b) => b - a));
    expect(new Set(notes).size).toBe(4);
  });

  it('works while an effect fills the picture, which then stays', () => {
    const room = new Room();
    room.gesture.takeOver(true);
    for (const y of [0.3, 0.45, 0.6]) room.pull(0.14, 0.5, y);
    expect(room.strings.lines).toHaveLength(3);
    expect(room.events).toEqual(['takeover']);
  });

  it('does not open a window when the hands part', () => {
    const room = new Room().pull(0.14, 0.5, 0.3);
    room.events.length = 0;
    room.pull(0.14, 0.5, 0.5).play(1, () => framing(0.6));
    expect(room.strings.lines).toHaveLength(2);
    expect(room.events).toEqual([]);
  });

  it('is not confused by hands that point, with the thumb on a curled finger', () => {
    for (const isInvited of [false, true]) {
      const pointing = pinching({ x: 0.5, y: 0.4 }, { x: 1.2, y: 0.4 }, 0, 'middle');
      for (const { world } of pointing) {
        const { x, y, z } = world[9]!;
        // The tip of the middle finger is back at its knuckle.
        world[10] = { x: x + 0.035, y, z };
        world[11] = { x: x + 0.03, y, z: z + 0.03 };
        world[12] = { x: x + 0.008, y, z: z + 0.03 };
      }
      const room = new Room();
      room.strings.isInvited = isInvited;
      const { strings } = room.play(1, () => pointing);
      expect(strings.isPinching).toBe(false);
      expect(strings.lines).toHaveLength(0);
    }
  });

  it('needs both hands', () => {
    const { strings } = new Room().play(1, () => pinching({ x: 0.5, y: 0.4 }, { x: 1.2, y: 0.4 }, 0, 'middle').slice(0, 1));
    expect(strings.lines).toHaveLength(0);
    expect(strings.isPinching).toBe(true);
  });

  it('can be turned off', () => {
    const room = new Room();
    room.strings.canPull = false;
    expect(room.pull(0.2, 0.6).strings.lines).toHaveLength(0);
  });

  it('never happens to hands that make a window', () => {
    const room = new Room().play(1, () => framing(0.6)).play(0.5, () => framing(0.6, 0.04)).play(1, () => framing(0.6));
    expect(room.events).toEqual(['opened', 'closed', 'opened']);
    expect(room.strings.lines).toHaveLength(0);
  });
});

/** A room in which somebody has asked for strings. */
const invited = () => {
  const room = new Room();
  room.strings.isInvited = true;
  return room;
};
const AWAY = { x: 9, y: 0 };
/** The left hand alone, at one spot. Without anything else it pinches with the index finger. */
const one = (at: Point, open = 0): Hand[] => pinching(at, AWAY, open).slice(0, 1);
/** Moves the thumb this far away from the index finger, in palms. */
const loosen = (hands: Hand[], gap: number): Hand[] =>
  hands.map((hand) => {
    const points = [...hand.points];
    const index = points[8]!;
    const palm = distance(points[0]!, points[9]!);
    points[4] = { x: index.x, y: index.y + gap * palm };
    return { ...hand, points };
  });

/** Both hands, this far apart. */
const two = (apart: number, open = 0): Hand[] => pinching({ x: MIDDLE - apart / 2, y: 0.4 }, { x: MIDDLE + apart / 2, y: 0.4 }, open);
/** From one spot to another in half a second. */
const along = (from: number, to: number, t: number): Point => ({ x: from + (to - from) * Math.min(1, t / 0.5), y: 0.4 });

describe('when strings are wanted', () => {
  it('any pinch of both hands pulls one out', () => {
    const room = invited().play(0.3, () => two(0.2, 1)).play(0.3, () => two(0.2)).play(0.8, (t) => two(0.2 + 0.4 * Math.min(1, t / 0.6))).play(0.3, (t) => two(0.6, Math.min(1, t / 0.15)));
    expect(room.strings.lines).toHaveLength(1);
    expect(lengthOf(room.strings.lines[0]!)).toBeCloseTo(0.6, 1);
    // No window got in the way.
    expect(room.events).toEqual([]);
  });

  it('one hand is enough: pinch, move, let go', () => {
    const room = invited().play(0.3, () => one(along(0.5, 0.95, 0), 1)).play(0.3, () => one(along(0.5, 0.95, 0))).play(0.8, (t) => one(along(0.5, 0.95, t))).play(0.4, (t) => one(along(0.5, 0.95, 1), Math.min(1, t / 0.15)));
    expect(room.strings.lines).toHaveLength(1);
    const [line] = room.strings.lines;
    expect(lengthOf(line!)).toBeCloseTo(0.45, 1);
    expect(line!.note).toBe(room.strings.ruler.at(lengthOf(line!)));
    expect(line!.ends.every(({ by }) => by === null)).toBe(true);
  });

  it('a second hand can still join in', () => {
    const room = invited().play(0.3, () => one({ x: 0.8, y: 0.4 })).play(0.6, (t) => one(along(0.8, 0.5, t))).play(0.4, () => pinching({ x: 0.5, y: 0.4 }, { x: 1, y: 0.4 }));
    expect(room.strings.lines).toHaveLength(1);
    expect(room.strings.lines[0]!.ends.map(({ by }) => by).toSorted()).toEqual([0, 1]);
    expect(lengthOf(room.strings.lines[0]!)).toBeCloseTo(0.5, 1);
  });

  it('open hands that come together and part do not open a window by mistake', () => {
    const room = invited().play(0.5, () => two(0.2, 1)).play(0.4, () => two(0.2)).play(0.5, () => two(0.5)).play(0.4, () => two(0.5, 1));
    expect(room.events).toEqual([]);
    expect(room.strings.lines).toHaveLength(1);
  });

  it('half open hands that part do not open one either', () => {
    const room = invited().play(0.4, () => framing(0.32, 0.35)).play(0.8, (t) => framing(0.32 + 0.4 * Math.min(1, t), 0.35));
    expect(room.events).toEqual([]);
  });

  it('a pinch makes a window go', () => {
    const room = invited().play(0.4, () => framing(0.36)).play(0.6, () => framing(0.6));
    expect(room.events).toEqual(['opened']);
    room.play(0.3, () => two(0.5));
    expect(room.events).toEqual(['opened', 'lost']);
    expect(room.strings.lines).toHaveLength(1);
  });

  it('draws nothing when a hand moves on with its fingers half closed', () => {
    // Now and then they touch, as real ones do.
    const room = invited().play(0.3, () => loosen(one({ x: 0.5, y: 0.4 }), 0.9)).play(1, (t) => loosen(one({ x: 0.5 + 0.5 * t, y: 0.4 }), Math.round(t * FPS) % 4 ? 0.29 : 0.15));
    expect(room.strings.lines).toHaveLength(0);
  });

});

/** One end of a string is at `still`. The right hand moves the other one. */
const move = (room: Room, from: Point, to: Point) =>
  room
    .play(0.3, () => pinching(AWAY, from, 1).slice(1))
    .play(0.3, () => pinching(AWAY, from).slice(1))
    .play(0.7, (t) => pinching(AWAY, { x: from.x + (to.x - from.x) * Math.min(1, t / 0.5), y: from.y + (to.y - from.y) * Math.min(1, t / 0.5) }).slice(1))
    .play(0.3, (t) => pinching(AWAY, to, Math.min(1, t / 0.15)).slice(1))
    .play(0.5, () => []);

/** A room with a string in the middle of it. */
const up = () => {
  const room = new Room();
  return { room, line: room.strings.put({ x: 0.5, y: 0.4 }, { x: 0.9, y: 0.4 }, noteOf('C5')) };
};

/** How strong the first note is when an open hand passes the string in this many seconds. */
const strengthOf = (seconds: number) => {
  const { room } = up();
  const heard: number[] = [];
  room.strings.onPluck = (_, touch) => heard.push(touch.strength);
  room.play(0.6, (t) => pinching({ x: 0.7, y: 0.2 + 0.4 * Math.min(1, t / seconds) }, { x: 3, y: 0 }, 1).slice(0, 1));
  return heard[0]!;
};

describe('a string that is up', () => {
  it('gets another note when one end is moved', () => {
    const { room, line } = up();
    move(room, { x: 0.9, y: 0.4 }, { x: 1.1, y: 0.4 });
    expect(room.strings.lines).toHaveLength(1);
    expect(lengthOf(line)).toBeCloseTo(0.6, 1);
    expect(line.note).toBeLessThan(noteOf('C5'));
  });

  it('can be taken from half a palm away, and shows that it can', () => {
    const { room, line } = up();
    const near = { x: 0.98, y: 0.45 };
    const aim = (open: number) => {
      room.play(0.2, () => pinching(AWAY, near, open).slice(1));
      return room.strings.aimAt(line.ends[1]);
    };
    expect(aim(1)).toBe(0);
    expect(aim(0.3)).toBeGreaterThan(0.1);
    expect(room.strings.aimAt(line.ends[0])).toBe(0);
    move(room, near, { x: 1.15, y: 0.42 });
    expect(room.strings.lines).toHaveLength(1);
    expect(lengthOf(line)).toBeCloseTo(0.65, 1);
  });

  it('goes when its ends are pushed together', () => {
    const { room } = up();
    move(room, { x: 0.9, y: 0.4 }, { x: 0.53, y: 0.4 });
    expect(room.strings.lines).toHaveLength(0);
    expect(room.gone).toHaveLength(1);
  });

  it('rings once for a flick, although the finger comes back', () => {
    const { room, line } = up();
    const cue = { time: 1, at: { x: 0.6, y: 0.4 } };
    // The thumb is above the string already.
    room.play(0.6, (t) => harping([cue], [], t + 0.85).slice(0, 1));
    expect(room.heard).toEqual(['C5']);
    expect(line.swing).not.toBeNull();
  });

  it('rings louder for a faster hand', () => {
    expect(strengthOf(0.12)).toBeGreaterThan(strengthOf(0.35) + 0.1);
  });

  it('stays silent when a hand moves over it slowly', () => {
    const { room } = up();
    room.play(2.5, (t) => pinching({ x: 0.7, y: 0.2 + 0.4 * (t / 2.5) }, { x: 3, y: 0 }, 1).slice(0, 1));
    expect(room.heard).toEqual([]);
  });

  it('stays silent when a finger runs along it', () => {
    const { room } = up();
    for (let i = 1; i < 10; i++) room.strings.drag({ x: 0.5 + 0.04 * (i - 1), y: 0.395 + 0.001 * i }, { x: 0.5 + 0.04 * i, y: 0.396 + 0.001 * i }, i / 60, 1 / 60);
    expect(room.heard).toEqual([]);
  });

  it('can be strummed with closed fingers, which draws nothing', () => {
    const { room } = up();
    room.play(0.3, () => one({ x: 0.7, y: 0.25 })).play(0.3, (t) => one({ x: 0.7, y: 0.25 + 0.35 * Math.min(1, t / 0.12) })).play(0.6, (t) => one({ x: 0.7 + 0.2 * t, y: 0.6 }));
    expect(room.heard).toEqual(['C5']);
    expect(room.strings.lines).toHaveLength(1);
  });

  it('is left alone when two hands pinch to close a window', () => {
    const { room } = up();
    room.play(0.4, () => framing(0.36)).play(0.6, () => framing(0.6));
    expect(room.events).toEqual(['opened']);
    room.play(0.6, () => framing(0.6, 0.04));
    expect(room.events).toEqual(['opened', 'closed']);
    expect(room.strings.lines).toHaveLength(1);
  });

  it('can be stretched with a mouse, which also draws new ones', () => {
    const { room, line } = up();
    const { strings } = room;
    expect(strings.press({ x: 0.92, y: 0.41 }, true)).toBe(true);
    strings.drag({ x: 0.92, y: 0.41 }, { x: 1.1, y: 0.4 }, 0.1, 0.02);
    strings.lift(0.2);
    expect(lengthOf(line)).toBeCloseTo(0.6, 2);
    expect(strings.press({ x: 0.3, y: 0.7 }, true)).toBe(true);
    for (let i = 1; i <= 10; i++) strings.drag({ x: 0.3, y: 0.7 }, { x: 0.3 + 0.03 * i, y: 0.7 }, 0.3 + i / 50, 0.02);
    strings.lift(0.6);
    expect(strings.lines.map((one_) => lengthOf(one_).toFixed(2))).toEqual(['0.60', '0.30']);
    // A finger on a touch screen plays instead.
    expect(strings.press({ x: 0.3, y: 0.9 }, false)).toBe(false);
  });

  it('can be played with a mouse', () => {
    const { room } = up();
    for (let i = 1; i < 10; i++) room.strings.drag({ x: 0.7, y: 0.3 + 0.02 * (i - 1) }, { x: 0.7, y: 0.3 + 0.02 * i }, i / 60, 1 / 60);
    expect(room.heard).toEqual(['C5']);
  });

  it('sounds in the order in which a hand sweeps over several', () => {
    const room = new Room();
    ['C5', 'E5', 'G5', 'C6'].forEach((name, i) => room.strings.put({ x: 0.4, y: 0.3 + i * 0.03 }, { x: 0.9, y: 0.3 + i * 0.03 }, noteOf(name)));
    const after: number[] = [];
    room.strings.onPluck = ({ note }, touch) => void (room.heard.push(nameOf(note)), after.push(touch.after));
    for (let i = 1; i < 4; i++) room.strings.drag({ x: 0.7, y: 0.2 + 0.1 * (i - 1) }, { x: 0.7, y: 0.2 + 0.1 * i }, i / 30, 1 / 30);
    expect(room.heard).toEqual(['C5', 'E5', 'G5', 'C6']);
    expect(Math.min(...after)).toBe(0);
    expect(Math.max(...after)).toBeLessThan(1 / 30);
  });

  it('keeps windows shut until the hands have met', () => {
    const { room } = up();
    room.play(1.5, () => framing(0.6));
    expect(room.events).toEqual([]);
    expect(room.gesture.tick(room.time).isRefused).toBe(true);
    room.play(0.4, () => framing(0.36)).play(0.6, () => framing(0.6));
    expect(room.events).toEqual(['opened']);
  });

  it('is not joined by the line between two hands that hold a window shut', () => {
    const { room } = up();
    room.play(1, () => framing(0.6, 0.04));
    expect(room.gesture.tick(room.time).thread.strength).toBe(0);
  });

  it('leaves the effect alone that fills the picture, until the hands meet', () => {
    const { room } = up();
    room.gesture.takeOver(true);
    // Two hands far apart that each pinch have not met.
    room.play(2, () => framing(0.6, 0.04)).play(1, () => framing(0.6));
    expect(room.events).toEqual(['takeover']);
    room.play(0.6, () => framing(0.27));
    expect(room.events).toEqual(['takeover', 'closed']);
  });
});

it('makes way for a string when both hands start one', () => {
  const room = new Room().play(1, () => framing(0.6));
  expect(room.events).toEqual(['opened']);
  room.gesture.busy = 'both';
  room.gesture.update(framing(0.6), room.time + 1 / FPS);
  expect(room.gesture.tick(room.time + 1 / FPS)).toMatchObject({ phase: 'ready', event: 'lost' });
});

it('holds no more strings than hands can reach', () => {
  const { strings } = new Room();
  for (let i = 0; i < PLAY.most; i++) strings.put({ x: 0.3, y: 0.05 * i }, { x: 0.6, y: 0.05 * i }, 72);
  const room = new Room();
  room.strings.lines.push(...strings.lines);
  room.pull(0.2, 0.6, 0.8);
  expect(room.strings.lines).toHaveLength(PLAY.most);
});

const joy = SONGS.find(({ id }) => id === 'joy')!;
/** Puts up the strings of a song, ready to be learnt. */
const learn = (song: Song) => {
  const strings = new Strings();
  for (const { a, b, note } of arrange(song, strings.ruler, [0, 0, 16 / 9, 1])) strings.put(a, b, note);
  return { strings, song, lesson: new Lesson(song, strings) };
};

describe('a lesson', () => {
  it('waits for the right string', () => {
    const { strings, song, lesson } = learn(joy);
    const on = (name: string) => strings.lines.find(({ note }) => note === noteOf(name))!;
    expect(nameOf(lesson.next!.note)).toBe('E5');
    lesson.hear(on('C5'));
    expect(lesson.done).toBe(0);
    lesson.hear(on('E5'));
    expect(lesson.done).toBe(1);
    for (const note of song.melody.slice(1)) lesson.hear(on(nameOf(note)));
    expect(lesson).toMatchObject({ done: 0, isLearnt: true });
  });

  it('plays every note on time by itself, and then stops', () => {
    const { strings, song, lesson } = learn(joy);
    const heard: [number, number][] = [];
    let time = 0;
    let ended = 0;
    strings.onPluck = ({ note }) => heard.push([time, note]);
    lesson.onEnd = () => ended++;
    lesson.play(true);
    for (; time < 60; time += 1 / 60) lesson.tick(time);
    expect(heard.map(([, note]) => note)).toEqual(song.melody);
    heard.forEach(([at], i) => expect(at - lesson.times[i]!).toBeLessThan(0.02));
    expect(ended).toBe(1);
    expect(lesson.isPlaying).toBe(false);
  });
});

it('has the performer pluck every string on time', () => {
  const { strings, song, lesson } = learn(joy);
  const cues = lesson.times.map((time, i) => {
    const line = strings.lines.find(({ note }) => note === song.melody[i])!;
    return { time, at: mix(...line.ends, lesson.spotOf(line)) };
  });
  const sides = [cues.filter(({ at }) => at.x < MIDDLE), cues.filter(({ at }) => at.x >= MIDDLE)] as const;
  for (const { time, at } of cues) {
    const side = at.x < MIDDLE ? 0 : 1;
    const thumb = harping(...sides, time)[side]!.points[4]!;
    expect(distance(thumb, at)).toBeLessThan(0.04);
  }
});
