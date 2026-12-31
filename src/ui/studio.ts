import type { Player } from '../app/player';
import { canRecord, fileName, Recording } from '../show/capture';
import { find, flag, say, wait } from './dom';

/** Time to get both hands up. */
const COUNT = 3;
/** Seconds after which a recording ends by itself. */
const LONGEST = 60;

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** Photos and clips: the countdown, the recording, and what to do with it. */
export class Studio {
  private readonly count = find('countdown');
  private readonly clock = find('clock');
  private readonly dialog = find<HTMLDialogElement>('result');
  private readonly view = find('result-view');
  private recording: Recording | null = null;
  private counting: AbortController | null = null;
  private address = '';
  private wasPaused = false;

  /**
   * `resume` sets a paused demo going again, since a clip needs movement.
   * `listen` gives the sound of the strings, if this browser can play them.
   */
  constructor(
    private readonly player: Player,
    private readonly resume: () => void,
    private readonly listen: () => MediaStream | null,
  ) {
    find('photo').addEventListener('click', () => void this.photo());
    find('stop').addEventListener('click', () => void this.record());
    const record = find('record');
    record.hidden = !canRecord();
    record.addEventListener('click', () => void this.record());
    find('discard').addEventListener('click', () => this.dialog.close());
    this.dialog.addEventListener('close', () => this.putAway());
  }

  /** Nothing else should happen while someone is posing or looking at a result. */
  get busy() {
    return this.counting !== null || this.dialog.open;
  }

  async photo() {
    if (this.busy || this.recording || !(await this.countDown())) return;
    const photo = await this.player.photo();
    if (!photo) return;
    this.show(new File([photo], fileName(photo.type), { type: photo.type }));
  }

  /** Starts a recording, or ends the one that is running. */
  async record() {
    if (this.recording) return this.finish();
    if (this.busy || !canRecord()) return;
    // Sound may only start with a click, and the countdown comes after that.
    const sound = this.listen();
    if (!(await this.countDown())) return;
    if (this.player.paused) this.resume();
    this.player.steady = true;
    this.recording = new Recording(this.player.stage.canvas, sound);
    flag('recording', true);
    find('stop').focus();
    this.tick();
  }

  /** Stops a countdown. Returns false if there was none. */
  cancel() {
    if (!this.counting) return false;
    this.counting.abort(new Error('Cancelled'));
    return true;
  }

  private tick() {
    const { recording } = this;
    if (!recording) return;
    const seconds = Math.floor(recording.seconds);
    say(this.clock, clock(seconds));
    if (seconds >= LONGEST) void this.finish();
    else setTimeout(() => this.tick(), 250);
  }

  private async finish() {
    const { recording } = this;
    this.recording = null;
    flag('recording', false);
    say(this.clock, clock(0));
    const clip = await recording!.stop();
    this.player.steady = false;
    this.show(clip);
  }

  private async countDown() {
    this.counting = new AbortController();
    flag('counting', true);
    try {
      for (let left = COUNT; left > 0; left--) {
        // A new element each time, so that its animation starts again.
        this.count.replaceChildren(String(left));
        this.count.style.animation = 'none';
        void this.count.offsetWidth;
        this.count.style.animation = '';
        await wait(1, this.counting.signal);
      }
      return true;
    } catch {
      return false;
    } finally {
      this.count.replaceChildren();
      flag('counting', false);
      this.counting = null;
    }
  }

  private show(file: File) {
    this.address = URL.createObjectURL(file);
    const isPhoto = file.type.startsWith('image/');
    if (isPhoto) {
      const picture = new Image();
      picture.src = this.address;
      picture.alt = 'The photo you just took';
      this.view.replaceChildren(picture);
    } else {
      const video = Object.assign(document.createElement('video'), { src: this.address, controls: true, loop: true, muted: true, playsInline: true, autoplay: true });
      this.view.replaceChildren(video);
    }
    say(find('result-title'), isPhoto ? 'Your photo' : 'Your clip');
    const save = find<HTMLAnchorElement>('save');
    save.href = this.address;
    save.download = file.name;
    const share = find('share');
    share.hidden = !navigator.canShare?.({ files: [file] });
    // Closing the share sheet without sharing is not an error worth showing.
    share.onclick = () => void navigator.share({ files: [file] }).catch(() => {});
    this.wasPaused = this.player.paused;
    this.player.paused = true;
    this.dialog.showModal();
    save.focus();
  }

  private putAway() {
    this.view.replaceChildren();
    URL.revokeObjectURL(this.address);
    this.player.paused = this.wasPaused;
  }
}
