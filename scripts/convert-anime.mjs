/**
 * Turns DCT-Net's anime network into the small file that this app loads.
 *
 *   node scripts/convert-anime.mjs cartoon_h.pb public/models/anime.bin
 *
 * `cartoon_h.pb` comes from
 * https://modelscope.cn/models/damo/cv_unet_person-image-cartoon_compound-models
 * (Apache-2.0). Only the numbers of its 18 convolutions are kept, as half
 * floats, in the order in which `src/effects/anime/network.ts` reads them.
 */
import { readFileSync, writeFileSync } from 'node:fs';

/** Reads the fields of one protocol buffer message as [number, value] pairs. */
const fields = (bytes) => {
  const found = [];
  let at = 0;
  const varint = () => {
    let value = 0n;
    for (let shift = 0n; ; shift += 7n) {
      const byte = bytes[at++];
      value |= BigInt(byte & 127) << shift;
      if (byte < 128) return value;
    }
  };
  while (at < bytes.length) {
    const key = Number(varint());
    const type = key & 7;
    if (type === 0) found.push([key >> 3, varint()]);
    else {
      const size = type === 2 ? Number(varint()) : type === 1 ? 8 : 4;
      found.push([key >> 3, bytes.subarray(at, at + size)]);
      at += size;
    }
  }
  return found;
};
const first = (message, number) => message.find(([n]) => n === number)?.[1];
const text = (bytes) => Buffer.from(bytes).toString('utf8');

/** A constant as its shape and its floats. */
const tensor = (node) => {
  const attributes = new Map(node.filter(([n]) => n === 5).map(([, entry]) => [text(first(fields(entry), 1)), fields(first(fields(entry), 2))]));
  const value = fields(first(attributes.get('value'), 8));
  const shape = fields(first(value, 2)).map(([, size]) => Number(first(fields(size), 1)));
  const content = first(value, 4);
  if (content?.length) return { shape, data: new Float32Array(Uint8Array.from(content).buffer) };
  const packed = value.filter(([n]) => n === 5).map(([, bytes]) => bytes);
  return { shape, data: new Float32Array(Uint8Array.from(Buffer.concat(packed)).buffer) };
};

const [cell, bits] = (() => {
  const float = new Float32Array(1);
  return [float, new Uint32Array(float.buffer)];
})();
const toHalf = (value) => {
  cell[0] = value;
  const sign = (bits[0] >> 16) & 0x8000;
  const exponent = ((bits[0] >> 23) & 255) - 112;
  const fraction = bits[0] & 0x7fffff;
  if (exponent >= 31) return sign | 0x7c00;
  if (exponent > 0) return (sign | (exponent << 10) | (fraction >> 13)) + ((fraction >> 12) & 1);
  if (exponent < -10) return sign;
  const shift = 14 - exponent;
  return sign | (((fraction | 0x800000) >> shift) + (((fraction | 0x800000) >> (shift - 1)) & 1));
};

const [source, target] = process.argv.slice(2);
if (!source || !target) throw new Error('Usage: node scripts/convert-anime.mjs cartoon_h.pb public/models/anime.bin');

const nodes = fields(readFileSync(source)).filter(([n]) => n === 1).map(([, bytes]) => fields(bytes));
const byName = new Map(nodes.map((node) => [text(first(node, 1)), node]));
const out = [];
for (const [name, node] of byName) {
  if (text(first(node, 2)) !== 'Conv2D') continue;
  const weights = tensor(byName.get(name.replace(/Conv2D$/, 'weights')));
  const biases = tensor(byName.get(name.replace(/Conv2D$/, 'biases')));
  const [height, width, from, to] = weights.shape;
  // Shaders work on four channels at a time. So for every four outputs there is
  // a 4x4 matrix per four inputs and kernel tap, followed by the four biases.
  for (let o = 0; o < to; o += 4) {
    for (let i = 0; i < from; i += 4) {
      for (let tap = 0; tap < height * width; tap++) {
        for (let a = i; a < i + 4; a++) {
          for (let b = o; b < o + 4; b++) out.push(a < from && b < to ? toHalf(weights.data[(tap * from + a) * to + b]) : 0);
        }
      }
    }
    for (let b = o; b < o + 4; b++) out.push(b < to ? toHalf(biases.data[b]) : 0);
  }
}
writeFileSync(target, new Uint8Array(Uint16Array.from(out).buffer));
console.log(`${out.length} numbers, ${out.length * 2} bytes`);
