import { describe, expect, it } from 'vitest';
import type { EffectKind } from '../src/effects/effect';
import type { FrameView } from '../src/gesture/frame-tracker';
import { fileName } from '../src/show/capture';
import { Coach, type StringNews } from '../src/show/coach';
import { Director } from '../src/show/director';
import { Tempo } from '../src/show/tempo';

const effects = ['a', 'b', 'c'].map((id) => ({ id }) as EffectKind);
const open = { event: null, phase: 'open' } as const;
type Glimpse = Pick<FrameView, 'event' | 'phase'>;

describe('the tempo', () => {
  it('finds the beat in uneven taps', () => {
    const tempo = new Tempo();
    [0, 0.52, 0.99, 1.51, 2.0, 2.49].forEach((t) => tempo.tap(t));
    expect(tempo.bpm).toBeGreaterThan(118);
    expect(tempo.bpm).toBeLessThan(122);
    expect(tempo.at(3.5)).toBeCloseTo(2, 1);
  });

  it('needs three taps, and starts over after a pause', () => {
    const tempo = new Tempo();
    tempo.tap(0);
    tempo.tap(0.5);
    expect(tempo.bpm).toBe(0);
    tempo.tap(1);
    expect(tempo.bpm).toBeCloseTo(120, 5);
    [10, 11, 12].forEach((t) => tempo.tap(t));
    expect(tempo.bpm).toBeCloseTo(60, 5);
  });
});

describe('changing effects', () => {
  it('moves on when the hands meet, but not when one gets lost', () => {
    const director = new Director(effects, effects[0]!);
    director.watch({ event: 'lost', phase: 'searching' }, 1);
    expect(director.current.id).toBe('a');
    director.watch({ event: 'closed', phase: 'ready' }, 2);
    expect(director.current.id).toBe('b');
  });

  it('stays on one effect when asked to', () => {
    const director = new Director(effects, effects[0]!);
    director.changing = false;
    director.watch({ event: 'closed', phase: 'ready' }, 2);
    expect(director.current.id).toBe('a');
  });

  it('starts from the top after the last one', () => {
    const director = new Director(effects, effects[2]!);
    expect(director.next.id).toBe('a');
  });

  it('cuts once per beat, and only while the window is open', () => {
    const director = new Director(effects, effects[0]!);
    [0, 0.5, 1].forEach((t) => director.tempo.tap(t));
    director.onTheBeat = true;
    const seen: string[] = [];
    director.onChange = ({ id }) => seen.push(id);
    for (let t = 1; t < 3.05; t += 1 / 60) director.watch(open, t);
    expect(seen).toEqual(['b', 'c', 'a', 'b']);
    for (let t = 3.1; t < 5; t += 1 / 60) director.watch({ event: null, phase: 'ready' }, t);
    expect(seen).toHaveLength(4);
  });

  it('cannot follow a beat that was never tapped', () => {
    const director = new Director(effects, effects[0]!);
    director.onTheBeat = true;
    expect(director.onTheBeat).toBe(false);
  });
});

const run = (coach: Coach, view: Glimpse, hands: number, from: number, to: number) => {
  const said = new Set<string | null>();
  for (let t = from; t < to; t += 0.1) said.add(coach.watch(view, hands, t));
  return [...said];
};

describe('the coach', () => {
  it('waits before it says anything', () => {
    expect(run(new Coach(), { event: null, phase: 'searching' }, 0, 0, 1.8)).toEqual([null]);
  });

  it('asks for the hand that is missing', () => {
    const coach = new Coach();
    expect(run(coach, { event: null, phase: 'searching' }, 0, 0, 5).at(-1)).toMatch(/both hands/);
    expect(run(coach, { event: null, phase: 'searching' }, 1, 5, 9).at(-1)).toMatch(/other hand/);
    expect(run(coach, { event: null, phase: 'ready' }, 2, 9, 13).at(-1)).toMatch(/apart/);
  });

  it('suggests more light when hands stay invisible', () => {
    expect(run(new Coach(), { event: null, phase: 'searching' }, 0, 0, 12).at(-1)).toMatch(/light/);
  });

  it('teaches the next step once', () => {
    const coach = new Coach();
    coach.watch({ event: 'opened', phase: 'open' }, 2, 0);
    expect(run(coach, open, 2, 0.1, 6).some((text) => text?.includes('together'))).toBe(true);
    expect(run(coach, open, 2, 10, 20)).toEqual([null]);
    expect(run(coach, { event: null, phase: 'searching' }, 0, 20, 30)).toEqual([null]);
  });
});

describe('the coach, about strings', () => {
  const ready = { event: null, phase: 'ready' } as const;
  const say = (coach: Coach, news: Partial<StringNews>, from: number, to: number, view: Parameters<Coach['watch']>[0] = ready) => {
    let last: string | null = null;
    const strings = { isInvited: false, pinching: 0, up: 0, made: 0, plucked: 0, ...news };
    for (let t = from; t < to; t += 0.1) last = coach.watch(view, 2, t, strings);
    return last;
  };

  it('invites to play, once the window works', () => {
    const coach = new Coach();
    const quiet = { pinching: 0, up: 0, made: 0, plucked: 0 };
    coach.watch({ event: 'opened', phase: 'open' }, 2, 0);
    say(coach, quiet, 0.1, 9, open);
    coach.watch({ event: 'opened', phase: 'open' }, 2, 9);
    say(coach, quiet, 9.1, 12, open);
    expect(say(coach, quiet, 12, 14)).toMatch(/press Strings/);
    expect(say(coach, quiet, 14, 24)).toMatch(/Stretch/);
    expect(say(coach, quiet, 24, 25)).toMatch(/Stretch/);
  });

  it('teaches each step when it is needed', () => {
    const coach = new Coach();
    expect(say(coach, { pinching: 1, up: 0, made: 0, plucked: 0 }, 0, 2)).toMatch(/other hand/);
    expect(say(coach, { pinching: 2, up: 1, made: 0, plucked: 0 }, 2, 4)).toMatch(/Longer is lower/);
    expect(say(coach, { pinching: 0, up: 1, made: 1, plucked: 0 }, 9, 11)).toMatch(/Flick/);
    expect(say(coach, { pinching: 0, up: 1, made: 1, plucked: 1 }, 11, 13)).toBeNull();
  });

  it('says what to do once strings are wanted', () => {
    expect(say(new Coach(), { isInvited: true }, 0, 1)).toMatch(/Pinch in the air/);
    expect(say(new Coach(), { isInvited: true, pinching: 1, up: 1 }, 0, 1)).toMatch(/Longer is lower/);
  });

  it('explains the full picture to someone who plays', () => {
    expect(say(new Coach(), { pinching: 0, up: 5, made: 0, plucked: 0 }, 0, 3, { event: null, phase: 'full' })).toMatch(/Each string/);
  });

  it('names the other finger to those who pinch with the index finger', () => {
    const thread = { from: { x: 0, y: 0 }, to: { x: 1, y: 0 }, strength: 1 };
    expect(say(new Coach(), { pinching: 0, up: 0, made: 0, plucked: 0 }, 0, 1.6, { ...ready, thread })).toMatch(/middle finger/);
  });

  it('says how to open a window next to strings', () => {
    const strings = { pinching: 0, up: 2, made: 2, plucked: 9 };
    expect(say(new Coach(), strings, 0, 2, { ...ready, isRefused: true })).toMatch(/meet first/);
  });
});

it('names files after the moment they were made', () => {
  const moment = new Date(2026, 11, 31, 8, 5);
  expect(fileName('video/mp4', moment)).toBe('fox-window-2026-12-31-0805.mp4');
  expect(fileName('video/webm', moment)).toBe('fox-window-2026-12-31-0805.webm');
  expect(fileName('image/jpeg', moment)).toBe('fox-window-2026-12-31-0805.jpg');
});
