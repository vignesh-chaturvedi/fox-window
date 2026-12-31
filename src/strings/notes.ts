/**
 * Notes are numbered the way electronic instruments do it: 69 is the A that
 * orchestras tune to, and every step up is one key further on a piano.
 */
const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'] as const;

/** 76 is E5: the letter, and which octave it is in. */
export const nameOf = (note: number) => `${NAMES[note % 12]}${Math.floor(note / 12) - 1}`;

/** Understands `E5`, `D#5` and `D♯5`. */
export const noteOf = (name: string): number => {
  const [, letter = '', sharp, octave] = /^([A-G])([#♯]?)(\d)$/.exec(name) ?? [];
  const at = NAMES.indexOf(letter as (typeof NAMES)[number]);
  if (at < 0) throw new Error(`${name} is not a note`);
  return at + (sharp ? 1 : 0) + (Number(octave) + 1) * 12;
};

export const notesOf = (names: string) => names.trim().split(/\s+/).map(noteOf);

/** How often the string swings in a second. */
export const pitchOf = (note: number) => 440 * 2 ** ((note - 69) / 12);

export interface Scale {
  id: string;
  name: string;
  /** Every note a string can have, from low to high. */
  notes: readonly number[];
}

/**
 * Which notes there are to choose from. The first one leaves out the two notes
 * of a major scale that can clash, so whatever is played on it sounds right.
 */
export const SCALES: readonly Scale[] = [
  { id: 'five', name: 'Five notes that always fit', notes: notesOf('C4 D4 E4 G4 A4 C5 D5 E5 G5 A5 C6 D6 E6') },
  { id: 'major', name: 'Major, bright', notes: notesOf('C4 D4 E4 F4 G4 A4 B4 C5 D5 E5 F5 G5 A5 B5 C6') },
  { id: 'minor', name: 'Minor, dark', notes: notesOf('A3 B3 C4 D4 E4 F4 G4 A4 B4 C5 D5 E5 F5 G5 A5') },
  { id: 'japan', name: 'Japanese', notes: notesOf('E4 F4 A4 B4 C5 E5 F5 A5 B5 C6 E6') },
  { id: 'every', name: 'All twelve notes', notes: notesOf('G4 G#4 A4 A#4 B4 C5 C#5 D5 D#5 E5 F5 F#5 G5 G#5 A5 A#5 B5 C6 C#6 D6 D#6 E6') },
];

/** Lengths are in picture heights. */
const SHORTEST = 0.13;
const LONGEST = 0.66;
/** How far past the middle between two notes a string must go before it changes. */
const STICK = 0.12;

/**
 * Turns the length of a string into a note. As on a harp, long is low and short
 * is high. Every note gets the same share of the length, because hands cannot
 * aim any better at a short string than at a long one.
 */
export class Ruler {
  readonly shortest: number;
  readonly longest: number;

  /** An upright picture is narrower, so its strings are shorter. */
  constructor(
    readonly notes: readonly number[],
    aspect = 16 / 9,
  ) {
    const room = Math.min(1, aspect / 1.2);
    this.shortest = SHORTEST * room;
    this.longest = LONGEST * room;
  }

  /** How much longer a string is for the next lower note. */
  get step() {
    return (this.longest - this.shortest) / (this.notes.length - 1);
  }

  /** `before` is the note it had, which it keeps until the change is clear. */
  at(length: number, before?: number): number {
    const { notes } = this;
    const place = (this.longest - length) / this.step;
    const had = before === undefined ? -1 : notes.indexOf(before);
    if (had >= 0 && Math.abs(place - had) < 0.5 + STICK) return before!;
    return notes[Math.max(0, Math.min(notes.length - 1, Math.round(place)))]!;
  }

  /** The length to aim for. Notes that are not on the ruler lie between the others. */
  lengthOf(note: number): number {
    const { notes } = this;
    const above = notes.findIndex((n) => n >= note);
    if (above < 0) return this.shortest;
    if (above === 0) return this.longest;
    const [low, high] = [notes[above - 1]!, notes[above]!];
    return this.longest - (above - 1 + (note - low) / (high - low)) * this.step;
  }
}
