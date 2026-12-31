export interface Pluck {
  /** Swings a second. */
  pitch: number;
  /** Seconds until it is a thousand times quieter. */
  fade: number;
  /** How much of the highs each swing takes away, from 0 to 0.5. */
  damp: number;
  /** Where it is plucked: 0.5 is the middle, 0.1 close to the end, which sounds thinner. */
  spot: number;
  /** How hard the plectrum is, from 0, a fingertip, to 1, ivory. */
  edge: number;
}

/** Random numbers that are the same every time, so that a note is too. */
export const dice = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Share of noise in the pluck: the scrape of a fingertip. */
const SCRAPE = 0.16;

/**
 * A plucked string, worked out sample by sample (Karplus and Strong 1983, with
 * the additions of Jaffe and Smith 1983). A wave runs round a loop that is as
 * long as one swing of the string. Every trip takes a little away, highs first,
 * which is just what happens on a real string.
 */
export const plucked = (rate: number, seconds: number, { pitch, fade, damp, spot, edge }: Pluck): Float32Array<ArrayBuffer> => {
  const out = new Float32Array(Math.ceil(rate * seconds));
  const turn = (2 * Math.PI * pitch) / rate;
  // The filter in the loop holds the wave up a little. That counts as length.
  const held = Math.atan2(damp * Math.sin(turn), 1 - damp + damp * Math.cos(turn)) / turn;
  const kept = Math.hypot(1 - damp + damp * Math.cos(turn), damp * Math.sin(turn));
  const gain = Math.min(0.99999, 10 ** (-3 / (pitch * fade)) / kept);
  const whole = rate / pitch - held;
  const size = Math.floor(whole - 0.3);
  // What is left is less than a sample, and a second filter makes up for it.
  const rest = whole - size;
  const tune = Math.sin(((1 - rest) * turn) / 2) / Math.sin(((1 + rest) * turn) / 2);

  const random = dice(Math.round(pitch * 100));
  const loop = new Float32Array(size);
  const soft = Math.exp((-2 * Math.PI * (700 + 9000 * edge * edge)) / rate);
  // A finger pulls the string into a corner. Let go, that corner runs along it
  // as a pulse, which is wider the nearer to the middle it was plucked. Noise
  // instead of a pulse would give every note another tone.
  const pulse = Float32Array.from(loop, (_, i) => (i < spot * size ? 1 : 0) + SCRAPE * (random() * 2 - 1));
  // Twice round, because the loop has no beginning.
  let last = 0;
  for (let i = 0; i < size * 2; i++) loop[i % size] = last = pulse[i % size]! * (1 - soft) + last * soft;
  const middle = loop.reduce((sum, v) => sum + v, 0) / size;
  for (let i = 0; i < size; i++) loop[i]! -= middle;

  let [at, before, tuned, input] = [0, 0, 0, 0];
  for (let i = 0; i < out.length; i++) {
    const now = loop[at]!;
    out[i] = now;
    const damped = gain * ((1 - damp) * now + damp * before);
    before = now;
    tuned = tune * (damped - tuned) + input;
    input = damped;
    loop[at] = tuned;
    at = at + 1 === size ? 0 : at + 1;
  }
  return out;
};
