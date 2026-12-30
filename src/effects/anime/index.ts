import { SoftLuma } from '../../render/blur';
import { Paint } from '../../render/paint';
import type { EffectKind } from '../effect';
import animeSource from './anime.glsl?raw';
import { AnimePortrait } from './portrait';

const load = async (possible: boolean) => {
  if (!possible) throw new Error('This device cannot draw into half floats');
  const response = await fetch(new URL('models/anime.bin', document.baseURI));
  if (!response.ok) throw new Error(`The server answered ${response.status}`);
  return new Uint16Array(await response.arrayBuffer());
};

export const anime: EffectKind = {
  id: 'anime',
  name: 'Anime',
  hint: 'You, drawn by a neural network',
  needs: ['face'],
  heavy: true,
  create(gl, stage) {
    const portrait = new AnimePortrait(gl, stage, load(stage.halfFloats));
    const paint = new Paint(gl, stage);
    const soft = new SoftLuma(gl, stage, [0.9, 1.7]);
    return {
      shader: animeSource,
      prepare({ tracking, time }) {
        paint.update();
        soft.update(720);
        portrait.update(tracking.face, time);
      },
      uniforms: () => {
        const { a, b, x, y } = portrait.crop;
        return { uCrop: [a, b, x, y], uPresence: portrait.presence };
      },
      textures: () => ({ uSoft: [soft.texture], uPaint: [paint.texture], uGain: [portrait.gain], uLift: [portrait.lift] }),
    };
  },
};
