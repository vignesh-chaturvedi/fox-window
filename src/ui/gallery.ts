import type { EffectKind } from '../effects/effect';
import { calm, find } from './dom';

/** The row of effects to pick from. */
export class Gallery {
  private readonly buttons = new Map<EffectKind, HTMLButtonElement>();
  private readonly row = find('gallery');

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
    this.row.append(...this.buttons.values());
  }

  mark(current: EffectKind) {
    for (const [kind, button] of this.buttons) button.ariaPressed = String(kind === current);
    const button = this.buttons.get(current)?.getBoundingClientRect();
    if (!button) return;
    // `scrollIntoView` would move everything around the row as well.
    const row = this.row.getBoundingClientRect();
    this.row.scrollBy({ left: button.x + button.width / 2 - row.x - row.width / 2, behavior: calm() ? 'instant' : 'smooth' });
  }
}
