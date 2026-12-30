/**
 * One Euro filter (Casiez, Roussel and Vogel, CHI 2012).
 *
 * A low-pass filter whose cutoff rises with speed: a hand held still stops
 * trembling, and a hand that moves fast is followed with almost no lag.
 */
export interface OneEuroOptions {
  /** Cutoff in Hz while the value is still. Lower is steadier. */
  minCutoff: number;
  /** How much the cutoff rises with speed. Higher follows faster. */
  beta: number;
  /** Cutoff in Hz for the speed estimate itself. */
  speedCutoff: number;
}

const smoothing = (cutoff: number, dt: number) => {
  const tau = 1 / (2 * Math.PI * cutoff);
  return dt / (dt + tau);
};

/** Filters a fixed number of values that share one clock. */
export class OneEuro {
  private readonly value: Float64Array;
  private readonly speed: Float64Array;
  private last = Number.NaN;

  constructor(
    readonly length: number,
    private readonly options: OneEuroOptions,
  ) {
    this.value = new Float64Array(length);
    this.speed = new Float64Array(length);
  }

  /** Forget everything, so the next sample is taken as it is. */
  reset() {
    this.last = Number.NaN;
  }

  /**
   * `time` is in seconds. `unit` is the length that speeds are compared with,
   * such as the size of a palm, so near and far hands feel the same. The
   * returned array is reused by the next call.
   */
  filter(sample: ArrayLike<number>, time: number, unit = 1): Float64Array {
    const dt = time - this.last;
    if (dt <= 0) return this.value;
    // First sample, or a long gap: start over.
    const fresh = Number.isNaN(dt) || dt > 0.5;
    const { minCutoff, beta, speedCutoff } = this.options;
    const speedMix = fresh ? 1 : smoothing(speedCutoff, dt);
    for (let i = 0; i < this.length; i++) {
      const next = sample[i]!;
      if (fresh) {
        this.value[i] = next;
        this.speed[i] = 0;
        continue;
      }
      const previous = this.value[i]!;
      const speed = this.speed[i]! + speedMix * ((next - previous) / dt - this.speed[i]!);
      this.speed[i] = speed;
      this.value[i] = previous + smoothing(minCutoff + (beta * Math.abs(speed)) / unit, dt) * (next - previous);
    }
    this.last = time;
    return this.value;
  }
}
