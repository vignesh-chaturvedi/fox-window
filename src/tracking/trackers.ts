import { Helper } from './helper';
import type { Answers, Picture, TrackerKind } from './messages';

/** Makes as many copies of the current camera picture as there are trackers. */
export type Copy = () => Promise<Picture> | Picture;

export interface Seen {
  /** The number this picture was offered with. */
  id: number;
  /** Seconds. */
  time: number;
  hands: Answers['hands'] | null;
  /** Missing when that tracker did not look at this picture. */
  face?: Answers['face'];
  person?: Answers['person'];
}

interface Look {
  seen: Seen;
  waiting: Set<TrackerKind>;
}

/** Looks from the graphics chip must beat the processor by this much to win. */
const CLEARLY_FASTER = 0.92;
const TRIALS = 6;

/**
 * Runs the trackers side by side and gives back one combined answer per
 * picture, so that hands, face and picture always belong together.
 */
export class Trackers {
  /** Called when every tracker that looked at a picture has answered. */
  onSeen: (seen: Seen) => void = () => {};
  onBody: (body: Answers['body']) => void = () => {};
  /** Called when a tracker becomes ready or gives up. */
  onChange: () => void = () => {};
  /** With no hands up there is no window, so the other trackers can rest. */
  handsOnly = true;

  private readonly helpers = new Map<TrackerKind, Helper>();
  /** The same hand tracker on the graphics chip, until one of them wins. */
  private rival: Helper | null = null;
  private readonly wanted = new Set<TrackerKind>();
  private look: Look | null = null;
  private lastBody = 0;

  constructor() {
    // The processor answers within half a second. The graphics chip is faster
    // once it runs, but can take several seconds to get there.
    this.add('hands', new Helper('hands', 'CPU'));
    this.rival = new Helper('hands', 'GPU');
    this.rival.onAnswer = (_, answer) => this.judge(answer as Answers['hands']);
    this.rival.onChange = () => {
      if (this.rival?.state === 'failed') this.rival = null;
    };
  }

  /** Hands always run. The others only when an effect asks for them. */
  want(kinds: Iterable<TrackerKind>) {
    this.wanted.clear();
    for (const kind of kinds) {
      this.wanted.add(kind);
      if (!this.helpers.has(kind)) this.add(kind, new Helper(kind, 'CPU'));
    }
  }

  get handsReady() {
    const { state } = this.helpers.get('hands')!;
    return state === 'idle' || state === 'busy';
  }

  get failed() {
    return this.helpers.get('hands')!.state === 'failed' && !this.rival;
  }

  /** Can the hand tracker take a picture right now? */
  get free() {
    return this.look === null && this.helpers.get('hands')!.state === 'idle';
  }

  /** What each tracker costs, for the numbers on screen. */
  get paces(): { kind: TrackerKind; processor: string; ms: number }[] {
    return [...this.helpers].map(([kind, { processor, pace }]) => ({ kind, processor, ms: pace }));
  }

  /** Shows a picture to every tracker that is wanted and has time. */
  async offer(id: number, time: number, copy: Copy) {
    const hands = this.helpers.get('hands')!;
    const look: Look = { seen: { id, time, hands: null }, waiting: new Set(['hands']) };
    this.look = look;
    const team = [hands];
    const wanted = (kind: TrackerKind) => {
      const helper = this.helpers.get(kind);
      return !this.handsOnly && this.wanted.has(kind) && helper?.state === 'idle' ? helper : null;
    };
    for (const kind of ['face', 'person'] as const) {
      const helper = wanted(kind);
      // A tracker that is much slower than the hands is not worth waiting for.
      if (helper && helper.pace < Math.max(45, hands.pace * 1.5)) {
        look.waiting.add(kind);
        team.push(helper);
      }
    }
    // Shoulders move slowly, so a dozen looks a second are plenty.
    const body = wanted('body');
    if (body && time - this.lastBody > 0.08) {
      this.lastBody = time;
      team.push(body);
    }
    if (this.rival?.state === 'idle') team.push(this.rival);
    for (const helper of team) helper.state = 'busy';
    await Promise.all(team.map(async (helper) => helper.look(id, time, await copy())));
  }

  end() {
    this.rival?.end();
    for (const helper of this.helpers.values()) helper.end();
  }

  private add(kind: TrackerKind, helper: Helper) {
    this.helpers.set(kind, helper);
    helper.onChange = () => {
      if (helper.state === 'failed') {
        if (kind === 'hands' && this.rival) this.promote();
        this.settle(kind);
      }
      this.onChange();
    };
    helper.onAnswer = (id, answer) => {
      if (kind === 'body') return this.onBody(answer as Answers['body']);
      if (this.look?.seen.id === id) Object.assign(this.look.seen, { [kind]: answer });
      this.settle(kind);
    };
  }

  private settle(kind: TrackerKind) {
    const { look } = this;
    if (!look?.waiting.delete(kind) || look.waiting.size) return;
    this.look = null;
    this.onSeen(look.seen);
  }

  /** Only looks that found a hand count, because empty pictures are cheap. */
  private judge({ count }: Answers['hands']) {
    const { rival } = this;
    if (!rival) return;
    if (!count) rival.times.pop();
    if (rival.times.length < TRIALS) return;
    // The first look includes building shaders, so the middle value decides.
    if (rival.pace < this.helpers.get('hands')!.pace * CLEARLY_FASTER) this.promote();
    else {
      rival.end();
      this.rival = null;
    }
  }

  private promote() {
    const winner = this.rival!;
    this.rival = null;
    const old = this.helpers.get('hands')!;
    this.add('hands', winner);
    // Let a look that is under way finish before the old worker goes.
    if (old.state === 'busy') {
      const finish = old.onAnswer;
      old.onAnswer = (id, answer, ms) => {
        finish(id, answer, ms);
        old.end();
      };
    } else old.end();
  }
}
