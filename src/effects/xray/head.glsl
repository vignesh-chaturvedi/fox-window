// Adds up how much bone lies behind each pixel, by walking a ray through the
// sculpted skull the way X-rays pass through a real one.
uniform sampler3D uSkull;
uniform vec3 uLow, uHigh;     // corners of the baked volume, in centimetres
uniform mat4 uFromCamera;     // camera space to the reference face
uniform float uHalfView;      // tan of half the vertical view of that camera
uniform float uJaw;           // how far the jaw has swung open, in radians
uniform vec4 uFit;            // face width, jaw width, brow height, chin height

const vec3 HINGE = vec3(0.0, 0.4, -2.6);
const int STEPS = 84;
// Densities are stored scaled down, to fit in eight bits.
const float DENSITY = 1.0 / 0.18;

vec4 volume(vec3 p) {
  // Fit the sculpted head to this person's face.
  float low = smoothstep(0.5, -5.5, p.y);
  p.x = abs(p.x) / mix(uFit.x, uFit.y, low);
  p.y = p.y > 0.0 ? p.y / uFit.z : p.y / uFit.w;
  vec3 t = (p - uLow) / (uHigh - uLow);
  if (any(lessThan(t, vec3(0))) || any(greaterThan(t, vec3(1)))) return vec4(0);
  return texture(uSkull, t);
}

vec3 shutJaw(vec3 p) {
  vec3 q = p - HINGE;
  float c = cos(uJaw), s = -sin(uJaw);
  q.yz = vec2(c * q.y - s * q.z, s * q.y + c * q.z);
  return q + HINGE + vec3(0.0, 0.0, -0.35 * uJaw);
}

void main() {
  vec2 lens = vec2(vAt.x - uAspect * 0.5, 0.5 - vAt.y) * 2.0 * uHalfView;
  vec3 from = (uFromCamera * vec4(0, 0, 0, 1)).xyz;
  vec3 along = mat3(uFromCamera) * vec3(lens, -1.0);
  float size = length(along);
  along /= size;

  vec3 stretch = vec3(1.25, 1.2, 1.0);
  vec3 low = vec3(-uHigh.x, uLow.y - 4.0, uLow.z) * stretch, high = uHigh * stretch;
  vec3 a = (low - from) / along, b = (high - from) / along;
  vec3 near_ = min(a, b), far_ = max(a, b);
  float start = max(max(near_.x, near_.y), near_.z), end = min(min(far_.x, far_.y), far_.z);

  float bone = 0.0;
  if (end > start) {
    float stride = (end - start) / float(STEPS);
    // A different start for each pixel turns banding into fine grain.
    float t = start + stride * hash(gl_FragCoord.xy);
    for (int i = 0; i < STEPS; i++, t += stride) {
      vec3 p = from + along * t;
      // The back of the head counts for less, so the face stays readable.
      float weight = mix(0.3, 1.0, smoothstep(-7.0, 1.5, p.z));
      bone += weight * (volume(p).r + volume(shutJaw(p)).g) * stride;
    }
  }
  oColour = vec4(bone * DENSITY, 0.0, 0.0, 1.0);
}
