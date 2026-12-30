import { Program, type GL } from '../../render/gl';

/** Written by scripts/make-skeleton.mjs. */
interface Head {
  parts: {
    name: string;
    points: number;
    indices: number;
    low: [number, number, number];
    step: number;
    bytes: number;
    /** Wall in millimetres and density of the core, for each kind of bone in it. */
    pieces: [wall: number, core: number][];
  }[];
  hinge: V3;
  fingers: { name: string; from: number; to: number; reach: number; base?: V3 }[];
  neck: { name: string; onSkull: V3; onChest: V3 }[];
  hand: { palm: number; towardsIndex: number };
  /** Lengths in centimetres. */
  shoulders: number;
  upperarm: number;
  forearm: number;
}

export type V3 = [number, number, number];

interface Part {
  first: number;
  count: number;
}

/** Position, normal, and the material: wall and core. */
const FLOATS = 8;

const VERTEX = `#version 300 es
layout(location = 0) in vec3 aAt;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aBone;
uniform mat4 uPlace;      // to the picture, or to the camera in centimetres
uniform mat4 uTurn;       // the same for normals
uniform float uLens;      // tan of half the view of a real camera, or 0 for none
uniform float uAspect;
uniform float uMiddle;    // depth that counts as zero
uniform float uPerUnit;   // centimetres in one unit of depth
uniform vec4 uFit;        // width of face and jaw, height of brow and chin
uniform float uBackFade;  // share of the bone at the back of the head to keep
uniform float uStrength;  // share of all of it to keep
uniform vec4 uView;
out vec3 vNormal;
out vec3 vEye;
out float vDepth;
out vec2 vBone;
void main() {
  vec3 p = aAt;
  p.x *= mix(uFit.x, uFit.y, smoothstep(0.5, -5.5, p.y));
  p.y *= p.y > 0.0 ? uFit.z : uFit.w;
  vec3 q = (uPlace * vec4(p, 1.0)).xyz;
  vec2 at = q.xy;
  vEye = vec3(0, 0, 1);
  if (uLens > 0.0) {
    float k = 0.5 / (-q.z * uLens);
    at = vec2(uAspect * 0.5 + q.x * k, 0.5 - q.y * k);
    vEye = -q;
  }
  vNormal = mat3(uTurn) * aNormal;
  vDepth = (q.z - uMiddle) * uPerUnit;
  // The back of the head counts for less, so that the face stays readable.
  vBone = aBone * mix(uBackFade, 1.0, smoothstep(-5.5, 0.5, p.z)) * uStrength;
  vec2 s = (at - uView.xy) / uView.zw;
  gl_Position = vec4(s.x * 2.0 - 1.0, 1.0 - s.y * 2.0, 0.0, 1.0);
}`;

// Every surface adds what an X-ray meets there: its dense wall, which is long
// where it is seen edge on, and the lighter core between front and back.
const FRAGMENT = `#version 300 es
precision highp float;
in vec3 vNormal;
in vec3 vEye;
in float vDepth;
in vec2 vBone;
uniform float uSide;   // -1 when the picture is a mirror image of the bone
out vec4 oColour;
void main() {
  float facing = abs(dot(normalize(vNormal), normalize(vEye)));
  float front = gl_FrontFacing ? uSide : -uSide;
  oColour = vec4(vBone.x * 0.1 / max(facing, 0.075) + vBone.y * front * vDepth, 0.0, 0.0, 1.0);
}`;

/** A 4x4 matrix, column by column. */
export type Matrix = Float32Array;

export interface Placing {
  place: Matrix;
  /** For bones seen through the camera's own lens, instead of flat. */
  lens?: number;
  middle?: number;
  perUnit: number;
  fit?: readonly number[];
  backFade?: number;
  strength?: number;
}

/** Turns normals: the inverse of the upper left of `m`, the other way round. */
const forNormals = (m: Matrix): { turn: Matrix; side: number } => {
  const [a, b, c, , d, e, f, , g, h, i] = m as unknown as number[];
  const co = [e! * i! - f! * h!, f! * g! - d! * i!, d! * h! - e! * g!, c! * h! - b! * i!, a! * i! - c! * g!, b! * g! - a! * h!, b! * f! - c! * e!, c! * d! - a! * f!, a! * e! - b! * d!] as const;
  const det = a! * co[0] + b! * co[1] + c! * co[2];
  const k = det < 0 ? -1 : 1;
  return { turn: new Float32Array([co[0] * k, co[1] * k, co[2] * k, 0, co[3] * k, co[4] * k, co[5] * k, 0, co[6] * k, co[7] * k, co[8] * k, 0, 0, 0, 0, 1]), side: k };
};

/** Real bones, ready to be drawn wherever they are needed. */
export class Skeleton {
  /** Where bones belong, and how long they are. */
  readonly facts: Omit<Head, 'parts'>;
  private readonly parts = new Map<string, Part>();
  private readonly array: WebGLVertexArrayObject;
  private readonly program: Program;

  constructor(
    private readonly gl: GL,
    file: ArrayBuffer,
  ) {
    const size = new DataView(file).getUint32(0, true);
    const head = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, size))) as Head;
    this.facts = head;
    const { vertices, indices } = this.unpack(head, new Uint8Array(file, 4 + size));

    this.program = new Program(gl, FRAGMENT, VERTEX);
    this.array = gl.createVertexArray()!;
    gl.bindVertexArray(this.array);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    for (const [slot, count, offset] of [[0, 3, 0], [1, 3, 12], [2, 2, 24]] as const) {
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot, count, gl.FLOAT, false, FLOATS * 4, offset);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
  }

  /** Call before drawing parts, with the view and shape of the picture. */
  begin(view: readonly number[], aspect: number) {
    this.gl.bindVertexArray(this.array);
    this.program.use().set({ uView: view, uAspect: aspect });
  }

  draw(name: string, { place, lens = 0, middle = 0, perUnit, fit = [1, 1, 1, 1], backFade = 1, strength = 1 }: Placing) {
    const { gl } = this;
    const { first, count } = this.parts.get(name)!;
    const { turn, side } = forNormals(place);
    // Without a lens the picture's y points down, which mirrors it once more.
    this.program.set({ uPlace: place, uTurn: turn, uLens: lens, uMiddle: middle, uPerUnit: perUnit, uFit: fit, uBackFade: backFade, uStrength: strength, uSide: lens ? side : -side });
    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, first * 4);
  }

  end() {
    this.gl.bindVertexArray(null);
  }

  /** Undoes the packing: steps from one number to the next, small ones in one byte. */
  private unpack({ parts }: Head, bytes: Uint8Array<ArrayBuffer>) {
    const vertices = new Float32Array(parts.reduce((n, p) => n + p.points, 0) * FLOATS);
    const indices = new Uint32Array(parts.reduce((n, p) => n + p.indices, 0));
    let at = 0;
    const take = () => {
      let n = 0;
      for (let shift = 0; ; shift += 7) {
        const byte = bytes[at++]!;
        n |= (byte & 127) << shift;
        if (byte < 128) return n & 1 ? -((n + 1) >> 1) : n >> 1;
      }
    };
    let [vertex, index] = [0, 0];
    for (const { name, points, indices: count, low, step, pieces } of parts) {
      const start = vertex * FLOATS;
      for (let k = 0; k < 3; k++) {
        for (let i = 0, value = 0; i < points; i++) {
          value += take();
          vertices[start + i * FLOATS + k] = low[k]! + value * step;
        }
      }
      for (let i = 0, newest = 0; i < count; i++) {
        const which = newest - take();
        if (which === newest) newest++;
        indices[index + i] = vertex + which;
      }
      for (let i = 0, value = 0; i < points; i++) {
        value += take();
        vertices.set(pieces[value]!, start + i * FLOATS + 6);
      }
      // Normals: the sum of the faces around each point, large ones counting more.
      for (let i = index; i < index + count; i += 3) {
        const [a, b, c] = [indices[i]! * FLOATS, indices[i + 1]! * FLOATS, indices[i + 2]! * FLOATS];
        const [ux, uy, uz] = [vertices[b]! - vertices[a]!, vertices[b + 1]! - vertices[a + 1]!, vertices[b + 2]! - vertices[a + 2]!];
        const [vx, vy, vz] = [vertices[c]! - vertices[a]!, vertices[c + 1]! - vertices[a + 1]!, vertices[c + 2]! - vertices[a + 2]!];
        const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
        for (const p of [a, b, c]) {
          vertices[p + 3]! += nx;
          vertices[p + 4]! += ny;
          vertices[p + 5]! += nz;
        }
      }
      this.parts.set(name, { first: index, count });
      vertex += points;
      index += count;
    }
    // Tiny faces give tiny sums, so bring all of them to the same length.
    for (let i = 0; i < vertices.length; i += FLOATS) {
      const n = Math.hypot(vertices[i + 3]!, vertices[i + 4]!, vertices[i + 5]!) || 1;
      for (let k = 3; k < 6; k++) vertices[i + k]! /= n;
    }
    return { vertices, indices };
  }
}
