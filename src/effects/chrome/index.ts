import { fadeEdge } from '../../face/flat';
import { SoftLuma } from '../../render/blur';
import { Bulk } from '../../render/bulk';
import { CUT_OUT, Cutout } from '../../render/cutout';
import { FaceMesh } from '../../render/face-mesh';
import { makeTexture, Program, Target } from '../../render/gl';
import { COMMON } from '../../render/stage';
import type { EffectKind } from '../effect';
import chromeSource from './chrome.glsl?raw';
import formSource from './form.glsl?raw';

const SHAPE = `#version 300 es
precision highp float;
in vec3 vFacing;
in vec2 vSpot;
out vec4 oColour;
uniform sampler2D uFade;
void main() { oColour = vec4(normalize(vFacing), texture(uFade, vec2(vSpot.x, 1.0 - vSpot.y)).g); }`;

// Reflections show every flaw in a surface, so it is polished first.
const POLISH = `
uniform sampler2D uFrom;
uniform vec2 uStep;
void main() {
  vec4 sum = vec4(0);
  float total = 0.0;
  for (float i = -12.0; i <= 12.0; i++) {
    float w = exp(-i * i / 46.0);
    sum += texture(uFrom, vUv + uStep * i) * w;
    total += w;
  }
  oColour = sum / total;
}`;

const FADE = 256;
/** Pixels across the map of the surface. */
const WIDTH = 640;

export const chrome: EffectKind = {
  id: 'chrome',
  name: 'Chrome',
  hint: 'You, in liquid metal',
  needs: ['face', 'person'],
  create(gl, stage) {
    const fine = stage.halfFloats ? gl.RGBA16F : gl.RGBA8;
    const cutout = new Cutout(gl, stage);
    const bulk = new Bulk(gl, stage);
    const soft = new SoftLuma(gl, stage, [1.3, 7]);
    const shape = new FaceMesh(gl, stage, SHAPE, fine);
    const form = new Program(gl, COMMON + formSource);
    const polish = new Program(gl, COMMON + POLISH);
    const [rough, half] = [new Target(gl, fine), new Target(gl, fine)];
    const sheet = new OffscreenCanvas(FADE, FADE);
    const ctx = sheet.getContext('2d')!;
    ctx.fillStyle = 'rgb(0 255 0)';
    ctx.fillRect(0, 0, FADE, FADE);
    fadeEdge(ctx, FADE, 3.4);
    const fade = makeTexture(gl);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, sheet);

    return {
      shader: `${CUT_OUT}\n${chromeSource}`,
      prepare({ tracking: { face }, view, time }) {
        cutout.update();
        bulk.update();
        soft.update(540);
        const { canvas } = stage;
        const share = WIDTH / canvas.width;
        shape.draw(face, view.corners, {}, share, { uFade: fade });
        const [w, h] = [WIDTH, canvas.height * share];
        rough.size(w, h).bind();
        form.use().set(stage.basics(time)).texture('uSoft', soft.texture).texture('uBulk', bulk.texture).texture('uShape', shape.target.texture).fill(stage.view);
        half.size(w, h).bind();
        polish.use().set({ uStep: [1 / w, 0] }).texture('uFrom', rough.texture).fill();
        rough.bind();
        polish.set({ uStep: [0, 1 / h] }).texture('uFrom', half.texture).fill();
      },
      uniforms: () => ({ ...cutout.uniforms(), uLeanView: stage.view }),
      textures: () => ({ ...cutout.textures(), uFine: [soft.texture], uLean: [rough.texture] }),
    };
  },
};
