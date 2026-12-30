import type { EffectKind } from '../effects/effect';
import { calm, find } from './dom';

/** The row of effects to pick from. */
export class Gallery {
  private readonly buttons = new Map<EffectKind, HTMLButtonElement>();

  constructor(effects: readonly EffectKind[], pick: (kind: EffectKind) => void) {
    for (const kind of effects) {
      const button = document.createElement('button');
      button.type = 'button';
      button.title = kind.hint;
      button.ariaPressed = 'false';
      const picture = new Image(52, 52);
      picture.src = new URL(`effects/${kind.id}.webp`, document.baseURI).href;
      picture.alt = '';
      button.append(picture, kind.name);
      button.addEventListener('click', () => pick(kind));
      this.buttons.set(kind, button);
    }
    find('gallery').append(...this.buttons.values());
  }

  mark(current: EffectKind) {
    for (const [kind, button] of this.buttons) button.ariaPressed = String(kind === current);
    this.buttons.get(current)?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: calm() ? 'instant' : 'smooth' });
  }
}
