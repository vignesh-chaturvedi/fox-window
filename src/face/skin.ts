import type { Face } from '../tracking/types';

/** Forehead, both cheeks and both sides of the chin: skin, whatever else is going on. */
const SPOTS = [151, 50, 280, 176, 400];

/**
 * GLSL that tells how skin looks in this light. Needs a texture that holds a
 * softened camera picture, because single pixels say little.
 */
export const SKIN = `
uniform vec2 uSkin[5];
uniform float uHasSkin;`;

/** Where to look for skin. Without a face the answer is a guess in the middle of the window. */
export const skinOf = (face: Face | null) => ({
  uHasSkin: face ? 1 : 0,
  uSkin: SPOTS.flatMap((i) => (face ? [face.points[i * 3]!, face.points[i * 3 + 1]!] : [0.5, 0.5])),
});
