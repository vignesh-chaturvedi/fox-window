import { eachPicture, type Camera } from '../camera';
import type { EffectKind } from '../effects/effect';
import type { Slot, Stage } from '../render/stage';
import type { Picture } from '../tracking/messages';
import { toBody, toFace, toHands } from '../tracking/picture-space';
import type { Seen, Trackers } from '../tracking/trackers';
import type { Body, Face } from '../tracking/types';
import type { Moment, Source } from './source';

/** For pictures that nobody tracks. The other two take turns being tracked. */
const UNTRACKED: Slot = 2;

/**
 * The camera, joined with the trackers.
 *
 * While hands are in view or a window is open, a picture is held back until its
 * own result is ready, so the window sits exactly on the fingertips. Otherwise
 * there is nothing to line up, and every picture is shown at once.
 */
export class LiveSource implements Source {
  readonly aspect: number;
  mirror: boolean;
  private readonly unhook: () => void;
  private locked = false;
  private active = false;
  /** A picture came in while the trackers were still busy with the last one. */
  private missed = false;
  private tracked: Slot = 0;
  private count = 0;
  private face: Face | null = null;
  private body: Body | null = null;

  constructor(
    private readonly stage: Stage,
    private readonly camera: Camera,
    private readonly trackers: Trackers,
    private readonly give: (moment: Moment) => void,
  ) {
    const { video, facesYou } = camera;
    this.aspect = video.videoWidth / video.videoHeight;
    this.mirror = facesYou;
    trackers.onSeen = (seen) => this.seen(seen);
    trackers.onBody = (body) => (this.body = toBody(body, this.aspect, this.mirror));
    trackers.onLate = (late) => this.learn(late, true);
    this.unhook = eachPicture(video, () => void this.look());
  }

  serve({ needs, heavy = false }: Pick<EffectKind, 'needs' | 'heavy'>) {
    this.trackers.spareGraphics = heavy;
    this.trackers.want(needs);
    if (!needs.includes('face')) this.face = null;
    if (!needs.includes('body')) this.body = null;
    if (!needs.includes('person')) this.stage.setPerson(null);
  }

  watch(active: boolean) {
    this.active = active;
    this.trackers.handsOnly = !active;
  }

  stop() {
    this.unhook();
    this.trackers.onSeen = () => {};
    this.trackers.onBody = () => {};
    this.trackers.onLate = () => {};
    this.camera.stop();
  }

  private async look() {
    const { trackers, stage, locked } = this;
    const time = performance.now() / 1000;
    trackers.check(time);
    if (!trackers.free && locked) {
      this.missed = true;
      return;
    }
    // One frozen picture for the screen and for every tracker.
    const picture = await freeze(this.camera.video);
    if (!trackers.free) {
      stage.store(UNTRACKED, picture);
      stage.show(UNTRACKED);
      picture.close();
      return;
    }
    this.tracked = this.tracked === 0 ? 1 : 0;
    stage.store(this.tracked, picture);
    if (!locked) stage.show(this.tracked);
    await trackers.offer(++this.count, time, () => copy(picture));
    picture.close();
  }

  /** A tracker that skipped a picture leaves its last answer in place. */
  private learn({ face, person }: Pick<Seen, 'face' | 'person'>, isLate = false) {
    if (face !== undefined) this.face = toFace(face, this.aspect, this.mirror);
    if (person) this.stage.setPerson(person, isLate);
  }

  private seen(seen: Seen) {
    const { stage, aspect, mirror } = this;
    const { time, hands } = seen;
    const found = hands ? toHands(hands, aspect, mirror) : [];
    this.locked = found.length > 0 || this.active;
    if (this.locked) stage.show(this.tracked);
    this.learn(seen);
    this.give({ time, hands: found, face: this.face, body: this.body });
    // Waiting for the next picture would waste most of a camera frame.
    if (this.missed) {
      this.missed = false;
      void this.look();
    }
  }
}

const freeze = (video: HTMLVideoElement): Picture | Promise<Picture> => {
  if (!('VideoFrame' in window)) return createImageBitmap(video);
  const frame = new VideoFrame(video);
  if (frame.codedWidth === frame.displayWidth && frame.codedHeight === frame.displayHeight) return frame;
  // The camera's own size is not the one we were promised, and the browser
  // scales on the way to the screen. MediaPipe misses that and only looks at one
  // corner of such a frame, so it gets a plain picture instead.
  return createImageBitmap(frame).finally(() => frame.close());
};

const copy = (picture: Picture): Picture | Promise<Picture> =>
  'clone' in picture ? picture.clone() : createImageBitmap(picture);
