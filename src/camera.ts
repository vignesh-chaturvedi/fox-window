/** Why the camera did not start, in terms a person can act on. */
export type CameraProblem = 'denied' | 'missing' | 'busy' | 'insecure' | 'unknown';

export class CameraError extends Error {
  constructor(readonly problem: CameraProblem) {
    super(`Camera: ${problem}`);
  }
}

const PROBLEMS: Record<string, CameraProblem> = {
  NotAllowedError: 'denied',
  SecurityError: 'denied',
  NotFoundError: 'missing',
  OverconstrainedError: 'missing',
  NotReadableError: 'busy',
  AbortError: 'busy',
};

export interface Camera {
  video: HTMLVideoElement;
  /** The device in use, to remember it for next time. */
  id: string;
  /** True for cameras that face the person, which should look like a mirror. */
  facesYou: boolean;
  /** Called when the camera goes away by itself, for example when unplugged. */
  onEnd: () => void;
  stop(): void;
}

export const openCamera = async (id?: string): Promise<Camera> => {
  if (!navigator.mediaDevices?.getUserMedia) throw new CameraError('insecure');
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        ...(id ? { deviceId: { exact: id } } : { facingMode: 'user' }),
        width: { ideal: 1920 },
        height: { ideal: 1080 },
        frameRate: { ideal: 30, max: 60 },
      },
    });
  } catch (error) {
    // The camera from last time may be unplugged. Any other will do.
    if (id && error instanceof DOMException && PROBLEMS[error.name] === 'missing') return openCamera();
    throw new CameraError((error instanceof DOMException && PROBLEMS[error.name]) || 'unknown');
  }
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  await video.play();
  const [track] = stream.getVideoTracks();
  const settings = track?.getSettings();
  const camera: Camera = {
    video,
    id: settings?.deviceId ?? '',
    facesYou: settings?.facingMode !== 'environment',
    onEnd: () => {},
    stop() {
      for (const each of stream.getTracks()) each.stop();
      video.srcObject = null;
    },
  };
  // Only fires for the outside world, not for `stop` above.
  track?.addEventListener('ended', () => camera.onEnd());
  return camera;
};

export const listCameras = async () => {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter(({ kind, deviceId }) => kind === 'videoinput' && deviceId).map(({ deviceId, label }) => ({ id: deviceId, name: label || 'Camera' }));
};

/** Calls back for each new camera picture. Returns a function that stops it. */
export const eachPicture = (video: HTMLVideoElement, act: () => void) => {
  let running = true;
  if ('requestVideoFrameCallback' in video) {
    const next = () => {
      if (!running) return;
      act();
      video.requestVideoFrameCallback(next);
    };
    video.requestVideoFrameCallback(next);
  } else {
    // Older Firefox: look for a change of time on every screen refresh.
    const { currentTime } = video as HTMLVideoElement;
    let before = currentTime;
    const next = () => {
      if (!running) return;
      const now = (video as HTMLVideoElement).currentTime;
      if (now !== before) act();
      before = now;
      requestAnimationFrame(next);
    };
    requestAnimationFrame(next);
  }
  return () => {
    running = false;
  };
};
