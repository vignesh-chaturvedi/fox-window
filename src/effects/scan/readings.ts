import type { Face } from '../../tracking/types';

/** Seconds for the way down, the rest at the bottom, the way up and the rest on top. */
const DOWN = 1.5;
const STAY = 3.4;
const UP = 0.9;
const WAIT = 0.35;

const ease = (x: number) => x * x * (3 - 2 * x);

/** How far down the scanning line is, from 0 to 1, and whether it is moving. */
export const sweep = (time: number) => {
  const t = time % (DOWN + STAY + UP + WAIT);
  if (t < DOWN) return { share: ease(t / DOWN), busy: true };
  if (t < DOWN + STAY) return { share: 1, busy: false };
  if (t < DOWN + STAY + UP) return { share: 1 - ease((t - DOWN - STAY) / UP), busy: true };
  return { share: 0, busy: false };
};

const degrees = (x: number) => `${x < 0 ? '-' : '+'}${Math.abs((x * 180) / Math.PI).toFixed(1).padStart(4, '0')}`;
const percent = (x: number) => `${Math.round(Math.max(0, Math.min(1, x)) * 100)}%`.padStart(5);

/** What can be read off a face, line by line. All of it is measured. */
export const readings = ({ matrix: m, mood }: Pick<Face, 'matrix' | 'mood'>) => {
  const size = Math.hypot(m[0]!, m[1]!, m[2]!) || 1;
  return [
    `YAW   ${degrees(Math.atan2(m[8]!, m[10]!))}`,
    `PITCH ${degrees(Math.asin(Math.max(-1, Math.min(1, m[9]! / size))))}`,
    `ROLL  ${degrees(Math.atan2(m[1]!, m[0]!))}`,
    `RANGE ${Math.round(-m[14]! / size)} CM`,
    `EYES ${percent(1 - (mood.eyeBlinkLeft + mood.eyeBlinkRight) / 2)}`,
    `JAW  ${percent(mood.jawOpen)}`,
    `SMILE${percent((mood.mouthSmileLeft + mood.mouthSmileRight) / 2)}`,
  ];
};
