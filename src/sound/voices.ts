import { dice, plucked } from './plucked';

export interface Voice {
  id: string;
  name: string;
  /** Works out one note. It starts at once and fades away. */
  make(rate: number, pitch: number): Float32Array<ArrayBuffer>;
  /** How many hundredths of a semitone sharp it starts, when a hard pluck stretches the string. */
  bend: number;
}

/** Every voice is about as loud as the others, whatever is in it. */
const LOUDNESS = 0.16;

const finish = (wave: Float32Array<ArrayBuffer>, rate: number) => {
  const start = wave.subarray(0, Math.floor(rate * 0.25));
  const power = Math.sqrt(start.reduce((sum, v) => sum + v * v, 0) / start.length) || 1;
  const gain = Math.min(LOUDNESS / power, 0.98 / wave.reduce((most, v) => Math.max(most, Math.abs(v)), 1e-6));
  const end = Math.floor(rate * 0.05);
  for (let i = 0; i < wave.length; i++) wave[i]! *= gain * Math.min(1, (wave.length - i) / end);
  return wave;
};

/** High notes die away sooner, as on every string instrument. */
const fades = (pitch: number, atMiddleC: number, slope: number) => atMiddleC * (261.6 / pitch) ** slope;

interface Partial {
  /** Times the pitch. */
  ratio: number;
  level: number;
  /** Seconds until it is a thousand times quieter. */
  fade: number;
}

/**
 * Adds up plain tones. A piano has several wires for each note, and they never
 * agree completely: `spread` is the hertz between them, and makes it shimmer.
 */
const added = (rate: number, seconds: number, pitch: number, partials: readonly Partial[], spread = 0, rise = 0.002) => {
  const wave = new Float32Array(Math.ceil(rate * seconds));
  const random = dice(Math.round(pitch * 7));
  const wires = spread ? [[0, 1], [spread, 0.3]] : [[0, 1]];
  for (const { ratio, level, fade } of partials) {
    // From here on it is too quiet to be heard.
    const steps = Math.min(wave.length, Math.ceil((rate * fade * Math.max(0, 66 + 20 * Math.log10(level))) / 60));
    for (const [off = 0, share = 1] of wires) {
      const turn = (2 * Math.PI * (pitch + off) * ratio) / rate;
      if (turn > 2.6) continue;
      const loss = 10 ** (-3 / (fade * rate));
      const c = Math.cos(turn) * loss;
      const s = Math.sin(turn) * loss;
      const start = random() * 0.7;
      let x = level * share * Math.sin(start);
      let y = level * share * Math.cos(start);
      for (let i = 0; i < steps; i++) {
        wave[i]! += x;
        const next = x * c + y * s;
        y = y * c - x * s;
        x = next;
      }
    }
  }
  const ramp = Math.ceil(rate * rise);
  for (let i = 0; i < ramp; i++) wave[i]! *= 0.5 - 0.5 * Math.cos((Math.PI * i) / ramp);
  return wave;
};

/**
 * How strong the overtones of a grand piano are, in decibels, around E5 and
 * around E6. Measured, not guessed. High up there is little but the note itself.
 */
const PIANO = {
  low: [0, -2, -5, -10, -4, -30, -34, -38, -42, -46],
  high: [0, -18, -28, -36, -44, -52, -58, -64, -68, -72],
};

const piano = (rate: number, pitch: number) => {
  const height = Math.max(0, Math.min(1, Math.log2(pitch / 622) / Math.log2(1318 / 622)));
  // Thick wires are stiff, and that pushes their overtones up.
  const stiff = 0.0011 * (pitch / 660) ** 1.6;
  const partials = PIANO.low.map((low, i): Partial => {
    const n = i + 1;
    const level = 10 ** ((low + (PIANO.high[i]! - low) * height) / 20);
    return { ratio: n * Math.sqrt((1 + stiff * n * n) / (1 + stiff)), level, fade: fades(pitch, 17, 1.2) / (1 + 0.62 * i) };
  });
  // The first moment is louder than what follows, because the wires still move together.
  const quick = partials.map((p) => ({ ...p, level: p.level * 0.55, fade: p.fade * 0.16 }));
  const wave = added(rate, Math.min(6, fades(pitch, 12, 1.05)), pitch, [...partials, ...quick], 0.7, 0.0025);
  // The hammer: a short, dull knock.
  const random = dice(Math.round(pitch));
  let knock = 0;
  for (let i = 0; i < rate * 0.05; i++) {
    knock += 0.09 * (random() * 2 - 1 - knock);
    wave[i]! += knock * 1.1 * Math.exp(-i / (rate * 0.009));
  }
  return wave;
};

/** A wooden body answers best to a few pitches of its own. */
const body = (wave: Float32Array<ArrayBuffer>, rate: number, peaks: readonly (readonly [pitch: number, width: number, gain: number])[]) => {
  const dry = wave.slice();
  for (const [pitch, width, gain] of peaks) {
    const r = Math.exp((-Math.PI * width) / rate);
    const a = 2 * r * Math.cos((2 * Math.PI * pitch) / rate);
    let y1 = 0;
    let y2 = 0;
    for (let i = 0; i < wave.length; i++) {
      const y = (1 - r) * dry[i]! + a * y1 - r * r * y2;
      wave[i]! += gain * (y - y2);
      y2 = y1;
      y1 = y;
    }
  }
  return wave;
};

export const VOICES: readonly Voice[] = [
  { id: 'piano', name: 'Piano', bend: 0, make: (rate, pitch) => finish(piano(rate, pitch), rate) },
  {
    id: 'harp',
    name: 'Harp',
    bend: 4,
    make: (rate, pitch) => finish(plucked(rate, Math.min(5.5, fades(pitch, 8, 0.7)), { pitch, fade: fades(pitch, 8, 0.65), damp: 0.3, spot: 0.42, edge: 0.34 }), rate),
  },
  {
    id: 'koto',
    name: 'Koto',
    bend: 26,
    make: (rate, pitch) =>
      finish(body(plucked(rate, Math.min(4, fades(pitch, 4.6, 0.6)), { pitch, fade: fades(pitch, 4.6, 0.55), damp: 0.2, spot: 0.11, edge: 0.85 }), rate, [[520, 90, 1.6], [1180, 160, 0.9]]), rate),
  },
  {
    id: 'guitar',
    name: 'Guitar',
    bend: 9,
    make: (rate, pitch) =>
      finish(body(plucked(rate, Math.min(5, fades(pitch, 6.5, 0.7)), { pitch, fade: fades(pitch, 6.5, 0.65), damp: 0.25, spot: 0.19, edge: 0.6 }), rate, [[205, 45, 1.4], [410, 70, 1.3], [820, 140, 0.6]]), rate),
  },
  {
    id: 'box',
    name: 'Music box',
    bend: 0,
    make: (rate, pitch) =>
      finish(
        added(rate, 3, pitch, [
          { ratio: 1, level: 1, fade: fades(pitch, 4.2, 0.5) },
          { ratio: 2, level: 0.09, fade: 0.9 },
          // A tongue of steel, held at one end, swings in these odd steps.
          { ratio: 6.27, level: 0.2, fade: 0.28 },
          { ratio: 17.55, level: 0.06, fade: 0.05 },
        ], 0, 0.0008),
        rate,
      ),
  },
];
