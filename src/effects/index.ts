import { oni, sorcerer } from './anime';
import type { EffectKind } from './effect';
import { indigo } from './indigo';
import { kitsune } from './kitsune';
import { manga } from './manga';
import { neon } from './neon';
import { past } from './past';
import { rain } from './rain';
import { thermal } from './thermal';
import { vanish } from './vanish';
import { xray } from './xray';

/** Every effect, in the order of the menu. */
export const EFFECTS: readonly EffectKind[] = [xray, sorcerer, oni, kitsune, manga, neon, thermal, vanish, past, rain, indigo];

export const effectById = (id: string | null) => EFFECTS.find((kind) => kind.id === id);
