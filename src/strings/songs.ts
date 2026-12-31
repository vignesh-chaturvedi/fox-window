import { notesOf } from './notes';

/** Strings to put up: on the left and right, each from top to bottom. */
export interface Tuning {
  id: string;
  name: string;
  left: readonly number[];
  right: readonly number[];
}

export interface Song extends Tuning {
  /** What to pluck, in order. */
  melody: readonly number[];
  /** How many beats each note lasts. */
  beats: readonly number[];
  /** Beats a minute, when the page plays it. */
  tempo: number;
}

const byHeight = (notes: readonly number[]) => [...new Set(notes)].toSorted((a, b) => b - a);

/**
 * `E5 D5:2 C5:.5` is a note of one beat, one of two and one of a half. Low notes
 * go to the left hand and high ones to the right, higher ones further up.
 */
const song = (id: string, name: string, tempo: number, text: string): Song => {
  const parts = text.trim().split(/\s+/).filter((part) => part !== '|').map((part) => part.split(':') as [string, string?]);
  const melody = parts.map(([note]) => notesOf(note)[0]!);
  const strings = byHeight(melody);
  const half = Math.floor(strings.length / 2);
  return { id, name, tempo, melody, beats: parts.map(([, beats = '1']) => Number(beats)), left: strings.slice(half), right: strings.slice(0, half) };
};

/** Every melody here is so old that it belongs to everybody. */
export const SONGS: readonly Song[] = [
  song('twinkle', 'Twinkle, Twinkle, Little Star', 104, `
    C5 C5 G5 G5 A5 A5 G5:2 | F5 F5 E5 E5 D5 D5 C5:2 | G5 G5 F5 F5 E5 E5 D5:2 | G5 G5 F5 F5 E5 E5 D5:2 |
    C5 C5 G5 G5 A5 A5 G5:2 | F5 F5 E5 E5 D5 D5 C5:2`),
  song('joy', 'Ode to Joy', 116, `
    E5 E5 F5 G5 | G5 F5 E5 D5 | C5 C5 D5 E5 | E5:1.5 D5:.5 D5:2 |
    E5 E5 F5 G5 | G5 F5 E5 D5 | C5 C5 D5 E5 | D5:1.5 C5:.5 C5:2`),
  song('elise', 'Für Elise', 66, `
    E6:.25 D#6:.25 | E6:.25 D#6:.25 E6:.25 B5:.25 D6:.25 C6:.25 | A5:.75 C5:.25 E5:.25 A5:.25 | B5:.75 E5:.25 G#5:.25 B5:.25 | C6:.75 E5:.25 E6:.25 D#6:.25 |
    E6:.25 D#6:.25 E6:.25 B5:.25 D6:.25 C6:.25 | A5:.75 C5:.25 E5:.25 A5:.25 | B5:.75 E5:.25 C6:.25 B5:.25 | A5:1.5`),
  song('birthday', 'Happy Birthday', 100, `
    G4:.75 G4:.25 | A4 G4 C5 | B4:2 G4:.75 G4:.25 | A4 G4 D5 | C5:2 G4:.75 G4:.25 | G5 E5 C5 | B4 A4 F5:.75 F5:.25 | E5 C5 D5 | C5:2`),
  song('korobeiniki', 'Korobeiniki', 138, `
    E5 B4:.5 C5:.5 D5 C5:.5 B4:.5 | A4 A4:.5 C5:.5 E5 D5:.5 C5:.5 | B4:1.5 C5:.5 D5 E5 | C5 A4 A4:2 |
    D5:1.5 F5:.5 A5 G5:.5 F5:.5 | E5:1.5 C5:.5 E5 D5:.5 C5:.5 | B4 B4:.5 C5:.5 D5 E5 | C5 A4 A4:2`),
  song('jingle', 'Jingle Bells', 168, `
    E5 E5 E5:2 | E5 E5 E5:2 | E5 G5 C5:1.5 D5:.5 | E5:4 | F5 F5 F5:1.5 F5:.5 | F5 E5 E5 E5:.5 E5:.5 | E5 D5 D5 E5 | D5:2 G5:2 |
    E5 E5 E5:2 | E5 E5 E5:2 | E5 G5 C5:1.5 D5:.5 | E5:4 | F5 F5 F5:1.5 F5:.5 | F5 E5 E5 E5:.5 E5:.5 | G5 G5 F5 D5 | C5:4`),
  song('syne', 'Auld Lang Syne', 92, `
    C5 | F5:1.5 F5:.5 F5 A5 | G5:1.5 F5:.5 G5 A5 | F5:1.5 F5:.5 A5 C6 | D6:3 D6 | C6:1.5 A5:.5 A5 F5 | G5:1.5 F5:.5 G5 A5 | F5:1.5 D5:.5 D5 C5 | F5:3`),
];

/** Strings that sound good together, to play whatever you like. */
export const TUNINGS: readonly Tuning[] = [
  { id: 'dark', name: 'Dark piano, eight strings', left: notesOf('E6 D#6 C#6 A5'), right: notesOf('E5 D#5 C#5 G#5') },
  { id: 'harp', name: 'Five notes, ten strings', left: notesOf('C6 A5 G5 E5 D5'), right: notesOf('E6 D6 C6 A5 G5') },
  { id: 'temple', name: 'Temple garden, eight strings', left: notesOf('C6 B5 A5 F5'), right: notesOf('E6 C6 B5 E5') },
];
