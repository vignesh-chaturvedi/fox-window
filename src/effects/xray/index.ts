import { OneEuro } from '../../gesture/one-euro';
import { measureHand } from '../../gesture/hand';
import { Program, Target, type GL } from '../../render/gl';
import { COMMON, type Stage } from '../../render/stage';
import { HALF_VIEW } from '../../tracking/types';
import type { Effect, EffectFrame, EffectKind } from '../effect';
import { Bones, elbowOf, STRIDE } from './bones';
import { invert, measureFace } from './fit';
import headSource from './head.glsl?raw';
import sculptSource from './skull.glsl?raw';
import filmSource from './xray.glsl?raw';

/** The baked half of the head, in centimetres and in one millimetre steps. */
const LOW = [0, -11, -15] as const;
const HIGH = [8.4, 13.5, 7.6] as const;
const SIZE = [84, 245, 226] as const;

const BONE_VERTEX = `#version 300 es
layout(location = 0) in vec2 aAt;
layout(location = 1) in vec4 aBone;
uniform vec4 uView;
out vec4 vBone;
void main() {
  vBone = aBone;
  vec2 p = (aAt - uView.xy) / uView.zw;
  gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
}`;

// The way through a tube: long at its walls and short across the hollow middle.
const BONE_FRAGMENT = `#version 300 es
precision highp float;
in vec4 vBone;
out vec4 oColour;
void main() {
  float u = vBone.x, radius = vBone.y, hollow = vBone.z;
  float wall = sqrt(max(1.0 - u * u, 0.0));
  float marrow = sqrt(max(hollow * hollow - u * u, 0.0));
  oColour = vec4(2.0 * radius * (wall - 0.8 * marrow) * vBone.w, 0.0, 0.0, 1.0);
}`;

/** Sculpts the skull into a 3D texture, a few slices at a time. */
class Skull {
  readonly texture: WebGLTexture;
  private readonly program: Program;
  private readonly buffer: WebGLFramebuffer;
  private slice = 0;

  constructor(private readonly gl: GL) {
    this.program = new Program(
      gl,
      `#version 300 es
precision highp float; precision highp int;
in vec2 vUv; out vec4 oVoxel;
uniform float uDepth; uniform vec3 uLow, uHigh;
${sculptSource}
void main() { oVoxel = vec4(sculpt(mix(uLow, uHigh, vec3(vUv, uDepth))).xy * 0.18, 0.0, 1.0); }`,
    );
    this.texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_3D, this.texture);
    gl.texStorage3D(gl.TEXTURE_3D, 1, gl.RG8, ...SIZE);
    for (const [name, value] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE],
    ] as const) {
      gl.texParameteri(gl.TEXTURE_3D, name, value);
    }
    this.buffer = gl.createFramebuffer()!;
  }

  get done() {
    return this.slice >= SIZE[2];
  }

  bake(slices: number) {
    if (this.done) return;
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.buffer);
    gl.viewport(0, 0, SIZE[0], SIZE[1]);
    this.program.use().set({ uLow: LOW, uHigh: HIGH });
    for (let i = 0; i < slices && !this.done; i++, this.slice++) {
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, this.texture, 0, this.slice);
      this.program.set({ uDepth: (this.slice + 0.5) / SIZE[2] }).fill();
    }
  }
}

export const xray: EffectKind = {
  id: 'xray',
  name: 'X-ray',
  hint: 'Your own skull, jaw and hand bones',
  needs: ['face', 'person', 'body'],
  create(gl: GL, stage: Stage): Effect {
    const skull = new Skull(gl);
    const head = new Program(gl, `${COMMON}\n${headSource}`);
    const tubes = new Program(gl, BONE_FRAGMENT, BONE_VERTEX);
    const target = new Target(gl, gl.R16F);
    const bones = new Bones();
    const fit = new OneEuro(5, { minCutoff: 1.2, beta: 3, speedCutoff: 1 });

    const array = gl.createVertexArray();
    const buffer = gl.createBuffer();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, bones.data.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, STRIDE * 4, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, STRIDE * 4, 8);
    gl.bindVertexArray(null);

    return {
      shader: filmSource,
      // The skull takes a third of a second to sculpt, so it is done in slices
      // while the person is still getting their hands up.
      learn: () => skull.bake(6),
      prepare({ tracking, view, time }: EffectFrame) {
        skull.bake(12);
        const { hands, face, body } = tracking;
        target.size(stage.canvas.width / 2, stage.canvas.height / 2).bind();
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);

        // Only the part under the window is ever seen, so only draw that.
        const [vx, vy, vw, vh] = stage.view;
        const xs = view.corners.map((p) => ((p.x - vx) / vw) * target.width);
        const ys = view.corners.map((p) => (1 - (p.y - vy) / vh) * target.height);
        const [left, bottom] = [Math.floor(Math.min(...xs)) - 8, Math.floor(Math.min(...ys)) - 8];
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(Math.max(0, left), Math.max(0, bottom), Math.max(0, Math.ceil(Math.max(...xs)) + 8 - Math.max(0, left)), Math.max(0, Math.ceil(Math.max(...ys)) + 8 - Math.max(0, bottom)));
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);

        if (face) {
          const inverse = invert(face.matrix);
          const [width, jawWidth, brow, chin, jaw] = fit.filter(measureFace(face, inverse, stage.aspect), time);
          head.use().set({
            ...stage.basics(time),
            uLow: LOW,
            uHigh: HIGH,
            uFromCamera: inverse,
            uHalfView: HALF_VIEW,
            uJaw: jaw,
            uFit: [width!, jawWidth!, brow!, chin!],
          });
          head.texture('uSkull', skull.texture, gl.TEXTURE_3D).fill(stage.view);
        }

        bones.clear();
        bones.torso(body, face, stage.aspect);
        for (const hand of hands) {
          const { palm } = measureHand(hand);
          bones.hand(hand, palm, elbowOf(hand, palm, body));
        }
        if (bones.count) {
          gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, bones.data, 0, bones.count * STRIDE);
          gl.bindVertexArray(array);
          tubes.use().set({ uView: stage.view });
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, bones.count);
          gl.bindVertexArray(null);
        }
        gl.disable(gl.BLEND);
        gl.disable(gl.SCISSOR_TEST);
      },
      // Fingers go under the X-ray too, instead of staying in front of it.
      uniforms: () => ({ uBonesView: stage.view, uRadius: 0.012, uBehind: 0, uHasPerson: stage.hasPerson ? 1 : 0 }),
      textures: () => ({ uBones: [target.texture], uPerson: [stage.person] }),
    };
  },
};
