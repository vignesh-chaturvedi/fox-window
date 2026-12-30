/**
 * Builds the skeleton that the X-ray shows, from real scanned bones.
 *
 *   node scripts/make-skeleton.mjs folder-with-obj-files public/models/skeleton.bin
 *
 * The bones come from BodyParts3D, © The Database Center for Life Science,
 * licensed under CC Attribution 4.0 International:
 * https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html
 * (partof_BP3D_4.0_obj_99.zip). It has no teeth, so those are modelled here, one
 * by one, and set into the real sockets.
 *
 * Lengths in the archive are in millimetres: x to the body's left, y to the
 * back, z up.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join as path } from 'node:path';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

const [source, target] = process.argv.slice(2);
if (!source || !target) throw new Error('Usage: node scripts/make-skeleton.mjs folder-with-obj-files public/models/skeleton.bin');
await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready]);

// Vectors ---------------------------------------------------------------------

const add = (a, b) => a.map((v, i) => v + b[i]);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const times = (a, k) => a.map((v) => v * k);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const size = (a) => Math.hypot(...a);
const unit = (a) => times(a, 1 / (size(a) || 1));
const mid = (a, b) => times(add(a, b), 0.5);
const mean = (points) => times(points.reduce(add, [0, 0, 0]), 1 / points.length);
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Meshes: `points` is a list of [x, y, z], `faces` a list of [a, b, c] ----------

const weld = ({ points, faces }) => {
  const seen = new Map();
  const kept = [];
  const at = points.map((p) => {
    const key = p.map((v) => Math.round(v * 1000)).join();
    if (!seen.has(key)) {
      seen.set(key, kept.length);
      kept.push(p);
    }
    return seen.get(key);
  });
  return { points: kept, faces: faces.map((f) => f.map((i) => at[i])).filter(([a, b, c]) => a !== b && b !== c && a !== c) };
};

const read = (id) => {
  const points = [];
  const faces = [];
  for (const line of readFileSync(path(source, `FJ${id}.obj`), 'utf8').split('\n')) {
    if (line.startsWith('v ')) points.push(line.trim().split(/\s+/).slice(1, 4).map(Number));
    else if (line.startsWith('f ')) {
      const corners = line.trim().split(/\s+/).slice(1).map((word) => Number.parseInt(word, 10) - 1);
      for (let i = 2; i < corners.length; i++) faces.push([corners[0], corners[i - 1], corners[i]]);
    }
  }
  return outwards(weld({ points, faces }));
};
const flip = ({ points, faces }) => ({ points, faces: faces.map(([a, b, c]) => [a, c, b]) });
/** Faces must look outwards, or bone would count as less than air. */
const outwards = (mesh) => {
  const middle = mean(mesh.points);
  const at = mesh.points.map((p) => sub(p, middle));
  const volume = mesh.faces.reduce((sum, [a, b, c]) => sum + dot(at[a], cross(at[b], at[c])), 0);
  return volume < 0 ? flip(mesh) : mesh;
};
const map = (mesh, change) => ({ points: mesh.points.map(change), faces: mesh.faces });
/** The same bone on the other side of the body. */
const MIDDLE = -0.5;
const mirror = (mesh) => flip(map(mesh, ([x, y, z]) => [2 * MIDDLE - x, y, z]));
const merge = (meshes) => {
  const points = [];
  const faces = [];
  for (const mesh of meshes) {
    const start = points.length;
    for (const p of mesh.points) points.push(p);
    for (const [a, b, c] of mesh.faces) faces.push([a + start, b + start, c + start]);
  }
  return { points, faces };
};

/** Fewer triangles, while no point moves further than `error` millimetres. */
const simplify = (mesh, share, error) => {
  const positions = new Float32Array(mesh.points.flat());
  const indices = new Uint32Array(mesh.faces.flat());
  const goal = Math.floor((indices.length * share) / 3) * 3;
  const [kept] = MeshoptSimplifier.simplify(indices, positions, 3, goal, error, ['ErrorAbsolute']);
  const used = new Map();
  const points = [];
  const at = Array.from(kept, (i) => {
    if (!used.has(i)) {
      used.set(i, points.length);
      points.push(mesh.points[i]);
    }
    return used.get(i);
  });
  return { points, faces: Array.from({ length: at.length / 3 }, (_, i) => at.slice(i * 3, i * 3 + 3)) };
};

/** One round of Loop subdivision: four triangles for each, on a rounder surface. */
const round = ({ points, faces }) => {
  const edges = new Map();
  const near = points.map(() => new Set());
  for (const [a, b, c] of faces) {
    for (const [p, q, opposite] of [[a, b, c], [b, c, a], [c, a, b]]) {
      const key = p < q ? `${p},${q}` : `${q},${p}`;
      if (!edges.has(key)) edges.set(key, { ends: [p, q], opposite: [] });
      edges.get(key).opposite.push(opposite);
      near[p].add(q);
      near[q].add(p);
    }
  }
  const out = points.map((p, i) => {
    const n = near[i].size;
    if (!n) return p;
    const beta = n === 3 ? 3 / 16 : 3 / (8 * n);
    return add(times(p, 1 - n * beta), times([...near[i]].map((j) => points[j]).reduce(add, [0, 0, 0]), beta));
  });
  for (const edge of edges.values()) {
    const [a, b] = edge.ends.map((i) => points[i]);
    edge.at = out.length;
    out.push(edge.opposite.length === 2 ? add(times(add(a, b), 3 / 8), times(add(points[edge.opposite[0]], points[edge.opposite[1]]), 1 / 8)) : mid(a, b));
  }
  const between = (p, q) => edges.get(p < q ? `${p},${q}` : `${q},${p}`).at;
  return {
    points: out,
    faces: faces.flatMap(([a, b, c]) => {
      const [ab, bc, ca] = [between(a, b), between(b, c), between(c, a)];
      return [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]];
    }),
  };
};

/** Both ends of a long bone, the one nearest to `from` first. */
const ends = ({ points }, from) => {
  const middle = mean(points);
  let axis = unit(sub(points.reduce((far, p) => (size(sub(p, middle)) > size(sub(far, middle)) ? p : far)), middle));
  // A few rounds of power iteration find the longest direction.
  for (let i = 0; i < 40; i++) axis = unit(points.reduce((sum, p) => add(sum, times(sub(p, middle), dot(sub(p, middle), axis))), [0, 0, 0]));
  const along = points.map((p) => dot(sub(p, middle), axis));
  const [low, high] = [Math.min(...along), Math.max(...along)];
  const reach = (high - low) * 0.08;
  const both = [points.filter((_, i) => along[i] < low + reach), points.filter((_, i) => along[i] > high - reach)].map(mean);
  return size(sub(both[0], from)) < size(sub(both[1], from)) ? both : both.toReversed();
};

// How bones look in an X-ray: a dense wall around a lighter core ---------------

/** `wall` in millimetres of dense bone, `core` as a share of its density. */
const BONE = { wall: 1.1, core: 0.16 };
const THIN = { wall: 0.42, core: 0.05 };
const JAWS = { wall: 0.5, core: 0.07 };
const FRONT_TEETH = { wall: 0.55, core: 1.7 };
const BACK_TEETH = { wall: 0.45, core: 0.7 };
const ROOT = { wall: 0.2, core: 0.3 };

const parts = [];
const extra = {};
/** Adds a part. `pieces` are meshes, each with the material it is made of. */
const part = (name, pieces) => parts.push({ name, pieces });

// Head ------------------------------------------------------------------------

/**
 * From the archive to MediaPipe's reference face, in centimetres. Matched at the
 * eye sockets, the nasion, the nasal spine, the bite and the chin, less the usual
 * thickness of skin at each of them. The reference face has a longer and wider
 * lower half than this skull, so that part is stretched.
 */
const toFace = ([x, y, z]) => {
  const lower = Math.max(0, 1480 - z);
  const wide = 1 + 0.11 * smooth(1486, 1448, z);
  return [((x - MIDDLE) / 10) * wide, 2.45 + (z - 1520) * 0.1025 - lower * 0.0195 * smooth(0, 10, lower), 4.55 + (-y - 175) / 10 - 0.25 * smooth(1480, 1440, z)];
};

/** Middle of every socket on one side: x, y, height of the rim. */
const UPPER = [[4.5, -176.6, 1467.2], [11.2, -174.9, 1467.2], [17.5, -170.9, 1467.4], [21.2, -164.5, 1467.6], [23.8, -158.2, 1468], [25.4, -149.7, 1468.6], [25.6, -140.2, 1469.8]];
const LOWER = [[2.7, -170.8, 1446.4], [8.1, -169.6, 1446.4], [13.7, -166.4, 1446.8], [17.7, -160.6, 1447.6], [20.7, -154, 1449], [24.4, -145.6, 1450.8], [28.8, -135.6, 1453.4]];
/** Width along the arch, depth across it, height of the crown, length of the root. */
const UPPER_SHAPE = [[8.4, 7, 10.6, 13], [6.6, 6.1, 9.2, 13], [7.5, 8, 10.3, 17], [7, 9, 8.6, 14], [6.7, 8.8, 8.2, 14], [10, 11, 7.2, 13], [9.4, 10.8, 6.8, 12]];
const LOWER_SHAPE = [[5.2, 5.8, 9.4, 12.5], [5.8, 6.2, 9.6, 14], [6.8, 7.6, 10.8, 16], [6.9, 7.6, 8.8, 14], [7, 7.9, 8.2, 14.5], [10.9, 10.2, 7.4, 14], [10.3, 9.9, 7, 13]];

/** A closed tube through rings of [height, half width, half depth, lean, squareness]. */
const loft = (rings, tip, frame, top = () => 0) => {
  const SIDES = 20;
  const points = [];
  const faces = [];
  rings.forEach(([h, w, d, lean, square], r) => {
    for (let i = 0; i < SIDES; i++) {
      const a = (i / SIDES) * 2 * Math.PI;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const round_ = (v) => Math.sign(v) * Math.abs(v) ** (2 / square);
      const [across, out] = [round_(c) * w, round_(s) * d + lean];
      points.push(frame(across, out, h + (r === rings.length - 1 ? top(c, s) : 0)));
      if (r) {
        const [a0, a1, b0, b1] = [(r - 1) * SIDES + i, (r - 1) * SIDES + ((i + 1) % SIDES), r * SIDES + i, r * SIDES + ((i + 1) % SIDES)];
        faces.push([a0, a1, b0], [a1, b1, b0]);
      }
    }
  });
  const [first, last] = [points.length, points.length + 1];
  const [h0, , , l0] = rings[0];
  const [h1, , , l1] = rings.at(-1);
  points.push(frame(0, l0, h0 - 0.4), frame(0, l1, h1 + tip));
  const end = (rings.length - 1) * SIDES;
  for (let i = 0; i < SIDES; i++) {
    faces.push([first, (i + 1) % SIDES, i], [last, end + i, end + ((i + 1) % SIDES)]);
  }
  return outwards({ points, faces });
};

const both = (list) => merge(list.flatMap((mesh) => [mesh, mirror(mesh)]));
const teeth = (sockets, shapes, up) => {
  const fronts = [];
  const backs = [];
  const roots = [];
  sockets.forEach(([x, y, rim], i) => {
    // The arch runs from the front teeth back along both sides.
    const [before, after] = [sockets[i - 1] ?? [-sockets[0][0], sockets[0][1]], sockets[i + 1] ?? [2 * x - sockets[i - 1][0], 2 * y - sockets[i - 1][1]]];
    const along = unit([after[0] - before[0], after[1] - before[1], 0]);
    const outward = [along[1], -along[0], 0];
    const [width, depth, crown, root] = shapes[i];
    // Heights count from the rim of the socket towards the bite.
    const frame = (across, out, h) => add([x, y, rim], add(add(times(along, across), times(outward, out)), [0, 0, up ? -h : h]));
    const [w, d] = [width / 2, depth / 2];
    const front = i < 3;
    if (front) {
      const edge = i === 2 ? 0.5 : 0.92;
      fronts.push(
        loft(
          [[-0.6, w * 0.7, d * 0.86, 0, 2.2], [crown * 0.12, w * 0.8, d * 0.96, 0.1, 2.3], [crown * 0.35, w * 0.95, d * 0.86, 0.35, 2.5], [crown * 0.6, w, d * 0.6, 0.7, 2.7], [crown * 0.82, w * (edge + 0.06), d * 0.36, 0.95, 2.9], [crown * 0.97, w * edge, d * 0.18, 1.05, 3]],
          crown * (i === 2 ? 0.12 : 0.03),
          frame,
        ),
      );
    } else {
      const molar = i > 4;
      // Cusps on the chewing side: two on a premolar, four on a molar.
      const cusps = (c, s) => (molar ? 0.75 * Math.abs(c * s) * 2 - 0.3 : 0.9 * Math.abs(s) - 0.4);
      backs.push(loft([[-0.6, w * 0.76, d * 0.8, 0, 2.6], [crown * 0.2, w * 0.9, d * 0.93, 0, 2.8], [crown * 0.5, w, d, 0, 3], [crown * 0.78, w * 0.94, d * 0.88, 0, 3.1], [crown * 0.95, w * 0.72, d * 0.64, 0, 3]], -crown * 0.12, frame, cusps));
    }
    const legs = i > 4 ? (up ? [[-0.42, 0.42], [0.42, 0.42], [0, -0.5]] : [[-0.46, 0], [0.46, 0]]) : [[0, 0]];
    for (const [a, o] of legs) {
      const thick = legs.length > 1 ? 0.46 : 0.8;
      const wide = legs.length === 2 ? 0.8 : thick;
      const lean = (h) => [a * w * (1 + h * 0.25), o * d * (1 + h * 0.2)];
      const ring = (h, k) => [-h * root, w * thick * k, d * wide * k, lean(h)[1], 2.1];
      const shift = (across, out, h) => frame(across + lean(-h / root)[0], out, h);
      roots.push(loft([ring(1, 0.1), ring(0.9, 0.34), ring(0.66, 0.62), ring(0.36, 0.86), ring(0.08, 0.98), ring(-0.02, 0.94)], 0.2, shift));
    }
  });
  return [{ mesh: both(fronts), ...FRONT_TEETH }, { mesh: both(backs), ...BACK_TEETH }, { mesh: both(roots), ...ROOT }];
};
const faced = ({ mesh, ...material }) => ({ mesh: map(mesh, toFace), ...material });

const thick = [3200, 3274, 3380, 3281, 3386, 3309, 3287, 3392].map(read);
const thin = [3199, 3263, 3369, 3265, 3371, 3272, 3378, 3273, 3379, 3394, 3395].map(read);
part('skull', [
  { mesh: merge(thick.map((m) => simplify(m, 0.62, 0.12))), ...BONE },
  { mesh: merge(thin.map((m) => simplify(m, 0.6, 0.12))), ...THIN },
  { mesh: merge([3269, 3375].map((id) => simplify(read(id), 0.8, 0.08))), ...JAWS },
  ...teeth(UPPER, UPPER_SHAPE, true),
].map(faced));
part('jaw', [{ mesh: simplify(round(read(3289)), 0.8, 0.05), wall: 1.2, core: 0.12 }, ...teeth(LOWER, LOWER_SHAPE, false)].map(faced));
/** The jaw turns around the middle of both joints below the ears. */
extra.hinge = toFace([MIDDLE, -94, 1503]);

// Hand, always a right one -----------------------------------------------------

const FINGERS = [
  { ids: [3350, 3327, 3198], joints: [1, 2, 3, 4] },
  { ids: [3352, 3322, 3303, 3193], joints: [0, 5, 6, 7, 8] },
  { ids: [3354, 3325, 3306, 3196], joints: [0, 9, 10, 11, 12] },
  { ids: [3356, 3326, 3292, 3197], joints: [0, 13, 14, 15, 16] },
  { ids: [3358, 3323, 3304, 3194], joints: [0, 17, 18, 19, 20] },
];
const carpals = [3361, 3367, 3374, 3382, 3383, 3388, 3389, 3390].map(read);
const [radius, ulna, humerus] = [3349, 3391, 3368].map(read);
const elbowSide = [-200, -80, 1040];
const wrist = mid(mean([ends(radius, elbowSide)[1], ends(ulna, elbowSide)[1]]), mean(carpals.map(({ points }) => mean(points))));
const chains = FINGERS.map(({ ids, joints }) => {
  const bones = ids.map(read);
  let from = wrist;
  const tips = bones.map((bone) => {
    const [a, b] = ends(bone, from);
    from = b;
    return [a, b];
  });
  // Joints lie halfway between the ends that meet there.
  const spots = [tips[0][0], ...tips.slice(1).map(([a], i) => mid(tips[i][1], a)), tips.at(-1)[1]];
  return { bones, joints, spots };
});
const [knuckle2, knuckle5] = [chains[1].spots[1], chains[4].spots[1]];
const long = sub(mid(knuckle2, knuckle5), wrist);
const wide = sub(knuckle2, knuckle5);
// Fingers at rest curl towards the palm, so the back of the hand is opposite.
const curl = sub(chains[2].spots[4], chains[2].spots[1]);
const plane = unit(cross(long, wide));
const back = dot(plane, curl) > 0 ? times(plane, -1) : plane;
const palm = size(long);

/** Coordinates in the palm: towards the fingers, across it, and out of its back. */
const inPalm = (p) => {
  const q = sub(p, wrist);
  const c = dot(q, back) / palm;
  const flat = sub(q, times(back, c * palm));
  const [aa, ab, bb, qa, qb] = [dot(long, long), dot(long, wide), dot(wide, wide), dot(flat, long), dot(flat, wide)];
  const det = aa * bb - ab * ab;
  return [(qa * bb - qb * ab) / det, (qb * aa - qa * ab) / det, c];
};
/** Coordinates along a bone: across, from 0 to 1 along it, and towards the back. */
const alongBone = (a, b, up) => {
  const y = unit(sub(b, a));
  const z = unit(sub(up, times(y, dot(up, y))));
  const x = cross(y, z);
  const length = size(sub(b, a));
  return (p) => {
    const q = sub(p, a);
    return [dot(q, x) / palm, dot(q, y) / length, dot(q, z) / palm];
  };
};

extra.hand = {
  /** From the wrist to the middle of the knuckles, in centimetres. */
  palm: palm / 10,
  /** Does a bone's own x point towards the index finger (1) or away from it? */
  towardsIndex: Math.sign(dot(cross(long, back), wide)),
};
part('carpals', [{ mesh: map(merge(carpals.map((m) => round(m))), inPalm), wall: 0.7, core: 0.22 }]);
extra.fingers = [];
for (const { bones, joints, spots } of chains) {
  bones.forEach((bone, i) => {
    const name = `finger${joints[i + 1]}`;
    const fine = simplify(round(round(bone)), 0.5, 0.03);
    part(name, [{ mesh: map(fine, alongBone(spots[i], spots[i + 1], back)), wall: 0.75, core: 0.12 }]);
    const metacarpal = joints[i] === 0;
    // The last bone stops short of the fingertip, which is flesh.
    extra.fingers.push({ name, from: joints[i], to: joints[i + 1], reach: i === bones.length - 1 ? 0.86 : 1, ...(metacarpal ? { base: inPalm(spots[0]) } : {}) });
  });
}

// Chest, neck and arms -----------------------------------------------------------

const shoulderSide = [-150, -75, 1330];
const headOfHumerus = mean(humerus.points.filter(([x, , z]) => z > 1296 && x > -185));
const [, elbowEnd] = ends(humerus, shoulderSide);
const shoulders = [headOfHumerus, mirror({ points: [headOfHumerus], faces: [] }).points[0]];
const middle = mid(...shoulders);
const span = Math.abs(shoulders[0][0] - shoulders[1][0]);
/** Shoulder to shoulder is 1. x to the side, y up, z to the front. */
const inChest = ([x, y, z]) => [(x - middle[0]) / span, (z - middle[2]) / span, -(y - middle[1]) / span];

const paired = (ids, share) => ids.flatMap((id) => {
  const bone = simplify(read(id), share, 0.25);
  return [bone, mirror(bone)];
});
extra.shoulders = span / 10;
extra.upperarm = size(sub(elbowEnd, headOfHumerus)) / 10;
extra.forearm = size(sub(wrist, elbowEnd)) / 10;
part('chest', [
  { mesh: merge(paired([3334, 3336, 3338, 3340, 3342, 3344, 3346, 3347, 3348, 3330, 3331, 3332], 0.2)), wall: 0.7, core: 0.1 },
  { mesh: merge(paired([3362, 3384], 0.35)), wall: 1, core: 0.1 },
  { mesh: merge([3178, 3290, 3153].map((id) => simplify(read(id), 0.4, 0.25))), wall: 0.7, core: 0.1 },
  { mesh: merge([3158, 3160, 3163, 3166, 3169, 3171, 3173, 3174, 3175, 3154, 3155, 3156].map((id) => simplify(read(id), 0.45, 0.25))), wall: 0.7, core: 0.13 },
].map(({ mesh, wall, core }) => ({ mesh: map(mesh, inChest), wall, core })));

/** Each neck bone around its own middle, in centimetres, and where that belongs. */
extra.neck = [3176, 3177, 3161, 3164, 3167, 3170, 3172].map((id, i) => {
  const bone = read(id);
  const at = mean(bone.points);
  part(`neck${i}`, [{ mesh: map(simplify(bone, 0.8, 0.12), ([x, y, z]) => [(x - at[0]) / 10, (z - at[2]) / 10, -(y - at[1]) / 10]), wall: 0.8, core: 0.14 }]);
  return { name: `neck${i}`, onSkull: toFace(at), onChest: inChest(at) };
});

const inArm = (a, b, side) => {
  const y = unit(sub(b, a));
  const x = unit(sub(side, times(y, dot(side, y))));
  const z = cross(x, y);
  const length = size(sub(b, a));
  return (p) => [x, y, z].map((axis) => dot(sub(p, a), axis) / length);
};
part('upperarm', [{ mesh: map(simplify(humerus, 0.4, 0.3), inArm(headOfHumerus, elbowEnd, [-1, 0, 0])), wall: 2.6, core: 0.05 }]);
const forearm = inArm(elbowEnd, wrist, sub(ends(radius, elbowSide)[1], ends(ulna, elbowSide)[1]));
part('forearm', [{ mesh: map(merge([simplify(radius, 0.5, 0.25), simplify(ulna, 0.5, 0.25)]), forearm), wall: 2, core: 0.05 }]);

// File --------------------------------------------------------------------------

/** Small numbers take one byte, larger ones more. The sign goes into the lowest bit. */
const bytes = [];
const put = (value) => {
  let n = value < 0 ? -value * 2 - 1 : value * 2;
  while (n > 127) {
    bytes.push((n & 127) | 128);
    n >>>= 7;
  }
  bytes.push(n);
};
const STEPS = 16383;

const list = parts.map(({ name, pieces }) => {
  const all = merge(pieces.map(({ mesh }) => mesh));
  // Points in the order they are used, so that most steps are small.
  const indices = new Uint32Array(all.faces.flat());
  const [remap, count] = MeshoptEncoder.reorderMesh(indices, true, true);
  const points = Array.from({ length: count });
  const piece = Array.from({ length: count });
  let before = 0;
  pieces.forEach(({ mesh }, which) => {
    mesh.points.forEach((p, i) => {
      const to = remap[before + i];
      if (to === 0xffffffff) return;
      points[to] = p;
      piece[to] = which;
    });
    before += mesh.points.length;
  });
  const low = [0, 1, 2].map((k) => points.reduce((m, p) => Math.min(m, p[k]), Infinity));
  const high = [0, 1, 2].map((k) => points.reduce((m, p) => Math.max(m, p[k]), -Infinity));
  const step = Math.max(...high.map((h, k) => h - low[k])) / STEPS;
  const start = bytes.length;
  for (let k = 0, last = 0; k < 3; k++, last = 0) {
    for (const p of points) {
      const v = Math.round((p[k] - low[k]) / step);
      put(v - last);
      last = v;
    }
  }
  let newest = 0;
  for (const i of indices) {
    put(newest - i);
    if (i === newest) newest++;
  }
  let last = 0;
  for (const p of piece) {
    put(p - last);
    last = p;
  }
  return { name, points: count, indices: indices.length, low, step, bytes: bytes.length - start, pieces: pieces.map(({ wall, core }) => [wall, core]) };
});
const tidy = (value) => (typeof value === 'number' ? Number(value.toPrecision(7)) : value);
const head = Buffer.from(JSON.stringify({ parts: list, ...extra }, (_, value) => tidy(value)));
const length = Buffer.alloc(4);
length.writeUInt32LE(head.length);
writeFileSync(target, Buffer.concat([length, head, Buffer.from(bytes)]));
const triangles = list.reduce((sum, { indices }) => sum + indices / 3, 0);
console.log(`${list.length} parts, ${list.reduce((sum, { points }) => sum + points, 0)} points, ${triangles} triangles, ${((head.length + bytes.length) / 1e6).toFixed(2)} MB`);
console.log(list.map(({ name, indices }) => `${name} ${indices / 3}`).join(', '));
