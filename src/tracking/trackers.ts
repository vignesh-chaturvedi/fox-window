import { Helper, MEMORY } from './helper';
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
  /** The hand tracker whose answer counts. */
  hands: Helper;
}

type Extra = Exclude<TrackerKind, 'hands'>;

/** To take over, the graphics chip must need less than this share of the processor's time. */
const CLEARLY_FASTER = 0.92;
/** To keep its place it must stay below this share. */
const CLEARLY_SLOWER = 1.25;
/** Looks at hands after which a trial that nobody won is over. */
const PATIENCE = 60;
/** Seconds without an answer after which a tracker counts as broken. */
const STUCK = 8;

/**
 * Runs the trackers side by side and gives back one combined answer per
 * picture, so that hands, face and picture always belong together.
 */
export class Trackers {
  /** Called when every tracker that looked at a picture has answered. */
  onSeen: (seen: Seen) => void = () => {};
  onBody: (body: Answers['body']) => void = () => {};
  /** Called with an answer that was too slow to be waited for. */
  onLate: (late: Pick<Seen, 'face' | 'person'>) => void = () => {};
  /** Called when a tracker becomes ready or gives up. */
  onChange: () => void = () => {};
  /** With no hands up there is no window, so the other trackers can rest. */
  handsOnly = true;

  /**
   * Hands are tracked twice at first. The processor answers within half a
   * second. The graphics chip is often faster once it runs, but can take several
   * seconds to get there, so it has to prove itself on the same pictures.
   */
  private readonly steady = this.start('hands', 'CPU');
  private rival: Helper | null = null;
  private rivalCame = false;
  private rivalWon = false;
  private tries = 0;

  private readonly extras = new Map<Extra, Helper>();
  private readonly wanted = new Set<Extra>();
  private look: Look | null = null;
  private lastBody = 0;

  /** Hands always run. The others only when an effect asks for them. */
  want(kinds: Iterable<Extra>) {
    this.wanted.clear();
    for (const kind of kinds) this.wanted.add(kind);
    this.load();
  }

  /**
   * Starts whatever is still missing, one tracker after the other: hands first,
   * since nothing happens without them, and the trial on the graphics chip last.
   * All at once, they would hold each other up and make the page stutter.
   */
  private load() {
    const started = [this.steady, this.rival, ...this.extras.values()];
    if (started.some((helper) => helper?.state === 'loading')) return;
    const alone = this.steady.state === 'failed';
    const next = [...this.wanted].find((kind) => !this.extras.has(kind));
    if (next && !(alone && !this.rivalCame)) this.extras.set(next, this.start(next, 'CPU'));
    else if (!this.rivalCame) {
      this.rivalCame = true;
      this.rival = this.start('hands', 'GPU');
    }
  }

  /** The hand tracker in charge. */
  private get hands(): Helper {
    const { steady, rival } = this;
    return rival && (steady.state === 'failed' || this.rivalWon) ? rival : steady;
  }

  get handsReady() {
    const { state } = this.hands;
    return state === 'idle' || state === 'busy';
  }

  get failed() {
    return this.hands.state === 'failed';
  }

  /** Can the hand tracker take a picture right now? */
  get free() {
    return this.look === null && this.hands.state === 'idle';
  }

  /** What each tracker costs, for the numbers on screen. */
  get paces(): { kind: TrackerKind; processor: string; ms: number }[] {
    const extras = [...this.extras.values()].filter(({ kind }) => this.wanted.has(kind as Extra));
    return [this.hands, ...extras].map(({ kind, processor, pace }) => ({ kind, processor, ms: pace }));
  }

  /** Shows a picture to every tracker that is wanted and has time. */
  async offer(id: number, time: number, copy: Copy) {
    const { hands, rival } = this;
    const look: Look = { seen: { id, time, hands: null }, waiting: new Set(['hands']), hands };
    this.look = look;
    const team = [hands];
    const wanted = (kind: Extra) => {
      const helper = this.extras.get(kind);
      return !this.handsOnly && this.wanted.has(kind) && helper?.state === 'idle' ? helper : null;
    };
    for (const kind of ['face', 'person'] as const) {
      const helper = wanted(kind);
      if (!helper) continue;
      team.push(helper);
      // One that is much slower than the hands is asked, but not waited for.
      if (helper.pace < Math.max(45, hands.pace * 1.5)) look.waiting.add(kind);
    }
    // Shoulders move slowly, so a dozen looks a second are plenty.
    const body = wanted('body');
    if (body && time - this.lastBody > 0.08) {
      this.lastBody = time;
      team.push(body);
    }
    if (rival && rival !== hands && rival.state === 'idle') team.push(rival);
    for (const helper of team) helper.state = 'busy';
    await Promise.all(
      team.map(async (helper) => {
        try {
          helper.look(id, time, await copy());
        } catch {
          // No copy of this picture could be made. The next one will do.
          helper.state = 'idle';
          if (helper.kind !== 'hands' || helper === hands) this.settle(helper.kind);
        }
      }),
    );
  }

  /** Call with every camera picture. Lets go of trackers that stopped answering. */
  check(time: number) {
    const { look } = this;
    if (!look || time - look.seen.time < STUCK) return;
    for (const kind of look.waiting) {
      const helper = kind === 'hands' ? look.hands : this.extras.get(kind as Extra);
      helper?.giveUp('no answer');
    }
  }

  end() {
    for (const helper of [this.steady, this.rival, ...this.extras.values()]) helper?.end();
  }

  private start(kind: TrackerKind, processor: 'CPU' | 'GPU'): Helper {
    const helper = new Helper(kind, processor);
    helper.onChange = () => {
      if (helper.state === 'failed') {
        if (kind !== 'hands' || helper === this.look?.hands) this.settle(kind);
        if (helper === this.rival) this.rival = null;
      }
      this.load();
      this.onChange();
    };
    helper.onAnswer = (id, answer) => {
      if (kind === 'body') return this.onBody(answer as Answers['body']);
      const { look } = this;
      if (look?.waiting.has(kind) && look.seen.id === id && (kind !== 'hands' || helper === look.hands)) {
        Object.assign(look.seen, { [kind]: answer });
        this.settle(kind);
      } else if (kind !== 'hands') this.onLate({ [kind]: answer });
      if (helper === this.rival) this.judge(answer as Answers['hands']);
    };
    return helper;
  }

  private settle(kind: TrackerKind) {
    const { look } = this;
    if (!look?.waiting.delete(kind) || look.waiting.size) return;
    this.look = null;
    this.onSeen(look.seen);
  }

  /**
   * Compares the last looks of both. The first ones of the graphics chip say
   * little, since shaders are still being built, so it gets time to speed up.
   */
  private judge({ count }: Answers['hands']) {
    const { rival, steady } = this;
    if (!rival || steady.state === 'failed') return;
    if (this.rivalWon) {
      // An effect that keeps the graphics chip busy can turn the tables.
      if (rival.pace < steady.pace * CLEARLY_SLOWER) return;
      this.rivalWon = false;
      this.tries = 0;
    }
    // Pictures without hands are cheap for both, so they do not count.
    if (!count) rival.times.length = 0;
    if (rival.times.length < MEMORY) return;
    this.rivalWon = rival.pace < steady.pace * CLEARLY_FASTER;
    if (this.rivalWon || ++this.tries < PATIENCE - MEMORY) return;
    rival.end();
    this.rival = null;
  }
}
