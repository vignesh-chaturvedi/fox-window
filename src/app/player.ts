import type { EffectKind } from '../effects/effect';
import { FrameTracker, type FrameView } from '../gesture/frame-tracker';
import { centre } from '../gesture/geometry';
import { Stage } from '../render/stage';
import { share } from '../strings/share';
import { Strings } from '../strings/strings';
import { StringsView } from '../strings/view';
import type { Moment, Source } from './source';

const NOTHING: Moment = { time: 0, hands: [], face: null, body: null };

/** Most pixels along the short side. More than any laptop screen shows. */
const MOST = 1440;
/** Clips come out in the size that every other video has. */
const CLIP = 1080;
/** Shares of the full detail, for devices that cannot keep up. */
const DETAIL = [1, 0.75, 0.56, 0.42] as const;
/** Slower than this many seconds per frame is worth fixing. */
const SLOW = 1 / 45;
/** Seconds the picture takes to follow the person when its sides are cut off. */
const FOLLOW = 0.55;
/** Strings stand out better when the room behind them is a little darker. */
const DIM = 0.7;

/** Width over height of each format. `full` is everything the camera sees. */
const SHAPES = { full: Number.POSITIVE_INFINITY, post: 4 / 5, tall: 9 / 16 } as const;
export type Format = keyof typeof SHAPES;

/** Joins a source, the gesture and an effect, and draws them on every refresh. */
export class Player {
  readonly stage: Stage;
  readonly gesture = new FrameTracker();
  readonly strings = new Strings();
  readonly stringsView: StringsView;
  /** Called after each drawn frame. */
  onFrame: (view: FrameView, time: number) => void = () => {};
  private recording = false;
  /** Hands that hold a window have no finger free to play with. */
  private holdsWindow = false;
  /** Set to stop all movement. The last picture stays. */
  paused = false;

  private source: Source | null = null;
  private moment = NOTHING;
  private shape: Format = 'full';
  private middle = 0;
  private last = 0;
  private readonly photos: ((photo: Blob | null) => void)[] = [];

  /** The effect that was asked for. The old one stays until it is built. */
  private wanted: EffectKind;
  /** An effect that will come on soon, and may prepare for it. */
  private soon: EffectKind | null = null;
  /** Effects that may be needed at any moment. */
  private ready: readonly EffectKind[] = [];

  private detail = 0;
  private gaps: number[] = [];
  /** Time per frame before the last step down, to see if that helped. */
  private before = 0;
  private settled = false;

  constructor(
    canvas: HTMLCanvasElement,
    private shown: EffectKind,
  ) {
    this.wanted = shown;
    this.stage = new Stage(canvas);
    this.stringsView = new StringsView(this.stage.gl);
    this.stage.above = (ink, frame) => this.stringsView.draw(ink, this.strings, frame);
    const next = (now: number) => {
      // While paused, only a newly picked effect is worth drawing.
      if (!this.paused) this.draw(now / 1000);
      else if (this.shown !== this.wanted) this.draw(this.last);
      requestAnimationFrame(next);
    };
    requestAnimationFrame(next);
    addEventListener('resize', () => this.steady || this.fit());
  }

  get effect() {
    return this.wanted;
  }
  set effect(kind: EffectKind) {
    this.wanted = kind;
    this.serve();
  }

  /** Name the effect that comes next, if it is known, so it can start without a gap. */
  set upcoming(kind: EffectKind | null) {
    if (this.soon === kind) return;
    this.soon = kind;
    this.serve();
  }

  /**
   * Name every effect that may come up shortly. Their trackers then keep running,
   * instead of starting and stopping with each cut.
   */
  set deck(kinds: readonly EffectKind[]) {
    if (this.ready === kinds) return;
    this.ready = kinds;
    this.serve();
  }

  /** Set while a clip is recorded. The size is then fixed, whatever the screen does. */
  get steady() {
    return this.recording;
  }
  set steady(on: boolean) {
    this.recording = on;
    this.fit();
  }

  get format() {
    return this.shape;
  }
  set format(format: Format) {
    this.shape = format;
    this.fit();
  }

  /** Does an effect fill the whole picture? */
  isFull = false;

  /** Fills it, or shows the camera again. */
  fill(on: boolean) {
    this.gesture.takeOver(on);
  }

  /** The middle of the face, if there is one. */
  get face() {
    const points = this.moment.face?.points;
    return points ? { x: points[168 * 3]!, y: points[168 * 3 + 1]! } : null;
  }

  /** How many hands are in the picture. */
  get hands() {
    return this.moment.hands.length;
  }

  /** Switches to another source. `make` gets what it needs to report back. */
  use(make: (stage: Stage, give: (moment: Moment) => void) => Source) {
    this.source?.stop();
    this.gesture.reset();
    this.strings.reset();
    this.moment = NOTHING;
    this.stage.setPerson(null);
    this.stage.scene++;
    this.source = make(this.stage, (moment) => {
      this.moment = moment;
      share(this.gesture, this.strings, moment.hands, moment.time, this.holdsWindow);
    });
    this.serve();
    this.settled = false;
    this.gaps = [];
    this.fit();
  }

  /** The next drawn frame, as a file. */
  photo(): Promise<Blob | null> {
    return new Promise((resolve) => {
      this.photos.push(resolve);
      // Nothing is drawn while paused, so the wait would never end.
      if (this.paused) this.draw(this.last);
    });
  }

  private serve() {
    const kinds = [this.wanted, ...this.ready, ...(this.soon ? [this.soon] : [])];
    for (const kind of kinds) this.stage.effect(kind);
    this.source?.serve([...new Set(kinds.flatMap(({ needs }) => needs))]);
  }

  /** Shapes the drawing like the source or a phone, with an even number of pixels. */
  fit() {
    const { stage, source } = this;
    if (!source) return;
    stage.aspect = source.aspect;
    stage.mirror = source.mirror;
    const shape = Math.min(SHAPES[this.shape], source.aspect);
    const { canvas } = stage;
    // One drawn pixel for every real pixel of the screen, so nothing is scaled.
    const [wide, tall] = [innerWidth, innerHeight];
    const shown = Math.min(shape >= 1 ? wide / shape : wide, shape >= 1 ? tall : tall * shape);
    const full = Math.min(MOST, Math.max(600, Math.round(shown * devicePixelRatio)));
    const short = this.steady ? CLIP : full * DETAIL[this.detail]!;
    canvas.style.setProperty('--shape', String(shape));
    const [w, h] = shape >= 1 ? [short * shape, short] : [short, short / shape];
    stage.resize(Math.round(w / 2) * 2, Math.round(h / 2) * 2);
    // Stretching past the edges means the camera's edges, not those of a crop.
    this.gesture.bounds = [0, 0, source.aspect, 1];
    this.middle = source.aspect / 2;
    this.follow(0);
  }

  /** Keeps the person in the middle when the format cuts off the sides. */
  private follow(dt: number) {
    const { stage, moment } = this;
    // Strings hang still, so the picture around them must not move either.
    if (this.strings.lines.length && dt) return;
    const { hands, face } = moment;
    const at = hands.length === 2 ? centre(hands.map(({ points }) => points[9]!)).x : (face?.points[3] ?? stage.aspect / 2);
    this.middle += (at - this.middle) * (1 - Math.exp(-dt / FOLLOW));
    stage.lookAt(this.middle);
  }

  private draw(time: number) {
    const { source, stage, gesture } = this;
    const dt = time - this.last;
    this.last = time;
    if (!source) return;
    if (this.shown !== this.wanted && stage.isReady(this.wanted)) this.shown = this.wanted;
    source.tick?.(time);
    this.follow(Math.min(dt, 0.1));
    const view = gesture.tick(time);
    this.holdsWindow = view.phase === 'open';
    this.isFull = view.phase === 'full';
    stage.light += ((this.strings.lines.length ? DIM : 1) - stage.light) * (1 - Math.exp(-Math.min(dt, 0.1) / 0.12));
    source.watch(view.phase !== 'searching');
    const frame = { view, tracking: this.moment, time };
    if (this.soon && this.soon !== this.shown && view.openness > 0) stage.warm(this.soon, frame);
    stage.render(this.shown, frame);
    // A canvas forgets its picture after the frame, so photos are taken here.
    for (const give of this.photos.splice(0)) stage.canvas.toBlob(give, 'image/jpeg', 0.94);
    this.keepUp(dt);
    this.onFrame(view, time);
  }

  /** Draws fewer pixels on devices that cannot keep up. */
  private keepUp(dt: number) {
    if (this.settled || this.steady || dt > 0.25) return;
    this.gaps.push(dt);
    if (this.gaps.length < 90) return;
    const typical = this.gaps.toSorted((a, b) => a - b)[45]!;
    this.gaps = [];
    if (this.before && typical > this.before * 0.85) {
      // Fewer pixels did not help, so something else sets the pace.
      this.detail--;
      this.settled = true;
      this.fit();
    } else if (typical > SLOW && this.detail < DETAIL.length - 1) {
      this.before = typical;
      this.detail++;
      this.fit();
    } else this.before = 0;
  }
}
