import { DemoSource } from './app/demo';
import { LiveSource } from './app/live';
import { Player } from './app/player';
import { CameraError, openCamera, type CameraProblem } from './camera';
import { EFFECTS, effectById } from './effects';
import { Trackers } from './tracking/trackers';

const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const SORRY: Record<CameraProblem, string> = {
  denied: 'The camera is blocked. Allow it in the address bar, then try again.',
  missing: 'No camera found. Plug one in, then try again.',
  busy: 'Another app is using the camera. Close it, then try again.',
  insecure: 'Browsers only allow the camera on https pages.',
  unknown: 'The camera did not start. Try again.',
};

const asked = new URLSearchParams(location.search).get('effect');
const player = new Player(find<HTMLCanvasElement>('stage'), effectById(asked) ?? EFFECTS[0]!);
player.use((stage, give) => new DemoSource(stage, give));

const [welcome, open, note] = [find('welcome'), find<HTMLButtonElement>('open'), find('note')];
let trackers: Trackers | null = null;

open.addEventListener('click', async () => {
  open.disabled = true;
  trackers ??= new Trackers();
  try {
    const camera = await openCamera();
    player.use((stage, give) => new LiveSource(stage, camera, trackers!, give));
    welcome.hidden = true;
  } catch (error) {
    note.textContent = SORRY[error instanceof CameraError ? error.problem : 'unknown'];
  }
  open.disabled = false;
});

// Lets tests look inside.
if (import.meta.env.DEV) Object.assign(window, { player, trackers: () => trackers, EFFECTS });
