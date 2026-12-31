import type { GL } from '../../render/gl';
import type { Stage } from '../../render/stage';
import type { Effect, EffectFrame, EffectKind } from '../effect';
import { Packed } from '../packed';
import { Base, type FigureFile } from './base';
import impactSource from './impact.glsl?raw';
import moonSource from './moon.glsl?raw';
import { oni as oniLook } from './oni';
import { Painter, type Look } from './painter';
import { Rig } from './rig';
import { sorcerer as sorcererLook } from './sorcerer';
import voidSource from './void.glsl?raw';

let base: Promise<Base> | null = null;
const loadBase = () => (base ??= Packed.load<FigureFile>('figure.bin').then((file) => new Base(file)));

/** Seconds that the entrance takes. */
const IMPACT = 0.15;

const character = (look: Look, scene: string) => (gl: GL, stage: Stage): Effect => {
  let painter: Painter | null = null;
  let rig: Rig | null = null;
  let appeared = -Infinity;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  loadBase().then(
    (loaded) => {
      painter = new Painter(gl, stage, loaded, look);
      rig = new Rig(loaded, look);
    },
    (error: unknown) => {
      base = null;
      console.warn('The character did not load.', error);
    },
  );
  return {
    // The impact has to know what the scene declares, so it goes in between.
    shader: scene.replace('vec3 effect(', `${impactSource}\nvec3 effect(`),
    hasHands: true,
    ownFlash: true,
    prepare({ tracking: { face, body }, view, time }: EffectFrame) {
      if (!painter || !rig) return;
      if (view.event === 'opened' && !calm.matches) appeared = time;
      const heights = view.corners.map(({ y }) => y).toSorted((a, b) => a - b);
      const top = (heights[0]! + heights[1]!) / 2;
      rig.update({ face, body, hands: view.hands, aspect: stage.aspect, top, full: view.fullness }, time);
      if (rig.presence > 0) painter.draw(rig, time);
    },
    uniforms: ({ time }) => ({
      uImpact: painter && rig?.presence ? Math.max(0, 1 - (time - appeared) / IMPACT) : 0,
      uFigureView: stage.view,
      uPresence: painter ? (rig?.presence ?? 0) : 0,
      uHead: rig ? [rig.head.x, rig.head.y] : [stage.aspect / 2, 0.45],
      uEyes: rig ? rig.eyes.flatMap(({ x, y }) => [x, y]) : [0, 0, 0, 0],
      uSize: rig?.perCentimetre ?? 0.01,
      uPower: rig?.power ?? 0,
    }),
    textures: () => ({ uFigure: [painter?.target.texture ?? null], uAura: [painter?.small.texture ?? null] }),
  };
};

export const sorcerer: EffectKind = {
  id: 'sorcerer',
  name: 'Sorcerer',
  hint: 'Anime: silver hair, burning eyes and an endless void',
  needs: ['face', 'body'],
  create: character(sorcererLook, voidSource),
};

export const oni: EffectKind = {
  id: 'oni',
  name: 'Oni',
  hint: 'Anime: horns, war paint and a blood-red moon',
  needs: ['face', 'body'],
  create: character(oniLook, moonSource),
};
