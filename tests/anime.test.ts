import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Performer } from '../src/demo/performer';
import { Base, type FigureFile } from '../src/effects/anime/base';
import { oni } from '../src/effects/anime/oni';
import { Rig, type Sight } from '../src/effects/anime/rig';
import { FLOATS, Sculpture } from '../src/effects/anime/sculpture';
import { sorcerer } from '../src/effects/anime/sorcerer';
import { Packed } from '../src/effects/packed';
import type { Face } from '../src/tracking/types';

const bytes = readFileSync('public/models/figure.bin');
const base = new Base(new Packed<FigureFile>(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)));
const ASPECT = 16 / 9;
const { face, body, hands } = new Performer(ASPECT).pose(2.5);

const sight = (change: Partial<Sight> = {}): Sight => ({ face, body, hands, aspect: ASPECT, top: 0, full: 1, ...change });
/** A rig after it has settled on one sight. */
const settled = (change: Partial<Sight> = {}) => {
  const rig = new Rig(base, sorcerer);
  for (let i = 0; i < 90; i++) rig.update(sight(change), 10 + i / 60);
  return rig;
};
const eye = ({ points }: Face, a: number, b: number) => ({ x: (points[a * 3]! + points[b * 3]!) / 2, y: (points[a * 3 + 1]! + points[b * 3 + 1]!) / 2 });
const rest = (name: string) => base.joints.find((joint) => joint.name === name)!.at;

const moodAt = (name: string) => base.moods.indexOf(name);
/** From the chin to the top of the head, on the picture. */
const tall = (rig: Rig) => Math.abs(rig.project(rig.place('C_Head', [0, 175, 0]), ASPECT).y - rig.project(rig.place('C_Head', [0, 150, 0]), ASPECT).y);

describe.each([['sorcerer', sorcerer], ['oni', oni]] as const)('the %s', (_, look) => {
  const sculpture = new Sculpture();
  const moves = base.addFace(sculpture);
  const facePoints = sculpture.points;
  look.build(sculpture, base);
  const { points, corners } = sculpture.finish();

  it('has everything that gets drawn', () => {
    for (const { piece } of look.layers) expect(sculpture.pieces.get(piece)?.count, piece).toBeGreaterThan(30);
    for (const list of moves) expect(list.length).toBe(facePoints * 3);
  });

  it('is made of whole triangles between points that exist', () => {
    expect(corners.length % 3).toBe(0);
    expect(corners.reduce((most, i) => Math.max(most, i), 0)).toBeLessThan(points.length / FLOATS);
    // The last two numbers of each point are bytes, so they are left out here.
    expect(points.every((v, i) => i % FLOATS > 11 || Number.isFinite(v))).toBe(true);
  });

  it('hangs on joints whose shares add up', () => {
    const packed = new Uint8Array(points.buffer);
    for (let i = 0; i < points.length / FLOATS; i++) {
      const at = i * FLOATS * 4;
      for (let k = 0; k < 4; k++) expect(packed[at + 48 + k]).toBeLessThan(base.joints.length);
      expect(packed.subarray(at + 52, at + 56).reduce((a, b) => a + b)).toBe(255);
    }
  });

  it('only asks for moods that the face knows', () => {
    for (const name of Object.keys(look.mood)) expect(base.moods).toContain(name);
  });
});

describe('the rig', () => {
  it('puts the eyes where the real ones are', () => {
    const rig = settled();
    // On the picture, the figure's left eye is the right one.
    const real = [eye(face, 263, 362), eye(face, 33, 133)];
    rig.eyes.forEach(({ x, y }, i) => expect(Math.hypot(x - real[i]!.x, y - real[i]!.y)).toBeLessThan(0.035));
    expect(rig.presence).toBe(1);
  });

  it('ends every finger joint on its tracked point', () => {
    const rig = settled();
    const left = hands[0]!.points[0]!.x > hands[1]!.points[0]!.x ? hands[0]! : hands[1]!;
    for (const [name, i] of [['Hand', 0], ['Index1', 5], ['Index3', 7], ['Little2', 18], ['Thumb3', 3]] as const) {
      const { x, y } = rig.project(rig.place(`L_${name}`, rest(`L_${name}`)), ASPECT);
      expect(Math.hypot(x - left.points[i]!.x, y - left.points[i]!.y), name).toBeLessThan(0.002);
    }
  });

  it('lets the arms hang when there are no hands', () => {
    const rig = settled({ hands: [] });
    const [shoulder, wrist] = ['L_UpperArm', 'L_Hand'].map((name) => rig.place(name, rest(name)));
    expect(wrist![1]).toBeLessThan(shoulder![1] - 20);
  });

  it('shrinks the head in a low window, but never below four fifths', () => {
    const full = tall(settled());
    const low = tall(settled({ full: 0, top: eye(face, 263, 362).y - 0.05 }));
    expect(low / full).toBeGreaterThan(0.78);
    expect(low / full).toBeLessThan(0.86);
  });

  it('copies the expression', () => {
    const calm = settled();
    const wink = settled({ face: { ...face, mood: { ...face.mood, eyeBlinkLeft: 1, eyeBlinkRight: 0, jawOpen: 0.8 } } });
    expect(wink.moods[moodAt('EYE_Close_L')]).toBeGreaterThan(0.95);
    expect(wink.moods[moodAt('EYE_Close_R')]).toBeLessThan(0.3);
    expect(wink.power).toBeGreaterThan(0.9);
    expect(calm.power).toBeLessThan(0.6);
  });

  it('fades away when the face is lost', () => {
    const rig = settled();
    for (let i = 0; i < 40; i++) rig.update(sight({ face: null }), 12 + i / 60);
    expect(rig.presence).toBe(0);
  });
});
