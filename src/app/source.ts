import type { EffectKind } from '../effects/effect';
import type { Tracking } from '../tracking/types';

/** What was found in the picture that is on the stage right now. */
export interface Moment extends Tracking {
  /** Seconds. */
  time: number;
}

/**
 * Where pictures come from: a camera, or the drawn performer. A source puts
 * each picture on the stage itself and then says what is in it, so the two can
 * never drift apart.
 */
export interface Source {
  /** Width of its pictures divided by their height. */
  readonly aspect: number;
  readonly mirror: boolean;
  /** Called once per drawn frame, just before drawing. */
  tick?(time: number): void;
  /** Tells the source what the effects in use need, so it can look for that. */
  serve(effects: Pick<EffectKind, 'needs' | 'heavy'>): void;
  /** Are two hands up, or is a window open? If not, only hands matter. */
  watch(active: boolean): void;
  stop(): void;
}
