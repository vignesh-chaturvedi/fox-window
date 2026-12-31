import { describe, expect, it } from 'vitest';
import { FrameTracker, type FrameEvent, type FrameView } from '../src/gesture/frame-tracker';
import { contains, distance, isSimple } from '../src/gesture/geometry';
import type { Hand } from '../src/gesture/hand';
import { OneEuro } from '../src/gesture/one-euro';
import { ell, fist, framing, makeHand } from './hands';

const FPS = 30;
const repeat = <T>(count: number, make: (i: number) => T) => Array.from({ length: count }, (_, i) => make(i));

/** Feeds frames at camera speed and collects what happened. */
const play = (tracker: FrameTracker, frames: Hand[][], start = 0) => {
  const events: FrameEvent[] = [];
  const views: FrameView[] = [];
  frames.forEach((hands, i) => {
    tracker.update(hands, start + i / FPS);
    const view = tracker.tick(start + i / FPS);
    views.push(view);
    if (view.event) events.push(view.event);
  });
  return { events, views, view: views.at(-1)! };
};

describe('the outline of the window', () => {
  it('never crosses itself, whichever way each hand is turned', () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 500; i++) {
      const left = makeHand({ x: 0.3 + random() * 0.3, y: 0.2 + random() * 0.6 }, random() * 6.3, 0.4 + random(), 'left');
      const right = makeHand({ x: 1.1 + random() * 0.3, y: 0.2 + random() * 0.6 }, random() * 6.3, -0.4 - random(), 'right');
      const { views } = play(new FrameTracker(), repeat(12, () => [left, right]));
      for (const view of views) expect(isSimple(view.corners)).toBe(true);
    }
  });

  it('covers the space between the hands', () => {
    const { view } = play(new FrameTracker(), repeat(20, () => framing(0.6)));
    expect(view.phase).toBe('open');
    expect(view.openness).toBe(1);
    expect(contains(view.corners, { x: 0.89, y: 0.5 })).toBe(true);
  });

  it('reads two L shapes as a rectangle, like a film director', () => {
    const hands = [ell({ x: 0.5, y: 0.75 }, 1, -1, 'left'), ell({ x: 1.2, y: 0.25 }, -1, 1, 'right')];
    const { view } = play(new FrameTracker(), repeat(20, () => hands));
    expect(view.grip).toBe('director');
    const xs = view.corners.map((p) => p.x).toSorted((a, b) => a - b);
    const ys = view.corners.map((p) => p.y).toSorted((a, b) => a - b);
    expect(xs[0]).toBeCloseTo(0.5, 2);
    expect(xs[3]).toBeCloseTo(1.2, 2);
    expect(ys[0]).toBeCloseTo(0.25, 2);
    expect(ys[3]).toBeCloseTo(0.75, 2);
  });

  it('keeps every corner with its own hand when results change order', () => {
    const tracker = new FrameTracker();
    play(tracker, repeat(20, () => framing(0.6)));
    const before = play(tracker, [framing(0.6)], 20 / FPS).view.corners;
    const after = play(tracker, [framing(0.6).toReversed()], 21 / FPS).view.corners;
    before.forEach((p, i) => expect(distance(p, after[i]!)).toBeLessThan(0.01));
  });
});

describe('opening and closing', () => {
  it('opens once when the hands stretch, and closes when they meet', () => {
    const { events } = play(new FrameTracker(), [
      ...repeat(30, () => framing(0.6)),
      ...repeat(15, (i) => framing(0.6 - i * 0.03)),
      ...repeat(10, () => framing(0.17)),
    ]);
    expect(events).toEqual(['opened', 'closed']);
  });

  it('closes when both hands pinch', () => {
    const { events } = play(new FrameTracker(), [...repeat(20, () => framing(0.6)), ...repeat(10, () => framing(0.6, 0.04))]);
    expect(events).toEqual(['opened', 'closed']);
  });

  it('ignores a pose that only flashes by', () => {
    const { events } = play(new FrameTracker(), [...repeat(2, () => framing(0.6)), ...repeat(10, () => framing(0.6, 0.05))]);
    expect(events).toEqual([]);
  });

  it('does not open for two fists', () => {
    const { events } = play(new FrameTracker(), repeat(30, () => framing(0.6).map(fist)));
    expect(events).toEqual([]);
  });

  it('does not flicker when the size hovers around the threshold', () => {
    const { events } = play(new FrameTracker(), repeat(150, (i) => framing(0.27 + 0.02 * Math.sin(i * 1.7))));
    expect(events.length).toBeLessThanOrEqual(1);
  });

  it('draws a thread between two pinched hands before it opens', () => {
    const pinched = play(new FrameTracker(), repeat(20, () => framing(0.6, 0.12)));
    expect(pinched.view.phase).toBe('ready');
    expect(pinched.view.thread.strength).toBe(1);
    const open = play(new FrameTracker(), repeat(20, () => framing(0.6)));
    expect(open.view.thread.strength).toBe(0);
  });
});

describe('hands that go missing', () => {
  it('survives a hand that drops out for a moment', () => {
    const { events, view } = play(new FrameTracker(), [
      ...repeat(20, () => framing(0.5)),
      ...repeat(6, () => framing(0.5).slice(0, 1)),
      ...repeat(10, () => framing(0.5)),
    ]);
    expect(events).toEqual(['opened']);
    expect(view.phase).toBe('open');
  });

  it('tells a lost hand from a deliberate close', () => {
    const { events, view } = play(new FrameTracker(), [...repeat(20, () => framing(0.5)), ...repeat(30, () => framing(0.5).slice(1))]);
    expect(events).toEqual(['opened', 'lost']);
    expect(view.openness).toBe(0);
  });

  it('counts the same hand reported twice as one', () => {
    const [left] = framing(0.6) as [Hand, Hand];
    const { events, view } = play(new FrameTracker(), repeat(20, () => [left, { ...left, score: 0.5 }]));
    expect(events).toEqual([]);
    expect(view.phase).toBe('searching');
  });

  it('counts two left hands that are almost in one place as one', () => {
    const [left, right] = framing(0.6) as [Hand, Hand];
    const twin = { ...left, points: left.points.map(({ x, y }) => ({ x: x + 0.12, y: y + 0.05 })), score: 0.5 };
    const tracker = new FrameTracker();
    play(tracker, [...repeat(20, () => [left, right]), ...repeat(20, (i) => framing(0.6 + i * 0.03)), ...repeat(20, stretched)]);
    // The effect fills the picture. A twin is no second hand that meets the first one.
    const { events, view } = play(tracker, repeat(20, () => [left, twin]), 3);
    expect(events).toEqual([]);
    expect(view.phase).toBe('full');
    expect(view.hands).toHaveLength(1);
  });

  it('takes a small hand among the fingers of another for what it is', () => {
    const [left] = framing(0.6) as [Hand, Hand];
    const ghost = makeHand({ x: 0.42, y: 0.52 }, 0, 0.8, 'right', 0.07);
    const { view } = play(new FrameTracker(), repeat(20, () => [left, ghost]));
    expect(view.phase).toBe('searching');
    expect(view.hands).toHaveLength(1);
    expect(view.hands[0]!.side).toBe('left');
  });

  it('ignores a single result that leaps across the picture', () => {
    const tracker = new FrameTracker();
    const steady = play(tracker, repeat(20, () => framing(0.5))).view.corners;
    const [left, right] = framing(0.5) as [Hand, Hand];
    const thrown = { ...left, points: left.points.map(({ x, y }) => ({ x: x + 0.1, y: y - 0.45 })) };
    const { view } = play(tracker, [[thrown, right]], 20 / FPS);
    view.corners.forEach((p, i) => expect(distance(p, steady[i]!)).toBeLessThan(0.02));
  });
});

it('starts from nothing after a reset, without an event', () => {
  const tracker = new FrameTracker();
  play(tracker, repeat(20, () => framing(0.6)));
  tracker.reset();
  const view = tracker.tick(1);
  expect(view).toMatchObject({ phase: 'searching', openness: 0, event: null, hands: [] });
});

/** Hands so far apart that the window reaches both sides of the picture. */
const stretched = () => framing(1.15);
/** A made-up tremble that is the same on every run. */
const noise = (i: number) => (Math.sin(i * 12.9898) * 43758.5453) % 1;

describe('taking over the picture', () => {
  it('fills the picture when stretched past both sides', () => {
    const { events, view } = play(new FrameTracker(), [...repeat(20, () => framing(0.6)), ...repeat(20, (i) => framing(0.6 + i * 0.03)), ...repeat(20, stretched)]);
    expect(events).toEqual(['opened', 'takeover']);
    for (const corner of [{ x: 0.01, y: 0.01 }, { x: 1.76, y: 0.01 }, { x: 1.76, y: 0.99 }, { x: 0.01, y: 0.99 }]) {
      expect(contains(view.corners, corner)).toBe(true);
    }
  });

  it('stays while the hands are down, and shuts when they meet', () => {
    const tracker = new FrameTracker();
    play(tracker, [...repeat(20, () => framing(0.6)), ...repeat(20, (i) => framing(0.6 + i * 0.03)), ...repeat(20, stretched)]);
    expect(play(tracker, repeat(90, () => []), 2).view.phase).toBe('full');
    expect(play(tracker, repeat(10, () => framing(0.6, 0.04)), 5).events).toEqual(['closed']);
  });

  it('shrinks back into the hands when they frame something again', () => {
    const tracker = new FrameTracker();
    play(tracker, [...repeat(20, () => framing(0.6)), ...repeat(20, (i) => framing(0.6 + i * 0.03)), ...repeat(20, stretched)]);
    const { events, view } = play(tracker, repeat(45, () => framing(0.5)), 2);
    expect(events).toEqual([]);
    expect(view.phase).toBe('open');
  });
});

describe('without hands', () => {
  it('fills the picture, and goes back', () => {
    const tracker = new FrameTracker();
    tracker.takeOver(true);
    const { events, view } = play(tracker, repeat(20, () => []));
    expect(events).toEqual(['takeover']);
    expect(view).toMatchObject({ phase: 'full', fullness: 1 });
    expect(contains(view.corners, { x: 0.01, y: 0.01 })).toBe(true);
    tracker.takeOver(false);
    expect(play(tracker, repeat(10, () => []), 1)).toMatchObject({ events: ['lost'], view: { phase: 'searching', openness: 0 } });
  });
});

describe('smoothing', () => {
  const options = { minCutoff: 1.5, beta: 5, speedCutoff: 2 };

  it('calms a hand held still by more than half', () => {
    const filter = new OneEuro(1, options);
    let raw = 0;
    let calm = 0;
    let [before, seen] = [0.5, 0.5];
    for (let i = 0; i < 300; i++) {
      const sample = 0.5 + 0.002 * noise(i);
      const out = filter.filter([sample], i / FPS, 0.18)[0]!;
      if (i > 10) {
        raw += Math.abs(sample - before);
        calm += Math.abs(out - seen);
      }
      [before, seen] = [sample, out];
    }
    expect(calm).toBeLessThan(raw * 0.5);
  });

  it('stays within a fingertip of a fast hand', () => {
    const filter = new OneEuro(1, options);
    let worst = 0;
    for (let i = 0; i < 60; i++) {
      const x = 0.5 + 0.4 * Math.sin((i / FPS) * 4);
      const out = filter.filter([x], i / FPS, 0.18)[0]!;
      if (i > 5) worst = Math.max(worst, Math.abs(out - x));
    }
    expect(worst).toBeLessThan(0.02);
  });
});
