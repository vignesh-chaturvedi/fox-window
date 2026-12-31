import { BROWS } from '../../face/curves';
import { fadeEdge, flatFace } from '../../face/flat';

const SIZE = 512;

/**
 * Where a face is warm and where it is cool, in the texture space of the
 * reference face. Red above one half is warmer than skin on average, below is
 * cooler. Green says how much of this counts, so it can fade out at the edge.
 *
 * The inner corners of the eyes are the hottest spot, since an artery runs just
 * below the skin there. Forehead, temples and lips are warm. The nose is the
 * coldest part, then the cheeks, and brows keep heat in.
 */
export const paintWarmth = () => {
  const sheet = new OffscreenCanvas(SIZE, SIZE);
  const ctx = sheet.getContext('2d')!;
  const { at, unit } = flatFace(SIZE);
  ctx.fillStyle = 'rgb(128 255 0)';
  ctx.fillRect(0, 0, SIZE, SIZE);

  /** A soft spot, some centimetres wide. Strength goes from -1 to 1. */
  const spot = (point: number, radius: number, strength: number, stretch = 1, dx = 0, dy = 0) => {
    const [x, y] = at(point);
    ctx.save();
    ctx.translate(x + dx * unit, y + dy * unit);
    ctx.scale(stretch, 1);
    const colour = strength > 0 ? '255 255 0' : '0 255 0';
    const fade = ctx.createRadialGradient(0, 0, 0, 0, 0, radius * unit);
    for (const [stop, share] of [[0, 1], [0.35, 0.78], [0.7, 0.24], [1, 0]] as const) fade.addColorStop(stop, `rgb(${colour} / ${Math.abs(strength) * share})`);
    ctx.fillStyle = fade;
    ctx.fillRect(-radius * unit, -radius * unit, 2 * radius * unit, 2 * radius * unit);
    ctx.restore();
  };

  spot(9, 4.4, 0.42, 1.5, 0, -1.4);
  for (const temple of [21, 251]) spot(temple, 2.6, 0.4);
  for (const cheek of [205, 425]) spot(cheek, 3.1, -0.46);
  spot(152, 2.2, -0.2, 1.3);
  spot(0, 2.3, 0.3, 1.5, 0, 0.7);
  // The nose, from its bridge to the cold tip.
  spot(195, 1.6, -0.34, 0.8);
  spot(4, 2.1, -0.95);
  for (const wing of [64, 294]) spot(wing, 1.3, -0.5);
  for (const corner of [133, 362]) {
    spot(corner, 1.9, 0.55);
    spot(corner, 0.95, 0.9);
  }
  for (const under of [230, 450]) spot(under, 1.5, 0.28, 1.4);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const { upper } of BROWS) {
    for (const [width, share] of [[1.3, 0.16], [0.7, 0.3]] as const) {
      ctx.strokeStyle = `rgb(0 255 0 / ${share})`;
      ctx.lineWidth = width * unit;
      ctx.beginPath();
      upper.forEach((i, n) => (n ? ctx.lineTo(...at(i)) : ctx.moveTo(...at(i))));
      ctx.stroke();
    }
  }

  fadeEdge(ctx, SIZE);
  return sheet;
};
