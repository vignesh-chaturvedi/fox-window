import { oni, sorcerer } from './anime';
import { chrome } from './chrome';
import type { EffectKind } from './effect';
import { kitsune } from './kitsune';
import { manga } from './manga';
import { neon } from './neon';
import { past } from './past';
import { rain } from './rain';
import { scan } from './scan';
import { thermal } from './thermal';
import { xray } from './xray';

/** Every effect, in the order of the menu. */
export const EFFECTS: readonly EffectKind[] = [xray, sorcerer, oni, scan, kitsune, manga, neon, thermal, chrome, past, rain];

export const effectById = (id: string | null) => EFFECTS.find((kind) => kind.id === id);
