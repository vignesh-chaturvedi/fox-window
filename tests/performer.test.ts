import { expect, it } from 'vitest';
import { LOOP, Performer } from '../src/demo/performer';
import { contains } from '../src/gesture/geometry';
import { FrameTracker, type FrameEvent } from '../src/gesture/frame-tracker';

it('opens the window around its own face, once per round', () => {
  const performer = new Performer();
  const tracker = new FrameTracker();
  const events: FrameEvent[] = [];
  let framed = 0;
  const count = Math.round(LOOP * 2 * 30);
  for (let i = 0; i < count; i++) {
    const { hands, face } = performer.pose(i / 30);
    tracker.update(hands, i / 30);
    const view = tracker.tick(i / 30);
    if (view.event) events.push(view.event);
    const nose = { x: face.points[3]!, y: face.points[4]! };
    if (view.phase === 'open' && contains(view.corners, nose)) framed++;
  }
  expect(events).toEqual(['opened', 'closed', 'opened', 'closed']);
  expect(framed / count).toBeGreaterThan(0.6);
});
