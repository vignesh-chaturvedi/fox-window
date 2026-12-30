// The window between the hands, and the light around it.
uniform vec2 uCorner[4];
uniform float uOpen;       // 0 shut, 1 fully open
uniform float uPulse;      // 1 at the moment a window opens, then falls to 0
uniform sampler2D uHands;  // white where a hand is, laid out like the screen
uniform float uBehind;     // 1 when the window stays behind the fingers
uniform vec2 uTip[4];      // fingertips that carry the blue dye
uniform float uTips;       // how many of them are in use
uniform vec4 uThread;      // a line of light between two pinched hands: from, to
uniform float uPull;       // how strong that line is

const vec3 BELLFLOWER = vec3(0.36, 0.40, 1.0);
const vec3 SPARK = vec3(0.78, 0.84, 1.0);

// x: distance to the window's edge, negative inside. y: how far round the edge
// the nearest point is. Works for any four corners that do not cross, so a
// dented window is fine too.
vec2 windowEdge(vec2 p) {
  float best = 1e9, side = 1.0, along = 0.0, walked = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 a = uCorner[i], b = uCorner[(i + 1) & 3];
    vec2 edge = b - a, to = p - a;
    float size = max(length(edge), 1e-5);
    float t = clamp(dot(to, edge) / (size * size), 0.0, 1.0);
    vec2 gap = to - edge * t;
    float d = dot(gap, gap);
    if (d < best) { best = d; along = walked + t * size; }
    walked += size;
    bvec3 c = bvec3(p.y >= a.y, p.y < b.y, edge.x * to.y > edge.y * to.x);
    if (all(c) || all(not(c))) side = -side;
  }
  return vec2(side * sqrt(best), along);
}

// Distance to the thread, which shivers like a plucked string.
float threadGap(vec2 p) {
  vec2 along = uThread.zw - uThread.xy;
  float size = max(length(along), 1e-4);
  along /= size;
  vec2 to = p - uThread.xy;
  float t = clamp(dot(to, along) / size, 0.0, 1.0);
  float shiver = sin(t * 3.14159) * (0.0035 * sin(uTime * 41.0) + 0.0025 * sin(uTime * 67.0 + t * 12.0));
  return length(to - along * t * size + vec2(-along.y, along.x) * shiver);
}

vec3 effect(vec2 at);
// What an effect lets out of the window: colour times cover, and cover.
vec4 spill(vec2 at);

void main() {
  vec3 colour = camera(vAt);
  float hand = texture(uHands, vUv).r;

  if (uOpen > 0.001) {
    const float ROUND = 0.008;
    vec2 edge = windowEdge(vAt);
    float d = edge.x - ROUND;
    float held = hand * uBehind;
    float inside = smoothstep(uPixel, -uPixel, d) * (1.0 - held);
    vec2 across = vec2(dFdx(d), -dFdy(d));
    across /= max(length(across), 1e-6);

    // The world outside steps back a little while the window is open.
    colour *= 1.0 - 0.22 * uOpen * smoothstep(0.0, 0.5, d);

    if (inside > 0.0) {
      // Near the rim the view bends, as if through thick glass.
      float rim = exp(d / 0.022);
      vec3 seen = effect(vAt - across * rim * 0.014);
      seen *= 1.0 - 0.35 * rim;
      colour = mix(colour, seen, inside);
    }

    // Fox fire: a thin bright line with a glow that wanders along it.
    float flow = noise(vec2(edge.y * 14.0 - uTime * 1.6, uTime * 0.7));
    float flare = noise(vec2(edge.y * 5.0 + uTime * 0.9, 7.0 - uTime * 0.4));
    float strength = uOpen * (0.75 + 0.5 * flow + 1.6 * uPulse);
    float line = exp(-pow(d / (uPixel * 1.4 + 0.0009), 2.0)) * (1.0 - held);
    float near_ = exp(-abs(d) / (0.006 + 0.006 * flare)) * (1.0 - 0.6 * held);
    float wide = exp(-abs(d) / (0.03 + 0.03 * uPulse)) * (d > 0.0 ? 1.0 : 0.55);
    vec3 fire = BELLFLOWER * (near_ * 0.85 + wide * 0.3) + SPARK * line * 0.95;
    colour += fire * strength * (1.0 - colour * 0.35);
  }

  vec4 out_ = spill(vAt) * smoothstep(0.55, 1.0, uOpen);
  out_ *= 1.0 - hand * uBehind;
  colour = colour * (1.0 - out_.a) + out_.rgb;

  if (uPull > 0.001) {
    float gap = threadGap(vAt);
    float line = exp(-pow(gap / (uPixel * 1.1 + 0.0007), 2.0));
    colour += uPull * (SPARK * line * 0.9 + BELLFLOWER * (0.55 * exp(-gap / 0.005) + 0.16 * exp(-gap / 0.03)));
  }

  // Fingertips dyed blue, like the ones in the story. The dye stays on the skin
  // and its light does not.
  for (int i = 0; i < 4; i++) {
    if (float(i) >= uTips) break;
    float r = length(vAt - uTip[i]);
    float stain = smoothstep(0.046, 0.012, r) * hand;
    colour = mix(colour, luma(colour) * BELLFLOWER * 1.5 + vec3(0.02, 0.03, 0.12), stain * 0.72);
    colour += BELLFLOWER * exp(-r / 0.02) * (0.22 + 0.35 * uPulse);
  }

  oColour = vec4(colour, 1.0);
}
