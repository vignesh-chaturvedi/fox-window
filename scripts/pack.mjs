import { writeFileSync } from 'node:fs';

const tidy = (_, value) => (typeof value === 'number' ? Number(value.toPrecision(7)) : value);

/**
 * Packs lists of whole numbers. Each is stored as the step from the one before,
 * and small steps take a single byte. `src/effects/packed.ts` reads them back.
 */
export const packer = () => {
  const bytes = [];
  /** The sign goes into the lowest bit. */
  const put = (value) => {
    let n = value < 0 ? -value * 2 - 1 : value * 2;
    while (n > 127) {
      bytes.push((n & 127) | 128);
      n >>>= 7;
    }
    bytes.push(n);
  };
  return {
    get length() {
      return bytes.length;
    },
    column(values) {
      let last = 0;
      for (const value of values) {
        put(value - last);
        last = value;
      }
    },
    /** Corners of triangles, counted back from the newest point. */
    corners(indices) {
      let newest = 0;
      for (const i of indices) {
        put(newest - i);
        if (i === newest) newest++;
      }
    },
    /** Length of the header, the header, the numbers, and whatever else there is. */
    save(target, header, ...more) {
      const head = Buffer.from(JSON.stringify(header, tidy));
      const length = Buffer.alloc(4);
      length.writeUInt32LE(head.length);
      const file = Buffer.concat([length, head, Buffer.from(bytes), ...more]);
      writeFileSync(target, file);
      return file.length;
    },
  };
};
