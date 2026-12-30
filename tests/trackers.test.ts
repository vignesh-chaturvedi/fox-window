import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Answers, FromWorker, Picture, ToWorker } from '../src/tracking/messages';
import { Trackers, type Seen } from '../src/tracking/trackers';

/** A worker that only answers when the test says so. */
class PretendWorker {
  static all: PretendWorker[] = [];
  onmessage: (event: { data: FromWorker }) => void = () => {};
  onerror: (event: { message: string }) => void = () => {};
  readonly name: string;
  ended = false;
  asked = 0;
  constructor(_: URL, { name }: { name: string }) {
    this.name = name;
    PretendWorker.all.push(this);
  }
  postMessage(message: ToWorker) {
    if (message.type === 'look') this.asked = message.id;
  }
  terminate() {
    this.ended = true;
  }
  ready() {
    this.onmessage({ data: { type: 'ready' } });
  }
  answer(answer: Answers[keyof Answers], ms = 20) {
    this.onmessage({ data: { type: 'answer', id: this.asked, answer, ms } });
  }
}
vi.stubGlobal('Worker', PretendWorker);
vi.stubGlobal('document', { baseURI: 'http://localhost/' });

const names = () => PretendWorker.all.map(({ name }) => name);
const worker = (name: string) => PretendWorker.all.find((one) => one.name === name)!;
const copy = () => ({}) as Picture;
const hands = (count = 2) => ({ count, points: new Float32Array(), world: new Float32Array(), sides: [], scores: [] }) as Answers['hands'];
const face = { points: new Float32Array(3), matrix: new Float32Array(16), mood: new Float32Array(28) };

/** Trackers that have finished loading. */
const loaded = (...kinds: ('face' | 'body' | 'person')[]) => {
  const trackers = new Trackers();
  trackers.want(kinds);
  for (const name of ['hands CPU', ...kinds.map((kind) => `${kind} CPU`), 'hands GPU']) worker(name).ready();
  trackers.handsOnly = false;
  const seen: Seen[] = [];
  trackers.onSeen = (one) => seen.push(one);
  return { trackers, seen };
};

beforeEach(() => {
  PretendWorker.all = [];
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('loading', () => {
  it('starts one tracker after the other, hands first', () => {
    const trackers = new Trackers();
    trackers.want(['face', 'body']);
    expect(names()).toEqual(['hands CPU']);
    worker('hands CPU').ready();
    expect(names()).toEqual(['hands CPU', 'face CPU']);
    worker('face CPU').ready();
    worker('body CPU').ready();
    expect(names()).toEqual(['hands CPU', 'face CPU', 'body CPU', 'hands GPU']);
  });

  it('leaves the graphics chip alone while an effect needs it', () => {
    const trackers = new Trackers();
    trackers.spareGraphics = true;
    trackers.want([]);
    worker('hands CPU').ready();
    expect(names()).toEqual(['hands CPU']);
    trackers.spareGraphics = false;
    trackers.want([]);
    expect(names()).toEqual(['hands CPU', 'hands GPU']);
  });

  it('falls back on the graphics chip, and only then gives up', () => {
    const trackers = new Trackers();
    trackers.spareGraphics = true;
    trackers.want(['face']);
    worker('hands CPU').onerror({ message: 'broken' });
    expect(names()).toEqual(['hands CPU', 'hands GPU']);
    expect(trackers.failed).toBe(false);
    worker('hands GPU').ready();
    expect(trackers.handsReady).toBe(true);
    worker('hands GPU').onerror({ message: 'broken too' });
    expect(trackers.failed).toBe(true);
  });
});

describe('looking', () => {
  it('gives back hands and face of one picture together', async () => {
    const { trackers, seen } = loaded('face');
    await trackers.offer(1, 0, copy);
    expect(trackers.free).toBe(false);
    worker('hands CPU').answer(hands());
    expect(seen).toHaveLength(0);
    worker('face CPU').answer(face);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ id: 1, face });
    expect(trackers.free).toBe(true);
  });

  it('only looks for hands until two are up', async () => {
    const { trackers, seen } = loaded('face');
    trackers.handsOnly = true;
    await trackers.offer(1, 0, copy);
    worker('hands CPU').answer(hands(0));
    expect(worker('face CPU').asked).toBe(0);
    expect(seen).toHaveLength(1);
  });

  it('uses a slow answer late instead of waiting for it, until it is quick again', async () => {
    const { trackers, seen } = loaded('face');
    const late: unknown[] = [];
    trackers.onLate = (one) => late.push(one);
    let id = 0;
    const look = async (ms: number) => {
      await trackers.offer(++id, id / 30, copy);
      worker('hands CPU').answer(hands(), 20);
      const waited = !trackers.free;
      worker('face CPU').answer(face, ms);
      return waited;
    };
    for (let i = 0; i < 6; i++) await look(200);
    expect(await look(200)).toBe(false);
    expect(late.at(-1)).toEqual({ face });
    for (let i = 0; i < 24; i++) await look(12);
    expect(await look(12)).toBe(true);
    expect(seen).toHaveLength(id);
  });

  it('survives a picture that cannot be copied', async () => {
    const { trackers, seen } = loaded('face');
    await trackers.offer(1, 0, () => Promise.reject(new Error('gone')));
    expect(seen).toHaveLength(1);
    expect(trackers.free).toBe(true);
  });

  it('lets go of a tracker that stops answering', async () => {
    const { trackers, seen } = loaded('face');
    await trackers.offer(1, 0, copy);
    worker('face CPU').answer(face);
    trackers.check(2);
    expect(worker('hands CPU').ended).toBe(false);
    trackers.check(9);
    expect(worker('hands CPU').ended).toBe(true);
    expect(seen).toHaveLength(1);
    // The one on the graphics chip carries on, once it is done with this picture.
    expect(trackers.paces[0]).toMatchObject({ processor: 'GPU' });
    worker('hands GPU').answer(hands());
    expect(trackers.free).toBe(true);
  });

  it('does not wait for a tracker that broke', async () => {
    const { trackers, seen } = loaded('face');
    await trackers.offer(1, 0, copy);
    worker('hands CPU').answer(hands());
    worker('face CPU').onerror({ message: 'broken' });
    expect(seen).toHaveLength(1);
  });
});

/** Shows both the same pictures and answers at the given speeds. */
const trial = async (cpu: number, gpu: number, found = 2) => {
  const { trackers } = loaded();
  for (let i = 1; i <= 12; i++) {
    await trackers.offer(i, i / 30, copy);
    worker('hands CPU').answer(hands(found), cpu);
    if (!worker('hands GPU').ended && worker('hands GPU').asked === i) worker('hands GPU').answer(hands(found), gpu);
  }
  return trackers;
};

describe('the trial on the graphics chip', () => {
  it('is won by being clearly faster', async () => {
    const trackers = await trial(36, 23);
    expect(trackers.paces[0]).toMatchObject({ processor: 'GPU' });
    trackers.spareGraphics = true;
    expect(trackers.paces[0]).toMatchObject({ processor: 'CPU' });
  });

  it('is lost by being about as fast', async () => {
    const trackers = await trial(24, 23);
    expect(trackers.paces[0]).toMatchObject({ processor: 'CPU' });
    expect(worker('hands GPU').ended).toBe(true);
  });

  it('does not count pictures without hands', async () => {
    await trial(36, 5, 0);
    expect(worker('hands GPU').ended).toBe(false);
  });
});
