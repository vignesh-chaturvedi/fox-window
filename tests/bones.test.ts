import { describe, expect, it } from 'vitest';
import { Performer } from '../src/demo/performer';
import { Bones, elbowOf, STRIDE } from '../src/effects/xray/bones';
import { measureHand } from '../src/gesture/hand';

const { hands, body, face } = new Performer().pose(2.5);

describe('bones', () => {
  it('fit in their buffer and hold only real numbers', () => {
    const bones = new Bones();
    bones.torso(body, face, 16 / 9);
    for (const hand of hands) bones.hand(hand, measureHand(hand).palm, null);
    expect(bones.count).toBeGreaterThan(1000);
    expect(bones.count * STRIDE).toBeLessThan(bones.data.length * 0.7);
    expect(bones.data.subarray(0, bones.count * STRIDE).every(Number.isFinite)).toBe(true);
  });

  it('draws a ribcage without a body to go by', () => {
    const bones = new Bones();
    bones.torso(null, face, 16 / 9);
    expect(bones.count).toBeGreaterThan(500);
    bones.clear();
    bones.torso(null, null, 16 / 9);
    expect(bones.count).toBe(0);
  });

  it('gives each hand the elbow on its own side', () => {
    const [left, right] = hands.map((hand) => elbowOf(hand, measureHand(hand).palm, body)!);
    expect(left!.x).toBeLessThan(right!.x);
  });

  it('ignores an elbow that is not in the picture', () => {
    const [hand] = hands;
    const hidden = { ...body, visible: body.visible.map(() => 0.1) };
    expect(elbowOf(hand!, measureHand(hand!).palm, hidden)).toBeNull();
    expect(elbowOf(hand!, measureHand(hand!).palm, null)).toBeNull();
  });
});
