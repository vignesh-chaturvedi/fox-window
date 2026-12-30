export type TrackerKind = 'hands' | 'face' | 'body' | 'person';
export type Processor = 'CPU' | 'GPU';
export type Picture = VideoFrame | ImageBitmap;

/** Answers as they leave a worker: in the camera's own picture, not mirrored. */
export interface Answers {
  hands: {
    count: number;
    /** 21 points per hand, three numbers each, from 0 to 1. */
    points: Float32Array;
    /** The same points in metres. */
    world: Float32Array;
    sides: ('left' | 'right')[];
    scores: number[];
  };
  /** `mood` follows the order of MOODS. */
  face: { points: Float32Array; matrix: Float32Array; mood: Float32Array } | null;
  body: { points: Float32Array; visible: Float32Array } | null;
  /** One byte per pixel, 255 on the person. */
  person: { data: Uint8Array; width: number; height: number } | null;
}

export type ToWorker =
  | { type: 'start'; kind: TrackerKind; processor: Processor; model: string }
  | { type: 'look'; id: number; time: number; picture: Picture };

export type FromWorker =
  | { type: 'ready' }
  | { type: 'answer'; id: number; answer: Answers[TrackerKind]; ms: number }
  | { type: 'failed'; reason: string };
