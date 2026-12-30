import { measureHand, type Hand } from '../gesture/hand';
import commonSource from './common.glsl?raw';
import { Program, Target, type GL } from './gl';

/** Two joints of the hand and how thick the flesh is at each, in palm lengths. */
const PARTS: readonly (readonly [from: number, to: number, thickFrom: number, thickTo: number])[] = [
  [0, 5, 0.2, 0.14], [0, 9, 0.2, 0.14], [0, 13, 0.2, 0.13], [0, 17, 0.19, 0.12],
  [1, 5, 0.17, 0.13], [5, 9, 0.13, 0.13], [9, 13, 0.13, 0.12], [13, 17, 0.12, 0.12],
  [1, 2, 0.17, 0.14], [2, 3, 0.14, 0.12], [3, 4, 0.12, 0.095],
  [5, 6, 0.125, 0.11], [6, 7, 0.11, 0.095], [7, 8, 0.095, 0.08],
  [9, 10, 0.125, 0.11], [10, 11, 0.11, 0.1], [11, 12, 0.1, 0.085],
  [13, 14, 0.12, 0.105], [14, 15, 0.105, 0.095], [15, 16, 0.095, 0.08],
  [17, 18, 0.11, 0.09], [18, 19, 0.09, 0.08], [19, 20, 0.08, 0.07],
];
const MOST = PARTS.length * 2;
const FLOATS = 6;

const vertex = `#version 300 es
layout(location = 0) in vec4 aBone;
layout(location = 1) in vec2 aThick;
uniform vec4 uView;
out vec2 vAt;
out vec2 vUv;
flat out vec4 vBone;
flat out vec2 vThick;
void main() {
  vec2 along = aBone.zw - aBone.xy;
  float size = length(along);
  along = size > 1e-5 ? along / size : vec2(1, 0);
  float reach = max(aThick.x, aThick.y) * 1.45;
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vAt = mix(aBone.xy - along * reach, aBone.zw + along * reach, corner.x)
      + vec2(-along.y, along.x) * reach * (corner.y * 2.0 - 1.0);
  vBone = aBone;
  vThick = aThick;
  vUv = (vAt - uView.xy) / uView.zw;
  vUv.y = 1.0 - vUv.y;
  gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0);
}`;

// The trackers give joints, not outlines, and no two hands are equally thick.
// So the picture itself decides near the edge: what looks like the middle of
// the finger still belongs to it a little further out.
const fragment = `
flat in vec4 vBone;
flat in vec2 vThick;
void main() {
  vec2 along = vBone.zw - vBone.xy;
  float t = clamp(dot(vAt - vBone.xy, along) / max(dot(along, along), 1e-9), 0.0, 1.0);
  vec2 axis = vBone.xy + along * t;
  float d = distance(vAt, axis) / mix(vThick.x, vThick.y, t);
  float alike = smoothstep(0.24, 0.08, distance(camera(vAt), camera(axis)));
  float edge = mix(0.86, 1.2, alike);
  oColour = vec4(smoothstep(edge + 0.13, edge - 0.13, d));
}`;

/** What the shape of the hands is drawn from. */
export interface HandPicture {
  video: WebGLTexture;
  aspect: number;
  mirror: boolean;
  view: readonly number[];
}

/** Draws the hands as a soft white shape, so the window can stay behind them. */
export class Fingers {
  private readonly target: Target;
  private readonly program: Program;
  private readonly parts: WebGLBuffer;
  private readonly layout: WebGLVertexArrayObject;
  private readonly data = new Float32Array(MOST * FLOATS);

  constructor(private readonly gl: GL) {
    this.target = new Target(gl, gl.R8);
    this.program = new Program(gl, commonSource + fragment, vertex);
    this.parts = gl.createBuffer()!;
    this.layout = gl.createVertexArray()!;
    gl.bindVertexArray(this.layout);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.parts);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    for (const [slot, size, offset] of [[0, 4, 0], [1, 2, 16]] as const) {
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot, size, gl.FLOAT, false, FLOATS * 4, offset);
      gl.vertexAttribDivisor(slot, 1);
    }
    gl.bindVertexArray(null);
  }

  /** Laid out like the screen, one byte per pixel. */
  get texture() {
    return this.target.texture;
  }

  draw(hands: readonly Hand[], { video, aspect, mirror, view }: HandPicture, width: number, height: number) {
    const { gl, data } = this;
    this.target.size(width, height).bind();
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!hands.length) return;

    let at = 0;
    for (const hand of hands.slice(0, 2)) {
      const { palm } = measureHand(hand);
      for (const [from, to, thickFrom, thickTo] of PARTS) {
        const [a, b] = [hand.points[from]!, hand.points[to]!];
        data.set([a.x, a.y, b.x, b.y, thickFrom * palm, thickTo * palm], at);
        at += FLOATS;
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.parts);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, at);

    this.program.use().set({ uView: view, uAspect: aspect, uMirror: mirror ? 1 : 0 }).texture('uVideo', video);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MAX);
    gl.bindVertexArray(this.layout);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, at / FLOATS);
    gl.bindVertexArray(null);
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
  }
}
