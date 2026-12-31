import type { FrameTracker } from '../gesture/frame-tracker';
import type { Hand } from '../gesture/hand';
import type { Strings } from './strings';

/**
 * Hands do one thing at a time. Thumb and index finger hold a window, thumb and
 * middle finger pull a string, and every fingertip plays. This decides which of
 * them a new sight of the hands is for.
 */
export const share = (gesture: FrameTracker, strings: Strings, hands: readonly Hand[], time: number, holdsWindow: boolean) => {
  gesture.busy = strings.areBothPinching ? 'both' : strings.isPinching ? 'one' : strings.isStarting ? 'soon' : 'none';
  gesture.careful = strings.lines.length > 0;
  gesture.update(hands, time);
  strings.update(gesture.pair, time, !holdsWindow);
};
