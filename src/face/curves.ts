/**
 * The lines that make up a face, as numbers of the tracked points. Each runs
 * from one end to the other; closed ones do not repeat their first point.
 */
export const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
export const LIPS = {
  outer: [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146],
  inner: [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95],
};
/** Left and right as seen on a face that looks at you. */
export const EYES = [
  { upper: [33, 246, 161, 160, 159, 158, 157, 173, 133], lower: [33, 7, 163, 144, 145, 153, 154, 155, 133], fold: [226, 247, 30, 29, 27, 28, 56, 190], iris: 468 },
  { upper: [263, 466, 388, 387, 386, 385, 384, 398, 362], lower: [263, 249, 390, 373, 374, 380, 381, 382, 362], fold: [446, 467, 260, 259, 257, 258, 286, 414], iris: 473 },
] as const;
export const BROWS = [
  { upper: [70, 63, 105, 66, 107], lower: [46, 53, 52, 65, 55] },
  { upper: [300, 293, 334, 296, 336], lower: [276, 283, 282, 295, 285] },
] as const;
export const NOSE = {
  bridge: [168, 6, 197, 195, 5, 4],
  base: [48, 64, 98, 97, 2, 326, 327, 294, 278],
};
