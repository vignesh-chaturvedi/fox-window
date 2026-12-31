import { pitchOf } from '../strings/notes';
import { dice } from './plucked';
import { VOICES, type Voice } from './voices';

export interface Hit {
  /** From 0, barely touched, to 1. */
  strength: number;
  /** -1 is the left ear, 1 the right one. */
  side: number;
  /** Seconds from now. */
  after?: number;
}

interface Ringing {
  source: AudioBufferSourceNode;
  level: GainNode;
  note: number;
  since: number;
}

/** A string plucked this recently slides to its new note. Later it is plucked again. */
const SLIDE = 0.45;
/** Seconds without anything to play after which the sound rests, to save power. */
const REST = 8;

/** Seconds that a hall goes on for after the music stops. */
const HALL = 2.2;

/** The echo of a wooden hall: thousands of reflections that get softer and duller. */
const hall = (context: BaseAudioContext) => {
  const { sampleRate: rate } = context;
  const echo = context.createBuffer(2, Math.ceil(rate * HALL), rate);
  for (const ear of [0, 1]) {
    const wave = echo.getChannelData(ear);
    const random = dice(77 + ear * 1000);
    let dull = 0;
    for (let i = Math.floor(rate * 0.012); i < wave.length; i++) {
      const t = i / rate;
      dull += (0.12 + 0.55 * Math.exp(-t * 3.2)) * (random() * 2 - 1 - dull);
      wave[i] = dull * 10 ** ((-3 * t) / HALL) * Math.min(1, t / 0.03);
    }
    // The first few come back from the nearest walls one by one.
    for (const [ms, level] of [[13, 0.7], [19, -0.55], [27, 0.5], [38, -0.4], [53, 0.3]] as const) wave[Math.floor((rate * (ms + ear * 2.3)) / 1000)]! += level;
  }
  return echo;
};

/** Plays the strings. Browsers only allow sound after a click, so it starts asleep. */
export class Band {
  private context: AudioContext | null = null;
  /** Where every string goes in, and what is heard in the end. */
  private mix: GainNode | null = null;
  private out: GainNode | null = null;
  private tap: MediaStreamAudioDestinationNode | null = null;
  private needed = 0;
  private rests = false;
  private readonly ringing = new Map<number, Ringing>();
  private readonly notes = new Map<string, AudioBuffer>();
  private chosen: Voice = VOICES[0]!;

  get voice() {
    return this.chosen;
  }
  set voice(voice: Voice) {
    this.chosen = voice;
  }

  /** Call from a click or a key press. */
  wake() {
    // Without this an iPhone stays silent when its switch is on silent.
    const { audioSession } = navigator as Navigator & { audioSession?: { type: string } };
    if (audioSession) audioSession.type = 'playback';
    if (!this.context) {
      try {
        this.build(new AudioContext({ latencyHint: 'interactive' }));
      } catch (error) {
        console.warn('This browser cannot play sound.', error);
        return;
      }
    }
    this.needed = performance.now() / 1000;
    this.rests = false;
    if (this.context!.state !== 'running') void this.context!.resume();
  }

  /** What is being played, for a recording. */
  get stream(): MediaStream | null {
    const { context, out } = this;
    if (!context || !out) return null;
    if (!this.tap) out.connect((this.tap = context.createMediaStreamDestination()));
    return this.tap.stream;
  }

  /** Works out these notes one after the other, so that the first pluck is on time. */
  async prepare(notes: Iterable<number>) {
    for (const note of notes) {
      if (!this.context || this.notes.has(this.key(note))) continue;
      this.wave(note);
      await new Promise((resolve) => setTimeout(resolve));
    }
  }

  /** Plucks a string. A string that was still ringing starts over, as real ones do. */
  pluck(string: number, note: number, { strength, side, after = 0 }: Hit) {
    const { context, mix } = this;
    if (!context || !mix) return;
    const at = context.currentTime + after;
    this.hush(string, at);
    const source = new AudioBufferSourceNode(context, { buffer: this.wave(note) });
    const level = new GainNode(context, { gain: 0.25 + 0.75 * strength });
    // Soft plucks are not only quieter but also rounder.
    const tone = new BiquadFilterNode(context, { type: 'lowpass', Q: 0.4, frequency: Math.min(context.sampleRate / 2.2, pitchOf(note) * (1.6 + 14 * strength ** 1.5)) });
    const place = new StereoPannerNode(context, { pan: Math.max(-1, Math.min(1, side * 0.7)) });
    if (this.chosen.bend) {
      const sharp = 2 ** ((this.chosen.bend * strength) / 1200);
      source.playbackRate.setValueAtTime(sharp, at);
      source.playbackRate.exponentialRampToValueAtTime(1, at + 0.09);
    }
    source.connect(tone).connect(level).connect(place).connect(mix);
    source.start(at);
    const ringing = { source, level, note, since: at };
    this.ringing.set(string, ringing);
    source.onended = () => {
      place.disconnect();
      if (this.ringing.get(string) === ringing) this.ringing.delete(string);
    };
  }

  /** Gives a string another note: it slides there like under a finger, or sounds softly if it was still. */
  tune(string: number, note: number, hit: Hit) {
    const { context } = this;
    const ringing = this.ringing.get(string);
    if (!context) return;
    if (!ringing || context.currentTime - ringing.since > SLIDE) return this.pluck(string, note, hit);
    const speed = ringing.source.playbackRate;
    speed.cancelScheduledValues(context.currentTime);
    speed.setTargetAtTime(pitchOf(note) / pitchOf(ringing.note), context.currentTime, 0.02);
  }

  /** Call once per drawn picture: is there anything that could be played? */
  attend(isNeeded: boolean) {
    const { context } = this;
    if (!context) return;
    const now = performance.now() / 1000;
    if (isNeeded) {
      this.needed = now;
      if (context.state === 'suspended' && this.rests) {
        this.rests = false;
        void context.resume();
      }
    } else if (!this.rests && context.state === 'running' && now - this.needed > REST) {
      this.rests = true;
      void context.suspend();
    }
  }

  /** Stops a string, softly enough not to click. */
  hush(string: number, at = this.context?.currentTime ?? 0) {
    const ringing = this.ringing.get(string);
    if (!ringing) return;
    ringing.level.gain.setTargetAtTime(0, at, 0.008);
    ringing.source.stop(at + 0.06);
    this.ringing.delete(string);
  }

  private key(note: number) {
    return `${this.chosen.id} ${note}`;
  }

  private wave(note: number): AudioBuffer {
    const context = this.context!;
    let buffer = this.notes.get(this.key(note));
    if (!buffer) {
      const samples = this.chosen.make(context.sampleRate, pitchOf(note));
      buffer = new AudioBuffer({ length: samples.length, sampleRate: context.sampleRate });
      buffer.copyToChannel(samples, 0);
      this.notes.set(this.key(note), buffer);
    }
    return buffer;
  }

  private build(context: AudioContext) {
    this.context = context;
    const mix = new GainNode(context, { gain: 1 });
    this.out = new GainNode(context, { gain: 1.15 });
    // Many strings at once must not get louder than speakers can take.
    const limit = new DynamicsCompressorNode(context, { threshold: -10, knee: 8, ratio: 9, attack: 0.002, release: 0.14 });
    const echo = new ConvolverNode(context, { buffer: hall(context) });
    const wet = new GainNode(context, { gain: 0.3 });
    mix.connect(limit);
    mix.connect(echo).connect(wet).connect(limit);
    limit.connect(this.out).connect(context.destination);
    this.mix = mix;
  }
}
