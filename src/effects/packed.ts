/** Reads files written by scripts/pack.mjs. */
export class Packed<Head> {
  readonly head: Head;
  private readonly bytes: Uint8Array<ArrayBuffer>;
  private at = 0;

  constructor(file: ArrayBuffer) {
    const size = new DataView(file).getUint32(0, true);
    this.head = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, size))) as Head;
    this.bytes = new Uint8Array(file, 4 + size);
  }

  static async load<Head>(name: string) {
    const response = await fetch(new URL(`models/${name}`, document.baseURI));
    if (!response.ok) throw new Error(`The server answered ${response.status}`);
    return new Packed<Head>(await response.arrayBuffer());
  }

  /** Small numbers take one byte, larger ones more. The lowest bit is the sign. */
  private take() {
    let n = 0;
    for (let shift = 0; ; shift += 7) {
      const byte = this.bytes[this.at++]!;
      n |= (byte & 127) << shift;
      if (byte < 128) return n & 1 ? -((n + 1) >> 1) : n >> 1;
    }
  }

  /** The next `count` numbers of a list. */
  column(count: number, use: (value: number, i: number) => void) {
    for (let i = 0, value = 0; i < count; i++) use((value += this.take()), i);
  }

  /** Corners of triangles, counted back from the newest point. */
  corners(count: number, use: (point: number, i: number) => void) {
    for (let i = 0, newest = 0; i < count; i++) {
      const point = newest - this.take();
      if (point === newest) newest++;
      use(point, i);
    }
  }

  /** Whatever follows the first `skip` bytes after the header. */
  rest(skip: number, size: number) {
    return this.bytes.subarray(skip, skip + size);
  }
}
