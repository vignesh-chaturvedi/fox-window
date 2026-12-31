import { distance, type Point } from './geometry';

/** MediaPipe's numbering of the 21 hand points. */
export const HAND = {
  wrist: 0,
  thumbBase: 1,
  thumbKnuckle: 2,
  thumbJoint: 3,
  thumbTip: 4,
  indexKnuckle: 5,
  indexMiddle: 6,
  indexUpper: 7,
  indexTip: 8,
  middleKnuckle: 9,
  middleTip: 12,
  ringKnuckle: 13,
  ringTip: 16,
  littleKnuckle: 17,
  littleTip: 20,
} as const;

export interface Hand {
  /** 21 points in picture space, already mirrored like the picture on screen. */
  points: Point[];
  /** How far each point is in front of the wrist, in picture heights. */
  depth: number[];
  /** The same points in metres around the hand's centre, for true angles. */
  world: { x: number; y: number; z: number }[];
  /** The person's own left or right hand. */
  side: 'left' | 'right';
  score: number;
}

export interface HandShape {
  /** A length that stays stable as the hand turns, in picture heights. */
  palm: number;
  /** Thumb tip to index tip, in palms. About 0.2 pinched, above 1 wide open. */
  spread: number;
  /** 1 for a straight finger, falling as it curls. */
  indexStraight: number;
  thumbStraight: number;
  palmCentre: Point;
}

type P3 = { x: number; y: number; z: number };
const distance3 = (a: P3, b: P3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** 1 for a straight finger, falling as it curls. Takes its joints from knuckle to tip. */
export const straightness = (chain: readonly P3[]): number => {
  let along = 0;
  for (let i = 1; i < chain.length; i++) along += distance3(chain[i - 1]!, chain[i]!);
  return along > 1e-9 ? distance3(chain[0]!, chain[chain.length - 1]!) / along : 0;
};

export const measureHand = ({ points: p, world: w }: Hand): HandShape => {
  // One of these two spans is always seen fairly square on. The knuckle row is
  // about 1.3 times shorter than wrist to middle knuckle on an adult hand.
  const palm = Math.max(
    distance(p[HAND.wrist]!, p[HAND.middleKnuckle]!),
    1.3 * distance(p[HAND.indexKnuckle]!, p[HAND.littleKnuckle]!),
    1e-4,
  );
  return {
    palm,
    spread: distance(p[HAND.thumbTip]!, p[HAND.indexTip]!) / palm,
    indexStraight: straightness([5, 6, 7, 8].map((i) => w[i]!)),
    thumbStraight: straightness([2, 3, 4].map((i) => w[i]!)),
    palmCentre: {
      x: (p[0]!.x + p[5]!.x + p[17]!.x) / 3,
      y: (p[0]!.y + p[5]!.y + p[17]!.y) / 3,
    },
  };
};
