import './same-origin';
import { FaceLandmarker, HandLandmarker, ImageSegmenter, PoseLandmarker, type NormalizedLandmark, type Landmark } from '@mediapipe/tasks-vision';
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_module_internal.js?url';
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url';
import { MOODS } from './types';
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

/**
 * Pixels across the picture that each tracker gets. Their networks only see a
 * crop of about 224 pixels, so a full camera picture would add nothing but time.
 */
const WIDTH: Record<TrackerKind, number> = { hands: 960, face: 960, body: 480, person: 320 };

type Look = (picture: OffscreenCanvas, time: number) => Answers[TrackerKind];

const start: Record<TrackerKind, (options: ReturnType<typeof common>) => Promise<Look>> = {
  async hands(options) {
    // Hands that frame a face are close to the camera, blurred and partly hidden.
    // The usual limits of 0.5 miss many of them. The gesture itself is strict
    // enough to ignore what is not a hand.
    const task = await HandLandmarker.createFromOptions(files, {
      ...options,
      numHands: 2,
      minHandDetectionConfidence: 0.2,
      minHandPresenceConfidence: 0.3,
      minTrackingConfidence: 0.3,
    });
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
    const task = await FaceLandmarker.createFromOptions(files, { ...options, numFaces: 1, outputFacialTransformationMatrixes: true, outputFaceBlendshapes: true });
    return (picture, time) => {
      const { faceLandmarks, facialTransformationMatrixes, faceBlendshapes } = task.detectForVideo(picture, time);
      const [points] = faceLandmarks;
      const [matrix] = facialTransformationMatrixes;
      if (!points || !matrix) return null;
      const scores = new Map(faceBlendshapes[0]?.categories.map(({ categoryName, score }) => [categoryName, score]));
      return { points: flatten([points]), matrix: Float32Array.from(matrix.data), mood: Float32Array.from(MOODS, (name) => scores.get(name) ?? 0) };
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
    return (picture, time) => {
      let answer: Answers['person'] = null;
      task.segmentForVideo(picture, time, ({ confidenceMasks }) => {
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

const small = new OffscreenCanvas(320, 180);
const ctx = small.getContext('2d', { alpha: false })!;

/** Copies the picture to `small`, in the size that this tracker needs. */
const shrink = (picture: Picture, most: number) => {
  const [w, h] = 'displayWidth' in picture ? [picture.displayWidth, picture.displayHeight] : [picture.width, picture.height];
  const width = Math.min(most, w), height = Math.round((width * h) / w);
  if (small.width !== width) small.width = width;
  if (small.height !== height) small.height = height;
  ctx.drawImage(picture, 0, 0, width, height);
  return small;
};

let look: Look | null = null;
let width = 0;
let clock = 0;

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  try {
    if (data.type === 'start') {
      look = await start[data.kind](common(data.model, data.processor));
      width = WIDTH[data.kind];
      // The first look also builds whatever is left to build, which can take a
      // quarter of a second. Better now, on an empty picture, than in the show.
      look(small, clock);
      post({ type: 'ready' });
      return;
    }
    const began = performance.now();
    // MediaPipe insists on times that always grow.
    clock = Math.max(clock + 1, Math.round(data.time * 1000));
    let answer: Answers[TrackerKind];
    try {
      answer = look!(shrink(data.picture, width), clock);
    } finally {
      data.picture.close();
    }
    const buffers = answer ? Object.values(answer).flatMap((v) => (ArrayBuffer.isView(v) ? [v.buffer as ArrayBuffer] : [])) : [];
    post({ type: 'answer', id: data.id, answer, ms: performance.now() - began }, buffers);
  } catch (error) {
    post({ type: 'failed', reason: error instanceof Error ? error.message : String(error) });
  }
};
