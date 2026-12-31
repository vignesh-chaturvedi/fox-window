import { area, byAngle, cross, distance, dot, isSimple, lineMeet, mix, sub, unit, type Point, type Quad } from './geometry';
import { HAND, type Hand, type HandShape } from './hand';

/**
 * Two ways people make a window with their fingers:
 *
 * - `stretch`: both hands open towards each other, one fingertip per corner.
 * - `director`: two L shapes, one turned upside down, like a film director.
 */
export type Grip = 'stretch' | 'director';

export interface Outline {
  corners: Quad;
  grip: Grip;
  /** Window area divided by the area of a palm. */
  size: number;
  /** The hands have met. A small window alone may also be two hands far apart that each pinch. */
  met: boolean;
}

/** Hands whose fingertips are this close, in palms, have met. */
const TOUCH = 1.2;

/** Fingertips joined so that the outline does not cross itself. */
const stretchCorners = (a: Hand, b: Hand): Quad => {
  const [a1, a2] = [a.points[HAND.indexTip]!, a.points[HAND.thumbTip]!];
  const [b1, b2] = [b.points[HAND.indexTip]!, b.points[HAND.thumbTip]!];
  const straight: Quad = [a1, b1, b2, a2];
  if (isSimple(straight)) return straight;
  const swapped: Quad = [a1, b2, b1, a2];
  if (isSimple(swapped)) return swapped;
  // The hands themselves cross. Going round by angle always works.
  return byAngle(straight);
};

const betweenTips = ({ points }: Hand) => mix(points[HAND.indexTip]!, points[HAND.thumbTip]!, 0.5);

interface Ell {
  corner: Point;
  index: Point;
  thumb: Point;
}

/** The L made by a stretched thumb and index finger: its corner and two arms. */
const ellOf = ({ points: p }: Hand, { palm }: HandShape): Ell => {
  const index = unit(sub(p[HAND.indexTip]!, p[HAND.indexKnuckle]!));
  const thumb = unit(sub(p[HAND.thumbTip]!, p[HAND.thumbKnuckle]!));
  const web = mix(p[HAND.thumbKnuckle]!, p[HAND.indexKnuckle]!, 0.5);
  const meet = lineMeet(p[HAND.indexTip]!, index, p[HAND.thumbTip]!, thumb);
  return { corner: meet && distance(meet, web) < 0.8 * palm ? meet : web, index, thumb };
};

/** How much two Ls look like one L turned half way round. 1 is a perfect match. */
const halfTurn = (a: Ell, b: Ell) => Math.min(-dot(a.index, b.index), -dot(a.thumb, b.thumb));

const directorCorners = (a: Ell, b: Ell): Quad | null => {
  // Each L gives one corner. The other two are where its arms meet the arms of
  // the other hand.
  const one = lineMeet(a.corner, a.index, b.corner, b.thumb);
  const two = lineMeet(a.corner, a.thumb, b.corner, b.index);
  if (!one || !two) return null;
  const ahead =
    dot(sub(one, a.corner), a.index) > 0 &&
    dot(sub(one, b.corner), b.thumb) > 0 &&
    dot(sub(two, a.corner), a.thumb) > 0 &&
    dot(sub(two, b.corner), b.index) > 0;
  return ahead ? [a.corner, one, b.corner, two] : null;
};

export const outlineOf = (
  a: Hand,
  b: Hand,
  shapeA: HandShape,
  shapeB: HandShape,
  previous: Grip | null,
): Outline => {
  const palm = (shapeA.palm + shapeB.palm) / 2;
  const between = sub(betweenTips(b), betweenTips(a));
  const across = sub(shapeB.palmCentre, shapeA.palmCentre);
  // When the hands meet, fingers often slide past each other. The outline then
  // turns inside out and has an area again, but to the person it is shut.
  const passed = dot(between, across) <= 0;
  const met = Math.hypot(between.x, between.y) < TOUCH * palm || (passed && Math.hypot(across.x, across.y) < 3 * palm);
  const ellA = ellOf(a, shapeA);
  const ellB = ellOf(b, shapeB);
  // It takes a clearer pose to switch to the director's frame than to stay in it.
  const needed = previous === 'director' ? 0.55 : 0.8;
  const squareEnough =
    Math.abs(cross(ellA.index, ellA.thumb)) > 0.6 && Math.abs(cross(ellB.index, ellB.thumb)) > 0.6;
  if (squareEnough && halfTurn(ellA, ellB) > needed) {
    const corners = directorCorners(ellA, ellB);
    if (corners) return { corners, grip: 'director', size: area(corners) / (palm * palm), met };
  }

  const corners = stretchCorners(a, b);
  return { corners, grip: 'stretch', size: passed ? 0 : area(corners) / (palm * palm), met };
};
