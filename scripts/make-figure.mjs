/**
 * Builds the figure under both anime characters: face, eyes, neck, hands and a
 * hooded top. Hair, horns, colours and markings are not in it. Those are made in
 * code, see src/effects/anime.
 *
 *   node scripts/make-figure.mjs HairSample_Male.vrm public/models/figure.bin
 *
 * The figure is "HairSample_Male", a sample model of VRoid Studio by pixiv, given
 * to everyone under CC0 (see the licence inside the file):
 * https://github.com/madjin/vrm-samples
 *
 * In the result, lengths are in centimetres: x to the figure's left, y up and z
 * to the front.
 */
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { MeshoptEncoder } from 'meshoptimizer';
import { packer } from './pack.mjs';

const [source, target] = process.argv.slice(2);
if (!source || !target) throw new Error('Usage: node scripts/make-figure.mjs HairSample_Male.vrm public/models/figure.bin');
await MeshoptEncoder.ready;

// The model: glTF with extras ---------------------------------------------------

const file = readFileSync(source);
const headerSize = file.readUInt32LE(12);
const gltf = JSON.parse(file.subarray(20, 20 + headerSize));
const binary = file.subarray(28 + headerSize);
const { licenseName } = gltf.extensions.VRM.meta;
if (licenseName !== 'CC0') throw new Error(`This model is not free to use. Its licence is ${licenseName}.`);

const READ = { 5121: ['readUInt8', 1], 5123: ['readUInt16LE', 2], 5125: ['readUInt32LE', 4], 5126: ['readFloatLE', 4] };
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
/** The numbers behind an accessor, one small list per element. */
const numbers = (index) => {
  const { bufferView, byteOffset = 0, componentType, count, type } = gltf.accessors[index];
  const view = gltf.bufferViews[bufferView];
  const [method, size] = READ[componentType];
  const width = WIDTH[type];
  const step = view.byteStride ?? width * size;
  const start = (view.byteOffset ?? 0) + byteOffset;
  return Array.from({ length: count }, (_, i) => Array.from({ length: width }, (_, k) => binary[method](start + i * step + k * size)));
};
const picture = (name) => {
  const { bufferView } = gltf.images.find((image) => image.name === name);
  const { byteOffset = 0, byteLength } = gltf.bufferViews[bufferView];
  return binary.subarray(byteOffset, byteOffset + byteLength).toString('base64');
};
/** From metres, looking backwards, to centimetres, looking forwards. */
const turned = ([x, y, z]) => [-x * 100, y * 100, -z * 100];

// Joints ------------------------------------------------------------------------

const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Little'];
const JOINTS = ['UpperChest', 'Neck', 'Head'].map((name) => `C_${name}`).concat(
  ['L_FaceEye', 'R_FaceEye'],
  ['L', 'R'].flatMap((side) => ['Shoulder', 'UpperArm', 'LowerArm', 'Hand', ...FINGERS.flatMap((finger) => [1, 2, 3].map((i) => finger + i))].map((name) => `${side}_${name}`)),
);
const parentOf = new Map(gltf.nodes.flatMap(({ children = [] }, i) => children.map((child) => [child, i])));
const plain = (node) => gltf.nodes[node].name.replace(/^J_(Bip|Adj|Sec)_/, '').replace(/_end$/, '');
const placeOf = (node) => {
  const at = [0, 0, 0];
  for (let i = node; i !== undefined; i = parentOf.get(i)) (gltf.nodes[i].translation ?? []).forEach((v, k) => (at[k] += v));
  return turned(at);
};
const joints = JOINTS.map((name) => {
  const node = gltf.nodes.findIndex((_, i) => plain(i) === name);
  return [name, ...placeOf(node)];
});
/** Whatever is not needed moves with the chest: hips, legs, laces and the hood. */
const jointOf = (node) => Math.max(0, JOINTS.indexOf(plain(node)));

// Pieces ------------------------------------------------------------------------

const mesh = (name) => {
  const { primitives } = gltf.meshes.find((m) => m.name === name);
  const { attributes: a, targets = [] } = primitives[0];
  const skin = gltf.skins[gltf.nodes.find((n) => gltf.meshes[n.mesh]?.name === name).skin];
  const bones = numbers(a.JOINTS_0);
  const weights = numbers(a.WEIGHTS_0);
  return {
    points: numbers(a.POSITION).map(turned),
    uv: numbers(a.TEXCOORD_0),
    // Up to four joints pull on a point. Their shares add up to 255.
    pulls: bones.map((list, i) => {
      const sum = new Map();
      list.forEach((bone, k) => {
        const joint = jointOf(skin.joints[bone]);
        sum.set(joint, (sum.get(joint) ?? 0) + weights[i][k]);
      });
      const best = [...sum].filter(([, w]) => w > 0.004).toSorted((x, y) => y[1] - x[1]).slice(0, 4);
      const total = best.reduce((t, [, w]) => t + w, 0);
      const shares = best.map(([joint, w]) => [joint, Math.round((w / total) * 255)]);
      shares[0][1] += 255 - shares.reduce((t, [, w]) => t + w, 0);
      return [0, 1, 2, 3].map((k) => shares[k] ?? [0, 0]);
    }),
    triangles: primitives.map(({ indices }) => {
      const list = numbers(indices).flat();
      return Array.from({ length: list.length / 3 }, (_, t) => list.slice(t * 3, t * 3 + 3));
    }),
    names: primitives.map(({ material }) => gltf.materials[material].name),
    targets,
  };
};

const face = mesh('Face.baked');
const body = mesh('Body.baked');
const MOODS = [
  'BRW_Angry', 'BRW_Surprised', 'BRW_Sorrow', 'BRW_Fun',
  'EYE_Close_L', 'EYE_Close_R', 'EYE_Angry', 'EYE_Surprised', 'EYE_Joy_L', 'EYE_Joy_R',
  'MTH_A', 'MTH_I', 'MTH_U', 'MTH_E', 'MTH_O', 'MTH_Fun', 'MTH_Joy', 'MTH_Angry', 'MTH_Up', 'MTH_Down', 'MTH_Sorrow', 'HA_Fung1',
];
const targetNames = gltf.meshes.find((m) => m.name === 'Face.baked').primitives[0].extras?.targetNames ?? gltf.meshes.find((m) => m.name === 'Face.baked').extras.targetNames;
const moods = MOODS.map((name) => numbers(face.targets[targetNames.findIndex((n) => n.endsWith(`_${name}`))].POSITION).map(turned));

const facePart = (match, nth = 0) => face.triangles[face.names.map((name, i) => [name, i]).filter(([name]) => name.includes(match))[nth][1]];
const bodyPart = (nth) => body.triangles[nth];
const every = (triangles, test) => triangles.filter((t) => t.every((i) => test(body.points[i], body.uv[i])));

// The hooded top is one piece, but its panels lie apart on the texture.
const top = bodyPart(4);
const hood = every(top, ([x, y], [, v]) => v < 0.42 && y > 137 && Math.abs(x) < 14.2);
const laces = every(top, ([x, , z], [u, v]) => z > 8 && Math.abs(x) < 5.6 && v > 0.42 && v < 0.63 && Math.abs(Math.abs(u - 0.5) - 0.149) < 0.012);
const others = new Set([...hood, ...laces]);

const pieces = [
  ['skin', face, facePart('_Face_00_SKIN')],
  ['white', face, facePart('EyeWhite')],
  ['iris', face, facePart('EyeIris')],
  ['mouth', face, facePart('FaceMouth')],
  ['brow', face, facePart('FaceBrow')],
  ['lash', face, facePart('Eyelash')],
  ['line', face, facePart('Eyeline')],
  ['ears', face, facePart('_Face_00_SKIN', 1)],
  ['scalp', body, bodyPart(3)],
  ['neck', body, every(bodyPart(0), ([x, y]) => y > 108 && Math.abs(x) < 17.6)],
  ['hands', body, bodyPart(2).concat(every(bodyPart(0), ([x]) => Math.abs(x) > 50))],
  ['hood', body, hood],
  ['laces', body, laces],
  ['top', body, top.filter((t) => !others.has(t))],
];

// File --------------------------------------------------------------------------

const pack = packer();
const POINT = 1 / 600;
const UV = 1 / 4096;
const parts = pieces.map(([name, from, triangles]) => {
  const indices = new Uint32Array(triangles.flat());
  const [remap, count] = MeshoptEncoder.reorderMesh(indices, true, true);
  const kept = Array.from({ length: count });
  remap.forEach((to, i) => {
    if (to !== 0xffffffff) kept[to] = i;
  });
  const columns = (list, step) => list[0].forEach((_, k) => pack.column(list.map((p) => Math.round(p[k] / step))));
  columns(kept.map((i) => from.points[i]), POINT);
  columns(kept.map((i) => from.uv[i]), UV);
  pack.corners(indices);
  // Most pieces hang on a single joint.
  const pulls = kept.map((i) => from.pulls[i]);
  const only = pulls.every((p) => p[0][1] === 255 && p[0][0] === pulls[0][0][0]) ? pulls[0][0][0] : undefined;
  if (only === undefined) for (const k of [0, 1, 2, 3]) for (const which of [0, 1]) pack.column(pulls.map((p) => p[k][which]));
  const moved = from === face ? moods.map((mood, m) => [m, kept.map((i) => mood[i])]).filter(([, list]) => list.some((d) => Math.hypot(...d) > 0.004)) : [];
  for (const [, list] of moved) columns(list, POINT);
  return { name, points: count, indices: indices.length, joint: only, moods: moved.length ? moved.map(([m]) => m) : undefined };
});

// Pictures: the shading of folds, and the shapes of lines drawn around the eyes ----

/* oxlint-disable unicorn/consistent-function-scoping -- this part runs inside the browser */
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
const pictures = await page.evaluate(
  async ({ folds, lines, mouth }) => {
    const open = async (data) => createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const sheet = (width, height) => Object.assign(document.createElement('canvas'), { width, height }).getContext('2d', { willReadFrequently: true });
    const save = async (ctx, quality) => {
      const blob = await new Promise((done) => ctx.canvas.toBlob(done, 'image/webp', quality));
      return [...new Uint8Array(await blob.arrayBuffer())];
    };
    const cloth = sheet(1024, 1024);
    cloth.filter = 'grayscale(1)';
    cloth.imageSmoothingQuality = 'high';
    cloth.drawImage(await open(folds), 0, 0, 1024, 1024);
    // One strip per line, white where the line is. The mouth goes below them.
    const art = sheet(1024, 1024);
    for (const [i, line] of lines.entries()) {
      const strip = sheet(1024, 256);
      strip.drawImage(await open(line), 0, 0);
      const pixels = strip.getImageData(0, 0, 1024, 256);
      for (let p = 0; p < pixels.data.length; p += 4) pixels.data.fill(pixels.data[p + 3], p, p + 3).fill(255, p + 3, p + 4);
      art.putImageData(pixels, 0, i * 256);
    }
    art.drawImage(await open(mouth), 0, 768, 256, 256);
    return { folds: await save(cloth, 0.82), lines: await save(art, 1) };
  },
  {
    folds: picture('M00_006_01_Tops_01'),
    lines: ['M00_000_00_FaceEyeline_00', 'M00_000_00_FaceEyelash_00', 'M00_000_00_FaceBrow_00'].map(picture),
    mouth: picture('M00_000_00_FaceMouth_00'),
  },
);
await browser.close();
/* oxlint-enable */

const head = { point: POINT, uv: UV, joints, moods: MOODS, parts, numbers: pack.length, pictures: Object.fromEntries(Object.entries(pictures).map(([name, data]) => [name, data.length])) };
const size = pack.save(target, head, ...Object.values(pictures).map((data) => Buffer.from(data)));
console.log(parts.map(({ name, points, indices, joint, moods: m }) => `${name}: ${points} points, ${indices / 3} triangles${joint === undefined ? '' : `, joint ${JOINTS[joint]}`}${m ? `, ${m.length} moods` : ''}`).join('\n'));
console.log(`numbers ${(pack.length / 1e3).toFixed(0)} kB, pictures ${Object.values(pictures).map((d) => (d.length / 1e3).toFixed(0)).join(' + ')} kB, all ${(size / 1e3).toFixed(0)} kB`);
