import './same-origin';
import { FaceLandmarker, HandLandmarker, ImageSegmenter, PoseLandmarker, type NormalizedLandmark, type Landmark } from '@mediapipe/tasks-vision';
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_module_internal.js?url';
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url';
import type { Answers, FromWorker, Picture, Processor, ToWorker, TrackerKind } from './messages';

const absolute = (path: string) => new URL(path, self.location.href).href;
const files = { wasmLoaderPath: absolute(wasmLoaderPath), wasmBinaryPath: absolute(wasmBinaryPath) };

const flatten = (lists: (NormalizedLandmark | Landmark)[][]) => {
  const flat = new Float32Array(lists.reduce((n, list) => n + list.length * 3, 0));
  let at = 0;
  for (const list of lists) {
    for (const p of list) {
      flat[at++] = p.x;
      flat[at++] = p.y;
      flat[at++] = p.z;
    }
  }
  return flat;
};

const MASK_WIDTH = 320;

type Look = (picture: Picture | OffscreenCanvas, time: number) => Answers[TrackerKind];

const start: Record<TrackerKind, (options: ReturnType<typeof common>) => Promise<Look>> = {
  async hands(options) {
    const task = await HandLandmarker.createFromOptions(files, { ...options, numHands: 2 });
    return (picture, time) => {
      const { landmarks, worldLandmarks, handedness } = task.detectForVideo(picture, time);
      return {
        count: landmarks.length,
        points: flatten(landmarks),
        world: flatten(worldLandmarks),
        sides: handedness.map(([best]) => (best?.categoryName === 'Left' ? 'left' : 'right')),
        scores: handedness.map(([best]) => best?.score ?? 0),
      };
    };
  },
  async face(options) {
    const task = await FaceLandmarker.createFromOptions(files, { ...options, numFaces: 1, outputFacialTransformationMatrixes: true });
    return (picture, time) => {
      const { faceLandmarks, facialTransformationMatrixes } = task.detectForVideo(picture, time);
      const [points] = faceLandmarks;
      const [matrix] = facialTransformationMatrixes;
      return points && matrix ? { points: flatten([points]), matrix: Float32Array.from(matrix.data) } : null;
    };
  },
  async body(options) {
    const task = await PoseLandmarker.createFromOptions(files, { ...options, numPoses: 1 });
    return (picture, time) => {
      const [points] = task.detectForVideo(picture, time).landmarks;
      return points ? { points: flatten([points]), visible: Float32Array.from(points, (p) => p.visibility) } : null;
    };
  },
  async person(options) {
    const task = await ImageSegmenter.createFromOptions(files, { ...options, outputConfidenceMasks: true, outputCategoryMask: false });
    // The mask comes back as large as the picture, but the network only sees
    // 256 by 256 pixels. A small picture saves a lot of copying.
    const small = new OffscreenCanvas(MASK_WIDTH, MASK_WIDTH);
    const ctx = small.getContext('2d', { alpha: false })!;
    return (picture, time) => {
      const [w, h] = 'displayWidth' in picture ? [picture.displayWidth, picture.displayHeight] : [picture.width, picture.height];
      const height = Math.round((MASK_WIDTH * h) / w);
      if (small.height !== height) small.height = height;
      ctx.drawImage(picture, 0, 0, MASK_WIDTH, height);
      let answer: Answers['person'] = null;
      task.segmentForVideo(small, time, ({ confidenceMasks }) => {
        // The mask is only valid inside this callback, so copy it.
        const mask = confidenceMasks?.at(-1);
        if (!mask) return;
        const sure = mask.getAsFloat32Array();
        const data = new Uint8Array(sure.length);
        for (let i = 0; i < sure.length; i++) data[i] = sure[i]! * 255;
        answer = { data, width: mask.width, height: mask.height };
      });
      return answer;
    };
  },
};

const common = (model: string, delegate: Processor) => ({
  baseOptions: { modelAssetPath: model, delegate },
  runningMode: 'VIDEO' as const,
});

const post = (message: FromWorker, transfer: Transferable[] = []) => self.postMessage(message, { transfer });

let look: Look | null = null;
let clock = 0;

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  try {
    if (data.type === 'start') {
      look = await start[data.kind](common(data.model, data.processor));
      // The first look also builds whatever is left to build, which can take a
      // quarter of a second. Better now, on an empty picture, than in the show.
      const nothing = new OffscreenCanvas(320, 180);
      nothing.getContext('2d');
      look(nothing, clock);
      post({ type: 'ready' });
      return;
    }
    const began = performance.now();
    // MediaPipe insists on times that always grow.
    clock = Math.max(clock + 1, Math.round(data.time * 1000));
    let answer: Answers[TrackerKind];
    try {
      answer = look!(data.picture, clock);
    } finally {
      data.picture.close();
    }
    const buffers = answer ? Object.values(answer).flatMap((v) => (ArrayBuffer.isView(v) ? [v.buffer as ArrayBuffer] : [])) : [];
    post({ type: 'answer', id: data.id, answer, ms: performance.now() - began }, buffers);
  } catch (error) {
    post({ type: 'failed', reason: error instanceof Error ? error.message : String(error) });
  }
};
