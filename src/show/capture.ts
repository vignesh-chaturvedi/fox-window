/** Best first: the picture, and the sound that goes with it. */
const FORMATS = [
  ['video/mp4;codecs=avc1.64002A', 'mp4a.40.2'],
  ['video/mp4;codecs=avc1.4D402A', 'mp4a.40.2'],
  ['video/mp4;codecs=avc1.42E02A', 'mp4a.40.2'],
  ['video/mp4;codecs=avc1.42E02A', 'opus'],
  ['video/mp4', ''],
  ['video/webm;codecs=vp9', 'opus'],
  ['video/webm', ''],
] as const;
const RATE = 30;
const BITS_PER_SECOND = 12_000_000;

const format = (hasSound = false) =>
  typeof MediaRecorder === 'undefined'
    ? undefined
    : FORMATS.map(([picture, sound]) => (hasSound && sound ? `${picture},${sound}` : picture)).find((type) => MediaRecorder.isTypeSupported(type));

/** Can this browser record the canvas at all? */
export const canRecord = () => format() !== undefined && 'captureStream' in HTMLCanvasElement.prototype;

const two = (n: number) => String(n).padStart(2, '0');

/** `fox-window-2026-12-31-1805.mp4`, in the person's own time. */
export const fileName = (type: string, now = new Date()) => {
  const day = [now.getFullYear(), two(now.getMonth() + 1), two(now.getDate())].join('-');
  const ending = type.startsWith('image/') ? 'jpg' : type.includes('mp4') ? 'mp4' : 'webm';
  return `fox-window-${day}-${two(now.getHours())}${two(now.getMinutes())}.${ending}`;
};

/** Records what is drawn on a canvas and what the strings play, and nothing else. */
export class Recording {
  readonly began = performance.now();
  private readonly recorder: MediaRecorder;
  private readonly parts: Blob[] = [];
  private readonly done: Promise<void>;

  constructor(canvas: HTMLCanvasElement, sound: MediaStream | null = null) {
    const stream = canvas.captureStream(RATE);
    // The recording ends its own tracks. Those of the strings must go on.
    for (const track of sound?.getAudioTracks() ?? []) stream.addTrack(track.clone());
    this.recorder = new MediaRecorder(stream, { mimeType: format(sound !== null)!, videoBitsPerSecond: BITS_PER_SECOND, audioBitsPerSecond: 192_000 });
    this.recorder.addEventListener('dataavailable', ({ data }) => {
      if (data.size) this.parts.push(data);
    });
    this.done = new Promise((resolve, reject) => {
      this.recorder.addEventListener('stop', () => resolve(), { once: true });
      this.recorder.addEventListener('error', () => reject(new Error('The recording failed')), { once: true });
    });
    // Collecting it in pieces keeps a long clip from being lost in one go.
    this.recorder.start(1000);
  }

  get seconds() {
    return (performance.now() - this.began) / 1000;
  }

  async stop(): Promise<File> {
    if (this.recorder.state !== 'inactive') this.recorder.stop();
    await this.done;
    for (const track of this.recorder.stream.getTracks()) track.stop();
    const type = this.recorder.mimeType.split(';')[0]!;
    return new File(this.parts, fileName(type), { type });
  }
}
