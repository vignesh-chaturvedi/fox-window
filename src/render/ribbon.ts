import type { Point } from '../gesture/geometry';
import { Program, type GL } from './gl';
import type { Colour } from './ink';

const VERTEX = `#version 300 es
layout(location = 0) in vec4 aPlace;    // where, in pixels, y down; how far across; half the width
layout(location = 1) in vec4 aColour;
layout(location = 2) in float aCore;
uniform vec2 uSize;
out float vAcross, vHalf, vCore;
out vec4 vColour;
void main() {
  vAcross = aPlace.z;
  vHalf = aPlace.w;
  vCore = aCore;
  vColour = aColour;
  gl_Position = vec4(aPlace.x / uSize.x * 2.0 - 1.0, 1.0 - aPlace.y / uSize.y * 2.0, 0.0, 1.0);
}`;

// The edge is worked out from the distance to the middle, so it is one pixel wide.
const FRAGMENT = `#version 300 es
precision highp float;
in float vAcross, vHalf, vCore;
in vec4 vColour;
out vec4 oColour;
uniform float uRim;
void main() {
  float far = abs(vAcross);
  float cover = clamp(0.5 + vHalf - far, 0.0, 1.0) * min(1.0, vHalf * 2.0);
  float rim = clamp(0.5 + vHalf + uRim - far, 0.0, 1.0) * 0.5 * vCore;
  vec3 light = mix(vColour.rgb, vec3(1.0), vCore * smoothstep(0.85, 0.2, far / max(vHalf, 0.01)));
  float a = vColour.a * cover;
  oColour = vec4(light * a, a + (1.0 - a) * rim * vColour.a);
}`;

const FLOATS = 9;
const MOST = 9000;

export interface RibbonStyle {
  colour: Colour;
  /** From 0, one flat colour, to 1, a tube that is white hot inside and has a dark rim. */
  core?: number;
}

/** Curves of any width with sharp edges, drawn in one piece so that nothing overlaps. */
export class Ribbon {
  private readonly program: Program;
  private readonly data = new Float32Array(MOST * FLOATS);
  private readonly buffer: WebGLBuffer;
  private readonly array: WebGLVertexArrayObject;
  private count = 0;

  constructor(private readonly gl: GL) {
    this.program = new Program(gl, FRAGMENT, VERTEX);
    this.buffer = gl.createBuffer()!;
    this.array = gl.createVertexArray()!;
    gl.bindVertexArray(this.array);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    for (const [slot, size, offset] of [[0, 4, 0], [1, 4, 16], [2, 1, 32]] as const) {
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot, size, gl.FLOAT, false, FLOATS * 4, offset);
    }
    gl.bindVertexArray(null);
  }

  /** Points and widths are in pixels. `half` can change along the way. */
  add(points: readonly Point[], half: number | ((share: number) => number), { colour, core = 0 }: RibbonStyle) {
    const n = points.length;
    if (n < 2 || this.count + 2 * n + 2 > MOST) return;
    // Strips are joined by triangles without an area, which are not drawn.
    const joins = this.count > 0;
    for (let i = 0; i < n; i++) {
      const [a, b, p] = [points[Math.max(0, i - 1)]!, points[Math.min(n - 1, i + 1)]!, points[i]!];
      const long = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const width = typeof half === 'number' ? half : half(i / (n - 1));
      const reach = width + 3;
      const [nx, ny] = [-(b.y - a.y) / long, (b.x - a.x) / long];
      if (joins && i === 0) this.put(p.x + nx * reach, p.y + ny * reach, reach, width, colour, core);
      this.put(p.x + nx * reach, p.y + ny * reach, reach, width, colour, core);
      this.put(p.x - nx * reach, p.y - ny * reach, -reach, width, colour, core);
      if (i === n - 1) this.put(p.x - nx * reach, p.y - ny * reach, -reach, width, colour, core);
    }
  }

  flush(width: number, height: number) {
    const { gl } = this;
    if (!this.count) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, this.count * FLOATS);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.program.use().set({ uSize: [width, height], uRim: (1.3 * Math.min(width, height)) / 1080 });
    gl.bindVertexArray(this.array);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, this.count);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    this.count = 0;
  }

  private put(x: number, y: number, across: number, half: number, colour: Colour, core: number) {
    this.data.set([x, y, across, half, colour[0], colour[1], colour[2], colour[3], core], this.count++ * FLOATS);
  }
}
