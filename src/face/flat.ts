import { OVAL } from './curves';
import { FACE_UV } from './reference-face';

export type Spot = [x: number, y: number];

/** Finds tracked points on the reference face laid out flat, for painting on it. */
export const flatFace = (size: number) => {
  const at = (i: number): Spot => [FACE_UV[i * 2]! * size, (1 - FACE_UV[i * 2 + 1]!) * size];
  /** About a centimetre. */
  const unit = Math.hypot(at(33)[0] - at(263)[0], at(33)[1] - at(263)[1]) / 10;
  return { at, unit };
};

/** Fades the painting's green out towards the outline of the face, so that no edge shows. */
export const fadeEdge = (ctx: OffscreenCanvasRenderingContext2D, size: number, width = 2.6) => {
  const { at, unit } = flatFace(size);
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.filter = `blur(${(width * unit) / 3.7}px)`;
  ctx.strokeStyle = 'rgb(255 0 255)';
  ctx.lineWidth = width * unit;
  ctx.beginPath();
  OVAL.forEach((i, n) => (n ? ctx.lineTo(...at(i)) : ctx.moveTo(...at(i))));
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
};
