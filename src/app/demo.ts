import { Performer } from '../demo/performer';
import type { EffectKind } from '../effects/effect';
import type { Hand } from '../gesture/hand';
import type { Stage } from '../render/stage';
import type { Moment, Source } from './source';

const SIZE = { width: 1600, height: 900 };
const CUT_OUT = { width: 480, height: 270 };

const sheet = ({ width, height }: { width: number; height: number }) => {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  return canvas.getContext('2d')!;
};

/** The drawn performer. It knows where its own hands are, so nothing is tracked. */
export class DemoSource implements Source {
  readonly aspect = SIZE.width / SIZE.height;
  readonly mirror = false;
  private readonly performer = new Performer(this.aspect);
  private readonly paper = sheet(SIZE);
  private readonly cutOut = sheet(CUT_OUT);
  /** What the hands do instead of opening windows, if anything. */
  hands: ((time: number) => Hand[]) | null = null;
  private wantsPerson = false;
  private began = Number.NaN;
  private last = 0;

  constructor(
    private readonly stage: Stage,
    private readonly give: (moment: Moment) => void,
  ) {}

  serve(needs: EffectKind['needs']) {
    this.wantsPerson = needs.includes('person');
    if (!this.wantsPerson) this.stage.setPerson(null);
    // An effect that is picked while the demo is paused needs a picture too.
    this.last = 0;
  }

  watch() {}
  stop() {}

  tick(time: number) {
    if (Number.isNaN(this.began)) this.began = time;
    // Screens that refresh faster than 60 times a second gain nothing here.
    if (time - this.last < 1 / 70) return;
    this.last = time;
    const { stage, performer, paper, cutOut } = this;
    const scene = performer.pose(time - this.began, this.hands?.(time));
    performer.draw(paper, scene);
    stage.store(0, paper.canvas);
    stage.show(0);
    if (this.wantsPerson) {
      performer.drawMask(cutOut, scene);
      stage.setPerson(cutOut.canvas);
    }
    this.give({ time, hands: scene.hands, face: scene.face, body: scene.body });
  }
}
