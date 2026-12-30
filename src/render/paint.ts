import { Program, Target, type GL } from './gl';
import { COMMON, type Stage } from './stage';

// Generalised Kuwahara filter (Papari et al. 2007, with the polynomial weights
// of Kyprianidis et al. 2010). Around every pixel, eight overlapping wedges each
// have a mean colour. The calmest wedges win, so flat areas become even flatter
// and edges stay sharp, as if laid down with a brush.
const PAINT = `
uniform vec2 uStep;
const int R = 5;
void main() {
  vec4 mean[8];
  vec3 spread[8];
  for (int k = 0; k < 8; k++) { mean[k] = vec4(0); spread[k] = vec3(0); }
  for (int y = -R; y <= R; y++) {
    for (int x = -R; x <= R; x++) {
      vec2 v = vec2(x, y) / float(R);
      float far = dot(v, v);
      if (far > 1.0) continue;
      vec3 c = texture(uVideo, vUv + vec2(x, y) * uStep).rgb;
      float w[8];
      float total = 0.0;
      for (int turn = 0; turn < 2; turn++) {
        vec2 q = turn == 0 ? v : 0.70710678 * vec2(v.x - v.y, v.x + v.y);
        vec2 bow = 0.33 - 1.2 * q * q;
        vec4 z = max(vec4(q.y + bow.x, -q.x + bow.y, -q.y + bow.x, q.x + bow.y), 0.0);
        z *= z;
        w[turn] = z.x; w[turn + 2] = z.y; w[turn + 4] = z.z; w[turn + 6] = z.w;
        total += z.x + z.y + z.z + z.w;
      }
      float near_ = exp(-3.0 * far) / max(total, 1e-5);
      for (int k = 0; k < 8; k++) {
        float weight = w[k] * near_;
        mean[k] += vec4(c * weight, weight);
        spread[k] += c * c * weight;
      }
    }
  }
  vec4 sum = vec4(0);
  for (int k = 0; k < 8; k++) {
    vec3 m = mean[k].rgb / max(mean[k].a, 1e-5);
    vec3 s = abs(spread[k] / max(mean[k].a, 1e-5) - m * m);
    float calm = 1.0 / (1.0 + pow(900.0 * (s.r + s.g + s.b), 4.0));
    sum += vec4(m, 1.0) * calm;
  }
  oColour = vec4(sum.rgb / max(sum.a, 1e-5), 1.0);
}`;

/** The camera picture as if painted with a wide brush. */
export class Paint {
  private readonly program: Program;
  private readonly target: Target;
  private done = 0;

  constructor(
    gl: GL,
    private readonly stage: Stage,
  ) {
    this.program = new Program(gl, COMMON + PAINT);
    this.target = new Target(gl);
  }

  /** The result uses the camera picture's own texture coordinates. */
  get texture() {
    return this.target.texture;
  }

  update(height = 380) {
    const { stage } = this;
    if (this.done === stage.picture) return;
    this.done = stage.picture;
    const width = Math.round(height * stage.aspect);
    this.target.size(width, height).bind();
    this.program.use().set({ uStep: [1 / width, 1 / height] }).texture('uVideo', stage.video).fill();
  }
}
