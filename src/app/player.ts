import type { EffectKind } from '../effects/effect';
import { FrameTracker, type FrameView } from '../gesture/frame-tracker';
import { Stage } from '../render/stage';
import type { Moment, Source } from './source';

const NOTHING: Moment = { time: 0, hands: [], face: null, body: null };
/** Pixels along the short side of the drawing. */
const DETAIL = 1080;

/** Joins a source, the gesture and an effect, and draws them on every refresh. */
export class Player {
  readonly stage: Stage;
  readonly gesture = new FrameTracker();
  /** Called after each drawn frame. */
  onFrame: (view: FrameView, time: number) => void = () => {};

  private source: Source | null = null;
  private moment = NOTHING;
  private picture = 0;

  constructor(
    canvas: HTMLCanvasElement,
    private kind: EffectKind,
  ) {
    this.stage = new Stage(canvas);
    const next = (now: number) => {
      this.draw(now / 1000);
      requestAnimationFrame(next);
    };
    requestAnimationFrame(next);
  }

  get effect() {
    return this.kind;
  }

  set effect(kind: EffectKind) {
    this.kind = kind;
    this.stage.effect(kind);
    this.source?.want(kind.needs);
  }

  /** Switches to another source. `make` gets what it needs to report back. */
  use(make: (stage: Stage, give: (moment: Moment) => void) => Source) {
    this.source?.stop();
    this.gesture.release();
    this.moment = NOTHING;
    const source = make(this.stage, (moment) => this.take(moment));
    this.source = source;
    this.stage.aspect = source.aspect;
    this.stage.mirror = source.mirror;
    source.want(this.kind.needs);
    this.fit();
  }

  /** Shapes the drawing like the source, with an even number of pixels. */
  private fit() {
    const { aspect } = this.stage;
    const [w, h] = aspect >= 1 ? [DETAIL * aspect, DETAIL] : [DETAIL, DETAIL / aspect];
    this.stage.resize(Math.round(w / 2) * 2, Math.round(h / 2) * 2);
    this.gesture.bounds = this.stage.view;
  }

  private take(moment: Moment) {
    this.moment = moment;
    this.picture++;
    this.gesture.update(moment.hands, moment.time);
  }

  private draw(time: number) {
    const { source, stage, gesture } = this;
    if (!source) return;
    source.tick?.(time);
    const view = gesture.tick(time);
    source.watch(view.phase !== 'searching');
    stage.render(this.kind, { view, tracking: this.moment, time, picture: this.picture });
    this.onFrame(view, time);
  }
}
