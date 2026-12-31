import type { Point } from '../gesture/geometry';
import { Program, Target, type GL } from './gl';
import type { Stage } from './stage';

const VERTEX = `#version 300 es
layout(location = 0) in vec4 aEnds;
layout(location = 1) in vec3 aSet;
uniform vec4 uView;
uniform float uReach;
flat out vec4 vEnds;
flat out vec3 vSet;
out vec2 vAt;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 along = aEnds.zw - aEnds.xy;
  float size = length(along);
  along = size > 1e-6 ? along / size : vec2(1, 0);
  vAt = mix(aEnds.xy - along * uReach, aEnds.zw + along * uReach, corner.x) + vec2(-along.y, along.x) * uReach * (corner.y * 2.0 - 1.0);
  vEnds = aEnds;
  vSet = aSet;
  vec2 p = (vAt - uView.xy) / uView.zw;
  gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
flat in vec4 vEnds;
flat in vec3 vSet;
in vec2 vAt;
out vec4 oColour;
uniform float uReach;
void main() {
  vec2 along = vEnds.zw - vEnds.xy, to = vAt - vEnds.xy;
  float far = length(to - along * clamp(dot(to, along) / max(dot(along, along), 1e-9), 0.0, 1.0));
  oColour = vec4(vSet * max(0.0, 1.0 - far / uReach), 1.0);
}`;

/** GLSL that tells how far a spot is from each of the three sets of curves. */
export const STROKES = `
uniform sampler2D uStrokes;
uniform vec4 uStrokesView;
uniform float uReach;
vec3 toStrokes(vec2 at) {
  return (1.0 - texture(uStrokes, vec2(at.x - uStrokesView.x, uStrokesView.y + uStrokesView.w - at.y) / uStrokesView.zw).rgb) * uReach;
}`;

const FLOATS = 7;
const MOST = 900;
/** Pieces between two points of a curve. */
const PIECES = 4;

/** Smooth curves through tracked points, kept as the distance to them. */
export class Strokes {
  private readonly program: Program;
  private readonly target: Target;
  private readonly data = new Float32Array(MOST * FLOATS);
  private readonly buffer: WebGLBuffer;
  private readonly array: WebGLVertexArrayObject;
  private count = 0;

  constructor(
    private readonly gl: GL,
    private readonly stage: Stage,
    /** How far from a curve its distance is known, in picture heights. */
    private readonly reach = 0.024,
  ) {
    this.program = new Program(gl, FRAGMENT, VERTEX);
    this.target = new Target(gl);
    this.buffer = gl.createBuffer()!;
    this.array = gl.createVertexArray()!;
    gl.bindVertexArray(this.array);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    for (const [slot, size, offset] of [[0, 4, 0], [1, 3, 16]] as const) {
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot, size, gl.FLOAT, false, FLOATS * 4, offset);
      gl.vertexAttribDivisor(slot, 1);
    }
    gl.bindVertexArray(null);
  }

  begin() {
    this.count = 0;
  }

  /** Adds a curve that passes through all of these points (Catmull and Rom 1974). */
  curve(points: readonly Point[], set: 0 | 1 | 2, closed = false) {
    const n = points.length;
    const at = (i: number) => (closed ? points[(i + n) % n]! : points[Math.max(0, Math.min(n - 1, i))]!);
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const [p, a, b, q] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
      let [x, y] = [a.x, a.y];
      for (let k = 1; k <= PIECES; k++) {
        const t = k / PIECES;
        const [u, v] = (['x', 'y'] as const).map(
          (axis) => 0.5 * (2 * a[axis] + (b[axis] - p[axis]) * t + (2 * p[axis] - 5 * a[axis] + 4 * b[axis] - q[axis]) * t * t + (3 * a[axis] - p[axis] - 3 * b[axis] + q[axis]) * t * t * t),
        ) as [number, number];
        if (this.count < MOST) this.data.set([x, y, u, v, Number(set === 0), Number(set === 1), Number(set === 2)], this.count++ * FLOATS);
        [x, y] = [u, v];
      }
    }
  }

  draw(corners: readonly Point[]) {
    const { gl, stage, target } = this;
    target.size(stage.canvas.width, stage.canvas.height).bind();
    stage.clip(corners, target, 'screen');
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (this.count) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, this.count * FLOATS);
      gl.enable(gl.BLEND);
      // The nearest curve wins.
      gl.blendEquation(gl.MAX);
      this.program.use().set({ uView: stage.view, uReach: this.reach });
      gl.bindVertexArray(this.array);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.count);
      gl.bindVertexArray(null);
      gl.blendEquation(gl.FUNC_ADD);
      gl.disable(gl.BLEND);
    }
    stage.unclip();
  }

  uniforms = () => ({ uStrokesView: this.stage.view, uReach: this.reach });
  textures = () => ({ uStrokes: [this.target.texture] as [WebGLTexture] });
}
