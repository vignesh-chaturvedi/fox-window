import { describe, expect, it } from 'vitest';
import { VOICES } from '../src/sound/voices';
import { noteOf, pitchOf, SCALES } from '../src/strings/notes';

const RATE = 48000;

/** How much of one pitch there is in a stretch of sound. */
const level = (wave: Float32Array, pitch: number, from: number, seconds: number) => {
  const start = Math.floor(from * RATE);
  const count = Math.floor(seconds * RATE);
  let [x, y] = [0, 0];
  for (let i = 0; i < count; i++) {
    const v = wave[start + i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / count));
    x += v * Math.cos((2 * Math.PI * pitch * i) / RATE);
    y += v * Math.sin((2 * Math.PI * pitch * i) / RATE);
  }
  return Math.hypot(x, y);
};

/** The pitch near `about` that is the strongest. */
const pitchIn = (wave: Float32Array, about: number) => {
  let [low, high] = [about * 0.985, about * 1.015];
  for (let i = 0; i < 24; i++) {
    const [a, b] = [low + (high - low) * 0.382, low + (high - low) * 0.618];
    if (level(wave, a, 0.08, 0.4) > level(wave, b, 0.08, 0.4)) high = b;
    else low = a;
  }
  return (low + high) / 2;
};

const NOTES = ['A3', 'D4', 'G♯4', 'C5', 'E5', 'A5', 'C♯6', 'E6'].map(noteOf);

describe.each(VOICES)('$name', ({ make }) => {
  it('is in tune', () => {
    for (const note of NOTES) {
      const pitch = pitchOf(note);
      const cents = 1200 * Math.log2(pitchIn(make(RATE, pitch), pitch) / pitch);
      expect(Math.abs(cents)).toBeLessThan(3);
    }
  });

  it('starts at once, fades away and is never too loud', () => {
    for (const note of NOTES) {
      const wave = make(RATE, pitchOf(note));
      const loud = (from: number, to: number) => Math.sqrt(wave.slice(from * RATE, to * RATE).reduce((sum, v) => sum + v * v, 0) / ((to - from) * RATE));
      expect(wave.every((v) => Math.abs(v) < 1)).toBe(true);
      expect(loud(0, 0.02)).toBeGreaterThan(0.05);
      expect(loud(1, 1.1)).toBeLessThan(loud(0, 0.1) * 0.5);
      expect(Math.abs(wave.at(-1)!)).toBeLessThan(1e-3);
    }
  });
});

/** Noise as a start once gave every note another tone. Some sounded twice as high as they were. */
it.each(VOICES)('$name sounds like the same instrument on every note', ({ make }) => {
  const { notes } = SCALES.find(({ id }) => id === 'every')!;
  const second = notes.map((note) => {
    const wave = make(RATE, pitchOf(note));
    return 20 * Math.log10(level(wave, 2 * pitchOf(note), 0.03, 0.12) / level(wave, pitchOf(note), 0.03, 0.12));
  });
  expect(Math.max(...second)).toBeLessThan(9);
  second.slice(1).forEach((v, i) => expect(Math.abs(v - second[i]!)).toBeLessThan(9));
});
