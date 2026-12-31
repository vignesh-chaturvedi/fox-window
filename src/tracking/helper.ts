import type { Answers, FromWorker, Picture, Processor, ToWorker, TrackerKind } from './messages';

const MODELS: Record<TrackerKind, string> = {
  hands: 'models/hand_landmarker.task',
  face: 'models/face_landmarker.task',
  body: 'models/pose_landmarker_lite.task',
  person: 'models/selfie_segmenter.tflite',
};

/** How many of the last looks count when a tracker's speed is judged. */
export const MEMORY = 15;

/** One worker with one tracker in it. It looks at one picture at a time. */
export class Helper {
  state: 'loading' | 'idle' | 'busy' | 'failed' = 'loading';
  /** Milliseconds for each of the last few looks, newest last. */
  readonly times: number[] = [];
  /** The first look is always slower, so its time says nothing. */
  private warm = false;
  onAnswer: (id: number, answer: Answers[TrackerKind], ms: number) => void = () => {};
  onChange: () => void = () => {};
  private readonly worker: Worker;

  constructor(
    readonly kind: TrackerKind,
    readonly processor: Processor,
  ) {
    this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: `${kind} ${processor}` });
    this.worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === 'failed') return this.giveUp(data.reason);
      this.state = 'idle';
      if (data.type === 'ready') return this.onChange();
      if (this.warm) this.times.push(data.ms);
      this.warm = true;
      if (this.times.length > MEMORY) this.times.shift();
      this.onAnswer(data.id, data.answer, data.ms);
    };
    this.worker.onerror = (event) => this.giveUp(event.message);
    this.send({ type: 'start', kind, processor, model: new URL(MODELS[kind], document.baseURI).href });
  }

  /** Hands the picture over. It is closed on the other side. */
  look(id: number, time: number, picture: Picture) {
    this.state = 'busy';
    this.send({ type: 'look', id, time, picture }, [picture]);
  }

  /** Middle value of the recent times, or 0 before there are enough. */
  get pace() {
    return this.times.length < 3 ? 0 : this.times.toSorted((a, b) => a - b)[this.times.length >> 1]!;
  }

  /** MediaPipe can crash when it is asked to close, so the worker just ends. */
  end() {
    this.state = 'failed';
    this.worker.terminate();
  }

  /** Ends it for good, and says so. */
  giveUp(reason: string) {
    if (this.state === 'failed') return;
    console.warn(`The ${this.kind} tracker stopped (${this.processor}): ${reason}`);
    this.end();
    this.onChange();
  }

  private send(message: ToWorker, transfer: Transferable[] = []) {
    this.worker.postMessage(message, transfer);
  }
}
