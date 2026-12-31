import type { GL, UniformValue } from '../render/gl';
import type { Stage } from '../render/stage';
import type { FrameView } from '../gesture/frame-tracker';
import type { Tracking } from '../tracking/types';

export interface EffectFrame {
  view: FrameView;
  tracking: Tracking;
  /** Seconds. */
  time: number;
}

export type TextureBinding = [texture: WebGLTexture | null, target?: number];

export interface Effect {
  /**
   * GLSL that defines `vec3 effect(vec2 at)`, given a spot in picture space. It
   * may also define `vec4 spill(vec2 at)` to draw outside the window.
   */
  readonly shader: string;
  /** It draws hands of its own, so points and lines on top would be in the way. */
  readonly hasHands?: boolean;
  /** It has an entrance of its own, instead of the white flash. */
  readonly ownFlash?: boolean;
  /** Called for every new picture, even while the window is shut. */
  learn?(frame: EffectFrame): void;
  /** Extra drawing before the window itself, if the effect needs any. */
  prepare?(frame: EffectFrame): void;
  uniforms?(frame: EffectFrame): Record<string, UniformValue | undefined>;
  textures?(frame: EffectFrame): Record<string, TextureBinding>;
}

export interface EffectKind {
  id: string;
  name: string;
  /** One line for the menu. */
  hint: string;
  /** Trackers that must run while this effect is on. Hands always run. */
  needs: readonly ('face' | 'body' | 'person')[];
  /** It keeps the graphics chip busy, so the trackers should leave that alone. */
  heavy?: boolean;
  create(gl: GL, stage: Stage): Effect;
}
