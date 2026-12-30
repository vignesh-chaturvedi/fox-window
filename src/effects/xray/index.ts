import { OneEuro } from '../../gesture/one-euro';
import { measureHand } from '../../gesture/hand';
import { SmoothTarget, type GL } from '../../render/gl';
import type { Stage } from '../../render/stage';
import type { Effect, EffectFrame, EffectKind } from '../effect';
import { invert, measureFace } from './fit';
import { elbowOf, placeForearm, placeHand, placeHead, placeTorso, type Placed } from './pose';
import { Skeleton } from './skeleton';
import filmSource from './xray.glsl?raw';

/** How far a jaw swings when the tracker says it is wide open, in radians. */
const WIDEST = 0.5;
/** Teeth hardly ever touch while the lips are closed. */
const AT_REST = 0.015;

const load = async () => {
  const response = await fetch(new URL('models/skeleton.bin', document.baseURI));
  if (!response.ok) throw new Error(`The server answered ${response.status}`);
  return response.arrayBuffer();
};

export const xray: EffectKind = {
  id: 'xray',
  name: 'X-ray',
  hint: 'Real bones, from your jaw to your fingertips',
  needs: ['face', 'person', 'body'],
  create(gl: GL, stage: Stage): Effect {
    let skeleton: Skeleton | null = null;
    load().then(
      (file) => (skeleton = new Skeleton(gl, file)),
      (error: unknown) => console.warn('The skeleton did not load.', error),
    );
    const target = new SmoothTarget(gl, gl.R16F);
    const fit = new OneEuro(4, { minCutoff: 0.7, beta: 2, speedCutoff: 1 });
    const jaw = new OneEuro(1, { minCutoff: 5, beta: 6, speedCutoff: 2 });

    return {
      shader: filmSource,
      prepare({ tracking: { face, body }, view, time }: EffectFrame) {
        const { width, height } = stage.canvas;
        target.size(width, height).bind();
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        if (skeleton) {
          const placed: Placed[] = [];
          if (face) {
            const shape = fit.filter(measureFace(face, invert(face.matrix), stage.aspect), time);
            const [open = 0] = jaw.filter([AT_REST + WIDEST * face.mood.jawOpen], time);
            placed.push(...placeHead(skeleton, face, [...shape], open));
          }
          placed.push(...placeTorso(skeleton, body, face, stage.aspect));
          for (const hand of view.hands) {
            placed.push(...placeHand(skeleton, hand), placeForearm(skeleton, hand, elbowOf(hand.points[0]!, measureHand(hand).palm, body)));
          }

          // Only the part under the window is ever seen, so only draw that.
          const [vx, vy, vw, vh] = stage.view;
          const xs = view.corners.map((p) => ((p.x - vx) / vw) * width);
          const ys = view.corners.map((p) => (1 - (p.y - vy) / vh) * height);
          const [left, bottom] = [Math.max(0, Math.floor(Math.min(...xs)) - 2), Math.max(0, Math.floor(Math.min(...ys)) - 2)];
          gl.enable(gl.SCISSOR_TEST);
          gl.scissor(left, bottom, Math.max(0, Math.ceil(Math.max(...xs)) + 2 - left), Math.max(0, Math.ceil(Math.max(...ys)) + 2 - bottom));
          gl.enable(gl.BLEND);
          gl.blendFunc(gl.ONE, gl.ONE);
          skeleton.begin(stage.view, stage.aspect);
          for (const [name, placing] of placed) skeleton.draw(name, placing);
          skeleton.end();
          gl.disable(gl.BLEND);
          gl.disable(gl.SCISSOR_TEST);
        }
        target.resolve();
        // Smaller copies tell how bright the surroundings of each spot are.
        gl.bindTexture(gl.TEXTURE_2D, target.texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.generateMipmap(gl.TEXTURE_2D);
      },
      uniforms: () => ({ uBonesView: stage.view, uHasPerson: stage.hasPerson ? 1 : 0 }),
      textures: () => ({ uBones: [target.texture], uPerson: [stage.person] }),
    };
  },
};
