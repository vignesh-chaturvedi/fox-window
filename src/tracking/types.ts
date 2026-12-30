import type { Hand } from '../gesture/hand';

/** MediaPipe fits faces with a virtual camera that sees 63 degrees vertically. */
export const HALF_VIEW = Math.tan(((63 / 2) * Math.PI) / 180);

export interface Face {
  /** 478 points in picture space, three numbers each. z is towards the camera when negative. */
  points: Float32Array;
  /** Column-major 4x4: from the reference face, in centimetres, to the camera. */
  matrix: Float32Array;
}

export interface Body {
  /** 33 points in picture space, three numbers each. */
  points: Float32Array;
  /** How sure the tracker is that each point can be seen, 0 to 1. */
  visible: Float32Array;
}

export interface Tracking {
  hands: Hand[];
  face: Face | null;
  body: Body | null;
}
