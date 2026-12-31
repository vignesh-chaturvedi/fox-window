import type { FrameTracker } from '../gesture/frame-tracker';
import type { Hand } from '../gesture/hand';
import type { Strings } from './strings';

/**
 * Hands do one thing at a time. Thumb and index finger hold a window, thumb and
 * middle finger pull a string out, and every fingertip plays. Once there are
 * strings, any pinch is for them. This decides what a new sight of the hands is for.
 */
export const share = (gesture: FrameTracker, strings: Strings, hands: readonly Hand[], time: number, holdsWindow: boolean) => {
  const isMusic = strings.areBothPinching || (strings.isOpen && strings.isPinching);
  gesture.busy = isMusic ? 'both' : strings.isPinching ? 'one' : strings.isStarting ? 'soon' : 'none';
  gesture.careful = strings.isOpen;
  gesture.update(hands, time);
  strings.update(gesture.pair, time, !holdsWindow);
};
