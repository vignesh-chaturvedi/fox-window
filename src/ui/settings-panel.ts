import type { Format, Player } from '../app/player';
import { listCameras } from '../camera';
import type { Director } from '../show/director';
import { find } from './dom';

export interface CameraSwitch {
  /** Opens another camera. */
  open(id: string): void;
  close(): void;
  mirror(on: boolean): void;
}

export class SettingsPanel {
  private readonly cameras = find<HTMLSelectElement>('camera');
  private readonly close = find('close-camera');

  constructor(player: Player, director: Director, camera: CameraSwitch) {
    const changing = find<HTMLInputElement>('changing');
    changing.addEventListener('change', () => (director.changing = changing.checked));
    for (const choice of document.querySelectorAll<HTMLInputElement>('input[name="format"]')) {
      choice.addEventListener('change', () => (player.format = choice.value as Format));
    }
    const mirror = find<HTMLInputElement>('mirror');
    mirror.addEventListener('change', () => camera.mirror(mirror.checked));
    this.close.addEventListener('click', () => {
      find('settings').hidePopover();
      camera.close();
    });
    this.cameras.addEventListener('change', () => camera.open(this.cameras.value));
    const numbers = find<HTMLInputElement>('numbers');
    numbers.addEventListener('change', () => (find('timings').hidden = !numbers.checked));
  }

  /** Hides what only makes sense with a camera. */
  demo() {
    for (const id of ['mirror-field', 'camera-field', 'close-camera']) find(id).hidden = true;
  }

  /** Lists the cameras once one is open. Before that, browsers hide their names. */
  async live(id: string, mirrored: boolean) {
    find<HTMLInputElement>('mirror').checked = mirrored;
    find('mirror-field').hidden = this.close.hidden = false;
    const cameras = await listCameras();
    this.cameras.replaceChildren(...cameras.map((camera) => new Option(camera.name, camera.id, false, camera.id === id)));
    find('camera-field').hidden = cameras.length < 2;
  }
}
