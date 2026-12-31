import { CORNERS, spreadFace, STRIDE } from '../face/surface';
import type { Point } from '../gesture/geometry';
import type { Face } from '../tracking/types';
import { Program, SmoothTarget, type GL, type UniformValue } from './gl';
import type { Stage } from './stage';

const VERTEX = `#version 300 es
layout(location = 0) in vec3 aAt;
layout(location = 1) in vec3 aFacing;
layout(location = 2) in vec2 aSpot;
uniform vec4 uView;
out vec3 vAt;        // place in picture space, z towards the viewer
out vec3 vFacing;    // x right, y down, z towards the viewer
out vec2 vSpot;      // on the flat face, y up
out vec3 vCorner;    // 1 at one corner of the triangle, 0 at the others
void main() {
  vAt = vec3(aAt.xy, -aAt.z);
  vFacing = aFacing;
  vSpot = aSpot;
  int corner = gl_VertexID % 3;
  vCorner = vec3(corner == 0, corner == 1, corner == 2);
  vec2 p = (aAt.xy - uView.xy) / uView.zw;
  gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, clamp(aAt.z, -0.98, 0.98), 1.0);
}`;

/** The tracked face as a surface, coloured in by a fragment shader of the effect's own. */
export class FaceMesh {
  readonly target: SmoothTarget;
  private readonly program: Program;
  private readonly data = new Float32Array(CORNERS * STRIDE);
  private readonly buffer: WebGLBuffer;
  private readonly array: WebGLVertexArrayObject;

  constructor(
    private readonly gl: GL,
    private readonly stage: Stage,
    fragment: string,
    format: number = gl.RGBA8,
  ) {
    this.program = new Program(gl, fragment, VERTEX);
    this.target = new SmoothTarget(gl, format, true);
    this.buffer = gl.createBuffer()!;
    this.array = gl.createVertexArray()!;
    gl.bindVertexArray(this.array);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    for (const [slot, size, offset] of [[0, 3, 0], [1, 3, 12], [2, 2, 24]] as const) {
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot, size, gl.FLOAT, false, STRIDE * 4, offset);
    }
    gl.bindVertexArray(null);
  }

  /** Draws the face, or nothing if there is none. `share` of 1 is a drawn pixel for every pixel on screen. */
  draw(face: Face | null, corners: readonly Point[], values: Record<string, UniformValue> = {}, share = 1, textures: Record<string, WebGLTexture> = {}) {
    const { gl, stage, target } = this;
    target.size(stage.canvas.width * share, stage.canvas.height * share).bind();
    stage.clip(corners, target, 'screen');
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (face) {
      spreadFace(face.points, this.data);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data);
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      this.program.use().set({ uView: stage.view, ...values });
      for (const [name, texture] of Object.entries(textures)) this.program.texture(name, texture);
      gl.bindVertexArray(this.array);
      gl.drawArrays(gl.TRIANGLES, 0, CORNERS);
      gl.bindVertexArray(null);
      gl.disable(gl.CULL_FACE);
      gl.disable(gl.DEPTH_TEST);
    }
    stage.unclip();
    target.resolve();
  }
}
