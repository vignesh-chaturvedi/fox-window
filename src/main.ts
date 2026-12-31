import { DemoSource } from './app/demo';
import { LiveSource } from './app/live';
import { Player } from './app/player';
import { CameraError, openCamera, type CameraProblem } from './camera';
import { EFFECTS, effectById } from './effects';
import type { EffectKind } from './effects/effect';
import type { FrameView } from './gesture/frame-tracker';
import { Coach } from './show/coach';
import { Concert } from './show/concert';
import { Director } from './show/director';
import { Trackers } from './tracking/trackers';
import { BeatPanel } from './ui/beat-panel';
import { calm, find, flag, memory, say, wait } from './ui/dom';
import { Gallery } from './ui/gallery';
import { SettingsPanel } from './ui/settings-panel';
import { StringsPanel } from './ui/strings-panel';
import { Studio } from './ui/studio';

const SORRY: Record<CameraProblem, string> = {
  denied: 'The camera is blocked. Allow it for this page in your browser, then try again.',
  missing: 'No camera found. Connect one, then try again.',
  busy: 'Another app is using the camera. Close that app, then try again.',
  insecure: 'Browsers only share the camera with secure pages. Open this page over https.',
  unknown: 'The camera did not start. Try again.',
};
/** Seconds after which an open window is no accident. */
const PURPOSE = 3;
/** Seconds without a mouse or key before the buttons step aside. */
const IDLE = 1.6;

const root = document.documentElement;
const [open, pause, problem, hint, caption] = [find<HTMLButtonElement>('open'), find('pause'), find('problem'), find('hint'), find('caption')];

/** Something this page cannot work without is gone. */
const giveUp = (text: string) => {
  root.dataset.mode = 'welcome';
  say(problem, text);
  say(open, 'Reload the page');
  open.disabled = false;
  open.onclick = () => location.reload();
};

/** Names the effect for a moment, in large letters over the picture. */
const tell = ({ name, hint: line }: EffectKind) => {
  say(caption.firstElementChild as HTMLElement, name);
  say(caption.lastElementChild as HTMLElement, line);
  // Reading the size makes the animation start over.
  caption.classList.remove('told');
  void caption.offsetWidth;
  caption.classList.add('told');
};

const run = (player: Player) => {
  const director = new Director(EFFECTS, player.effect);
  const gallery = new Gallery(EFFECTS, (kind) => {
    if (director.onTheBeat) beat.set(false);
    director.choose(kind);
  });
  const beat = new BeatPanel(director, () => plan());
  const concert = new Concert(player, director, EFFECTS);
  const studio = new Studio(player, () => still(false), () => {
    concert.wake();
    return concert.band.stream;
  });
  let trackers: Trackers | null = null;
  let live: LiveSource | null = null;
  let coach = new Coach();

  /** Tells the player what may come next, so cuts on the beat have no gaps. */
  const plan = () => {
    player.deck = director.onTheBeat || concert.wantsWorlds ? EFFECTS : [];
    player.upcoming = director.onTheBeat ? director.next : null;
  };
  director.onChange = (kind) => {
    player.effect = kind;
    gallery.mark(kind);
    if (live && !director.onTheBeat && !concert.isCutting) tell(kind);
    plan();
  };
  director.onBeat = () => player.stage.flash();
  const strings = new StringsPanel(concert, player, () => {
    if (player.paused) still(false);
    plan();
  });
  gallery.mark(director.current);

  const showDemo = () => {
    live = null;
    root.dataset.mode = 'welcome';
    say(hint, '');
    settings.demo();
    strings.reset();
    player.use((stage, give) => (concert.demo = new DemoSource(stage, give)));
  };

  const showCamera = async (id?: string) => {
    open.disabled = true;
    say(open, 'Waiting for the camera');
    say(problem, '');
    // Trackers load while the person decides whether to allow the camera.
    trackers ??= new Trackers();
    try {
      const camera = await openCamera(id ?? memory.get('camera'));
      memory.set('camera', camera.id);
      camera.onEnd = () => {
        showDemo();
        say(problem, 'The camera stopped. Connect it again, then try once more.');
      };
      player.paused = false;
      concert.demo = null;
      const song = strings.current;
      player.use((stage, give) => (live = new LiveSource(stage, camera, trackers!, give)));
      coach = new Coach();
      root.dataset.mode = 'live';
      // A song that was picked before the camera was on is still wanted.
      strings.put(song);
      await settings.live(camera.id, camera.facesYou);
    } catch (error) {
      if (!(error instanceof CameraError)) console.error(error);
      if (live) showDemo();
      say(problem, SORRY[error instanceof CameraError ? error.problem : 'unknown']);
    }
    open.disabled = false;
    say(open, 'Use my camera');
  };
  const settings = new SettingsPanel(player, director, {
    open: (id) => void showCamera(id),
    close: () => showDemo(),
    mirror: (on) => {
      if (live) live.mirror = on;
      player.fit();
    },
  });

  const still = (on: boolean) => {
    player.paused = on;
    say(pause, on ? 'Play the demo' : 'Pause the demo');
  };
  const useCamera = () => {
    concert.wake();
    void showCamera();
  };
  open.addEventListener('click', useCamera);
  find('concert-open').addEventListener('click', useCamera);
  pause.addEventListener('click', () => still(!player.paused));

  // Strings can be plucked, stretched and drawn with a mouse, too. A finger on the screen plucks and stretches.
  const { stage, strings: air } = player;
  let pointer: { x: number; y: number; time: number } | null = null;
  const placeOf = ({ clientX, clientY, timeStamp }: PointerEvent) => {
    const box = stage.canvas.getBoundingClientRect();
    const [x, y, width, height] = stage.view;
    return { x: x + ((clientX - box.x) / box.width) * width, y: y + ((clientY - box.y) / box.height) * height, time: timeStamp / 1000 };
  };
  const mark = () => (stage.canvas.style.cursor = air.mouse === 'holds' ? 'grabbing' : air.mouse === 'near' ? 'grab' : air.isOpen ? 'crosshair' : '');
  stage.canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !air.press((pointer = placeOf(event)), event.pointerType === 'mouse')) return;
    concert.wake();
    stage.canvas.setPointerCapture(event.pointerId);
    mark();
  });
  stage.canvas.addEventListener('pointermove', (event) => {
    const next = placeOf(event);
    if (pointer) air.drag(pointer, next, next.time, next.time - pointer.time);
    pointer = next;
    mark();
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave'] as const)
    stage.canvas.addEventListener(type, (event) => {
      air.lift(event.timeStamp / 1000);
      if (type !== 'pointerup') pointer = null;
      mark();
    });

  let touched = 0;
  const touch = () => (touched = performance.now() / 1000);
  for (const type of ['pointermove', 'pointerdown', 'keydown', 'focusin']) addEventListener(type, touch, { passive: true });

  const frames: number[] = [];
  let pictures = { count: 0, since: 0, rate: 0 };
  const measure = (time: number) => {
    frames.push(time);
    while (frames[0]! < time - 1) frames.shift();
    if (time - pictures.since < 0.5) return;
    const { picture } = player.stage;
    pictures = { count: picture, since: time, rate: (picture - pictures.count) / (time - pictures.since) };
    const { width, height } = player.stage.canvas;
    const lines = [`drawing   ${frames.length} a second, ${width} x ${height}`, `pictures  ${pictures.rate.toFixed(0)} a second`];
    if (live && trackers) for (const { kind, processor, ms } of trackers.paces) lines.push(`${kind.padEnd(9)} ${ms.toFixed(0)} ms, ${processor}`);
    say(find('timings'), lines.join('\n'));
  };

  let hadWorlds = false;
  let held = 0;
  player.onFrame = (view: FrameView, time: number) => {
    director.watch(view, time);
    concert.tick(time);
    strings.watch();
    if (concert.wantsWorlds !== hadWorlds) {
      hadWorlds = concert.wantsWorlds;
      plan();
    }
    root.dataset.phase = view.phase;
    const { lines, grips } = player.strings;
    const busy = view.phase === 'open' || view.phase === 'full' || lines.length > 0;
    // Someone who holds a window for a while does not want strings any more.
    if (view.phase !== 'open' || lines.length) held = time;
    else if (time - held > PURPOSE) player.strings.isInvited = false;
    flag('strings', player.strings.isOpen);
    flag('quiet', live !== null && busy && time - touched > IDLE && !document.querySelector(':popover-open'));
    if (live && trackers) {
      if (trackers.failed) say(hint, 'Hand tracking did not start. Reload the page to try again.');
      else if (!trackers.handsReady) say(hint, 'Getting ready');
      else say(hint, coach.watch(view, player.hands, time, { isInvited: player.strings.isInvited, pinching: grips.filter(Boolean).length, up: lines.length, made: concert.made, plucked: concert.plucked }) ?? '');
    }
    if (!find('timings').hidden) measure(time);
  };

  const keys: Record<string, () => void> = {
    ' ': () => director.choose(director.next),
    p: () => void studio.photo(),
    r: () => void studio.record(),
    t: () => beat.tap(),
    m: () => strings.toggle(),
    w: () => strings.fill(),
    x: () => strings.takeDown(),
    f: () => find('expand').click(),
  };
  addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && studio.cancel()) return;
    const target = event.target as HTMLElement;
    const typing = target.closest('select, input, textarea, dialog');
    // A focused button keeps the space bar to itself.
    if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || typing || (event.key === ' ' && target.closest('button, a'))) return;
    const effect = /^\d$/.test(event.key) ? EFFECTS[(Number(event.key) + 9) % 10] : undefined;
    const act = effect ? () => director.choose(effect) : keys[event.key.toLowerCase()];
    if (!act) return;
    event.preventDefault();
    act();
  });

  const expand = find('expand');
  expand.hidden = !document.fullscreenEnabled;
  expand.addEventListener('click', () => void (document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen()));

  player.stage.canvas.addEventListener('webglcontextlost', () => giveUp('The graphics chip stopped answering. Reload the page to go on.'));

  showDemo();
  // People who asked for less movement see it work once, and then a still.
  if (calm()) void wait(2.4).then(() => live || still(true));

  if (import.meta.env.DEV) Object.assign(window, { player, director, concert, strings, EFFECTS, trackers: () => trackers });
};

try {
  const asked = effectById(new URLSearchParams(location.search).get('effect'));
  run(new Player(find<HTMLCanvasElement>('stage'), asked ?? EFFECTS[0]!));
} catch (error) {
  console.error(error);
  giveUp('This browser cannot draw the window. It needs WebGL2, which every current browser has.');
}
