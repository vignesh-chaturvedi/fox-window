import { FACE_POINTS, FACE_TRIANGLES, FACE_UV } from '../../face/reference-face';
import { makeTexture, Program, Target, type GL } from '../../render/gl';
import type { Stage } from '../../render/stage';
import { HALF_VIEW, type Face } from '../../tracking/types';
import type { Effect, EffectFrame, EffectKind } from '../effect';
import costumeSource from './costume.glsl?raw';
import { paintMask } from './paint';
import shrineSource from './shrine.glsl?raw';

const VERTEX = `#version 300 es
layout(location = 0) in vec3 aAt;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aPaint;
uniform vec4 uView;
out vec3 vNormal;
out vec2 vUv;
out float vPart;
out float vLight;
void main() {
  vNormal = aNormal;
  vUv = aPaint.xy;
  vPart = aPaint.z;
  vLight = 0.55;
  vec2 p = (aAt.xy - uView.xy) / uView.zw;
  gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, aAt.z, 1.0);
}`;

type V3 = [number, number, number];
const FLAMES = 6;
/** Far outside the picture and very small. */
const NO_FLAMES = Array.from({ length: FLAMES }, () => [-9, -9, 0.01, -1]).flat();
const STRIDE = 9;
const EAR_ACROSS = 8;
const EAR_UP = 12;

/** How far the mask stands off the face, in centimetres: a small muzzle. */
const muzzle = (x: number, y: number) =>
  0.3 + 2.1 * Math.exp(-((x / 1.9) ** 2) - ((y + 1.75) / 1.75) ** 2) + 0.5 * Math.exp(-((x / 1.3) ** 2) - ((y - 0.6) / 2) ** 2);

/** One spot on an ear, before the head's own turn. `bend` pushes the tip. */
const earSpot = (side: number, s: number, t: number, bend: V3): V3 => {
  const width = 2.75 * Math.pow(1 - t, 0.72) * (1 + 0.24 * Math.sin(Math.PI * Math.min(1, t * 1.35)));
  const cup = -1.25 * (1 - s * s) * (1 - 0.65 * t);
  const lean = t * t;
  return [
    side * (4.6 + 1.7 * t + 0.6 * t * t) + side * s * width * 0.93 + bend[0] * lean,
    9.9 + 7.7 * t - 0.75 * s * (1 - t) + bend[1] * lean,
    0.6 - 1.1 * t + cup - s * width * 0.3 + bend[2] * lean,
  ];
};

const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const minus = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const unit = (a: V3): V3 => {
  const n = Math.hypot(...a) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};

/** The mask in its own space: how far each point stands off, and its slope. */
const buildMask = () => {
  const count = FACE_POINTS.length / 3;
  const lift = new Float32Array(count);
  const raised: V3[] = [];
  for (let i = 0; i < count; i++) {
    const [x, y, z] = [FACE_POINTS[i * 3]!, FACE_POINTS[i * 3 + 1]!, FACE_POINTS[i * 3 + 2]!];
    lift[i] = muzzle(x, y);
    raised.push([x, y, z + lift[i]!]);
  }
  const normals: V3[] = raised.map(() => [0, 0, 0]);
  for (let i = 0; i < FACE_TRIANGLES.length; i += 3) {
    const [a, b, c] = [FACE_TRIANGLES[i]!, FACE_TRIANGLES[i + 1]!, FACE_TRIANGLES[i + 2]!];
    const n = cross(minus(raised[b]!, raised[a]!), minus(raised[c]!, raised[a]!));
    for (const k of [a, b, c]) for (const axis of [0, 1, 2] as const) normals[k]![axis] += n[axis];
  }
  return { count, lift, normals: normals.map((n) => unit(n[2] < 0 ? [-n[0], -n[1], -n[2]] : n)) };
};

/** Ears lag behind the head like something soft on a spring, and twitch. */
class Spring {
  private at: V3 = [0, 0, 0];
  private speed: V3 = [0, 0, 0];
  private head: V3 | null = null;
  private last = 0;

  update(head: V3, time: number): V3 {
    const dt = Math.min(0.05, Math.max(0, time - this.last));
    this.last = time;
    const moved = this.head ? minus(head, this.head) : ([0, 0, 0] as V3);
    this.head = head;
    if (dt > 0) {
      for (const axis of [0, 1, 2] as const) {
        const push = Math.max(-60, Math.min(60, moved[axis] / dt)) * 9;
        this.speed[axis] += (-push - 190 * this.at[axis] - 13 * this.speed[axis]) * dt;
        this.at[axis] = Math.max(-3.5, Math.min(3.5, this.at[axis] + this.speed[axis] * dt));
      }
    }
    return this.at;
  }
}

const buildIndices = (faceCount: number) => {
  const list = Array.from(FACE_TRIANGLES);
  for (let ear = 0; ear < 2; ear++) {
    const start = faceCount + ear * (EAR_ACROSS + 1) * (EAR_UP + 1);
    for (let j = 0; j < EAR_UP; j++) {
      for (let i = 0; i < EAR_ACROSS; i++) {
        const a = start + j * (EAR_ACROSS + 1) + i;
        const b = a + EAR_ACROSS + 1;
        list.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  }
  return Uint16Array.from(list);
};

export const kitsune: EffectKind = {
  id: 'kitsune',
  name: 'Kitsune',
  hint: 'A fox mask, a shrine and fox fire',
  needs: ['face', 'person'],
  create(gl: GL, stage: Stage): Effect {
    const mask = buildMask();
    const indices = buildIndices(mask.count);
    const vertices = new Float32Array((mask.count + 2 * (EAR_ACROSS + 1) * (EAR_UP + 1)) * STRIDE);
    const program = new Program(gl, costumeSource, VERTEX);
    const target = new Target(gl, gl.RGBA8);
    const depth = gl.createRenderbuffer()!;
    let depthSize = '';
    const springs = [new Spring(), new Spring()];

    const paint = makeTexture(gl);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, paintMask());
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);

    const array = gl.createVertexArray();
    const buffer = gl.createBuffer();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices.byteLength, gl.DYNAMIC_DRAW);
    for (const [slot, offset] of [[0, 0], [1, 12], [2, 24]] as const) {
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot, 3, gl.FLOAT, false, STRIDE * 4, offset);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);

    const place = (m: Float32Array, [x, y, z]: V3) => {
      const cz = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
      const k = 1 / (-cz * 2 * HALF_VIEW);
      return {
        x: stage.aspect / 2 + (m[0]! * x + m[4]! * y + m[8]! * z + m[12]!) * k,
        y: 0.5 - (m[1]! * x + m[5]! * y + m[9]! * z + m[13]!) * k,
        depth: cz,
        k,
      };
    };

    const dress = ({ points, matrix: m }: Face, time: number) => {
      const size = Math.hypot(m[0]!, m[1]!, m[2]!) || 1;
      const turn = ([x, y, z]: V3): V3 => [(m[0]! * x + m[4]! * y + m[8]! * z) / size, (m[1]! * x + m[5]! * y + m[9]! * z) / size, (m[2]! * x + m[6]! * y + m[10]! * z) / size];
      // Nearer is smaller. Sixty centimetres either way is more than a head.
      const toDepth = (cz: number) => Math.max(-0.99, Math.min(0.99, (m[14]! - cz) / 60));
      let at = 0;
      const push = (x: number, y: number, z: number, n: V3, u: number, v: number, part: number) => {
        vertices.set([x, y, z, n[0], n[1], n[2], u, v, part], at);
        at += STRIDE;
      };
      for (let i = 0; i < mask.count; i++) {
        const base: V3 = [FACE_POINTS[i * 3]!, FACE_POINTS[i * 3 + 1]!, FACE_POINTS[i * 3 + 2]!];
        const low = place(m, base);
        const high = place(m, [base[0], base[1], base[2] + mask.lift[i]!]);
        push(points[i * 3]! + high.x - low.x, points[i * 3 + 1]! + high.y - low.y, toDepth(high.depth), turn(mask.normals[i]!), FACE_UV[i * 2]!, FACE_UV[i * 2 + 1]!, 0);
      }
      const head: V3 = [m[12]! / size + 9 * m[4]!, m[13]! / size + 9 * m[5]!, m[14]! / size + 9 * m[6]!];
      [-1, 1].forEach((side, ear) => {
        const bend = [...springs[ear]!.update(head, time)] as V3;
        // Every few seconds one ear flicks.
        const flick = Math.max(0, Math.sin(time * 0.9 + ear * 2.1) - 0.965) * 28;
        bend[0] += side * flick * Math.sin(time * 38);
        for (let j = 0; j <= EAR_UP; j++) {
          for (let i = 0; i <= EAR_ACROSS; i++) {
            const [s, t] = [(i / EAR_ACROSS) * 2 - 1, j / EAR_UP];
            const p = earSpot(side, s, t, bend);
            const n = cross(minus(earSpot(side, s + 0.02, t, bend), p), minus(earSpot(side, s, t + 0.02, bend), p));
            const q = place(m, p);
            push(q.x, q.y, toDepth(q.depth), turn(unit(side < 0 ? [-n[0], -n[1], -n[2]] : n)), s, t, 1);
          }
        }
      });
    };

    let flames: number[] = [];
    let head: { x: number; y: number; tall: number } | null = null;

    return {
      shader: shrineSource,
      prepare({ tracking: { face }, time }: EffectFrame) {
        target.size(stage.canvas.width, stage.canvas.height).bind();
        const wanted = `${target.width}x${target.height}`;
        if (depthSize !== wanted) {
          depthSize = wanted;
          gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
          gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, target.width, target.height);
          gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
        }
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        flames = [];
        head = null;
        if (!face) return;

        dress(face, time);
        gl.enable(gl.DEPTH_TEST);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, vertices);
        gl.bindVertexArray(array);
        program.use().set({ uView: stage.view }).texture('uPaint', paint);
        gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
        gl.bindVertexArray(null);
        gl.disable(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);

        const middle = place(face.matrix, [0, 1, 0]);
        head = { x: middle.x, y: middle.y, tall: 17.7 * middle.k };
        for (let i = 0; i < FLAMES; i++) {
          const a = (i / FLAMES) * Math.PI * 2 + time * 0.5;
          const p = place(face.matrix, [15.5 * Math.cos(a), 4.5 + 7 * Math.sin(i * 2.4 + time * 0.7), 12 * Math.sin(a) - 2]);
          flames.push(p.x, p.y, 1.55 * p.k * (0.85 + 0.25 * Math.sin(i * 3 + time * 2)), Math.sin(a) > 0 ? 1 : -1);
        }
      },
      uniforms: () => ({
        uCostumeView: stage.view,
        uHead: head ? [head.x, head.y] : [stage.aspect / 2, 0.45],
        uTall: head?.tall ?? 0.35,
        uFlame: flames.length ? flames : NO_FLAMES,
        uHasPerson: stage.hasPerson ? 1 : 0,
      }),
      textures: () => ({ uCostume: [target.texture], uPerson: [stage.person] }),
    };
  },
};
