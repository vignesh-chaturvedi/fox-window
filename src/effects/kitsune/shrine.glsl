uniform sampler2D uCostume;
uniform vec4 uCostumeView;
uniform vec2 uHead;            // middle of the face
uniform float uTall;           // height of the face
uniform vec4 uFlame[6];        // place, size, and depth: above 0 is in front

vec4 costume(vec2 at) { return texture(uCostume, vec2(at.x - uCostumeView.x, uCostumeView.y + uCostumeView.w - at.y) / uCostumeView.zw); }

float block(vec2 p, vec2 middle, vec2 half_) {
  vec2 d = abs(p - middle) - half_;
  return max(d.x, d.y);
}

// One shrine gate, with posts at x = -1 and 1. Colour, and how much it covers.
// `px` is the size of a pixel on the gate, so that every edge is one pixel wide.
vec4 gate(vec2 p, float px, float haze) {
  #define ON(far) clamp(0.5 - (far) / px, 0.0, 1.0)
  // Between the posts, beside them and above the roof there is nothing to draw.
  if ((abs(p.x) < 0.86 - px && p.y < 0.79 - px) || abs(p.x) > 1.54 + px || p.y > 1.58 + px || (abs(p.x) > 1.21 + px && p.y < 1.2 - px)) return vec4(0);
  float lift = 0.055 * p.x * p.x, side = abs(p.x) - 0.02 * (1.0 - p.y);
  const vec3 RED = vec3(0.90, 0.150, 0.070), DEEP = vec3(0.46, 0.035, 0.055), INK = vec3(0.030, 0.022, 0.060), FIRE = vec3(0.16, 0.30, 1.0);
  vec4 c = vec4(0);
  // Posts are round: lit on the left, in shade on the right, fox fire on the inside.
  float post = ON(block(vec2(side, p.y), vec2(1.0, -1.0), vec2(0.088, 2.25)));
  float across = (side - 1.0) / 0.088 * sign(p.x);
  vec3 wood = mix(RED, DEEP, clamp(0.5 + (across - 0.10) * 0.088 / px, 0.0, 1.0));
  wood = mix(wood, FIRE, clamp(0.5 + (-sign(p.x) * across - 0.72) * 0.088 / px, 0.0, 1.0) * smoothstep(0.9, -1.4, p.y) * 0.85);
  c = mix(c, vec4(wood, 1.0), post);
  c = mix(c, vec4(INK, 1.0), ON(block(vec2(abs(p.x), p.y), vec2(1.02, -1.06), vec2(0.118, 0.25))));
  c = mix(c, vec4(p.y > 0.86 ? RED : DEEP, 1.0), ON(block(p, vec2(0.0, 0.86), vec2(1.20, 0.058))));
  c = mix(c, vec4(INK, 1.0), ON(block(p, vec2(0.0, 1.06), vec2(0.105, 0.150))));
  c = mix(c, vec4(0.85, 0.62, 0.22, 1.0), ON(abs(block(p, vec2(0.0, 1.06), vec2(0.085, 0.130))) - 0.008));
  c = mix(c, vec4(p.y - lift > 1.27 ? RED : DEEP, 1.0), ON(block(vec2(p.x, p.y - lift), vec2(0.0, 1.27), vec2(1.42, 0.078))));
  c = mix(c, vec4(INK, 1.0), ON(block(vec2(p.x, p.y - lift * 1.15), vec2(0.0, 1.395), vec2(1.53, 0.050))));
  return vec4(mix(vec3(0.085, 0.085, 0.290), c.rgb, haze), c.a);
}

vec3 night(vec2 at) {
  vec2 far = at - uHead * 0.18 - vec2(uAspect * 0.5, 0.40) * 0.82;
  float up = far.y;
  vec3 c = mix(vec3(0.120, 0.120, 0.380), vec3(0.010, 0.010, 0.050), smoothstep(0.30, -0.42, up));
  // Stars, each a point of its own.
  vec2 field = at * 26.0, star = floor(field);
  vec2 off = (vec2(hash(star), hash(star + 9.0)) - 0.5) * 0.8;
  float bright = step(0.86, hash(star + 3.0)) * (0.35 + 0.65 * hash(star + 5.0));
  c += vec3(0.75, 0.82, 1.0) * bright * clamp(0.5 - (length(fract(field) - 0.5 - off) / 26.0 - 0.0010) / uPixel, 0.0, 1.0) * smoothstep(0.1, -0.2, up);

  // The moon waits at the far end of the path, inside two thin rings.
  vec2 m = far - vec2(0.0, -0.10);
  float r = length(m);
  const float SIZE = 0.215;
  #define DISC(radius) clamp(0.5 - (r - (radius)) / uPixel, 0.0, 1.0)
  c = mix(c, c + vec3(0.050, 0.055, 0.150), DISC(SIZE * 1.62));
  c = mix(c, c + vec3(0.075, 0.080, 0.200), DISC(SIZE * 1.28));
  if (r < SIZE + uPixel) {
    float marks = clouds(m * 9.0 + 3.0);
    vec3 face = mix(vec3(0.985, 0.955, 0.860), vec3(0.830, 0.810, 0.790), smoothstep(0.500, 0.515, marks));
    c = mix(c, mix(face, vec3(0.700, 0.690, 0.740), smoothstep(0.590, 0.605, marks)), DISC(SIZE));
  }

  // Gates, always walking towards us. The nearest comes first, since most of the
  // others are hidden behind it.
  float walk = fract(uTime * 0.13), open = 1.0;
  vec3 gates = vec3(0);
  for (int i = 0; i < 10 && open > 0.004; i++) {
    float depth = 0.42 + (float(i) - walk) * 0.42;
    if (depth < 0.12) continue;
    float k = 0.36 / depth;
    vec4 g = gate(vec2(far.x, -(far.y - 0.02) * 1.06) / k, uPixel / k, exp(-depth * 0.55));
    g.a *= smoothstep(0.12, 0.40, depth);
    gates += open * g.a * g.rgb;
    open *= 1.0 - g.a;
  }
  c = c * open + gates;
  // Mist lies on the path in flat bands, as in a woodblock print.
  for (float i = 0.0; i < 3.0; i++) {
    if (up < 0.16 + 0.085 * i) break;
    float edge = 0.20 + 0.085 * i + 0.055 * (clouds(vec2(at.x * (2.2 + i) - uTime * (0.05 + 0.02 * i) + i * 9.0, i * 5.0)) - 0.5);
    c = mix(c, vec3(0.130, 0.135, 0.420) * (0.75 + 0.42 * i), clamp((up - edge) / uPixel, 0.0, 1.0) * 0.55);
  }
  return c;
}

// Fox fire: three flat shapes, one inside the other. Colour and cover.
vec4 flame(vec2 at, vec4 f) {
  vec2 p = (at - f.xy) / f.z;
  float px = uPixel / f.z;
  if (abs(p.x) > 2.4 || p.y < -3.6 || p.y > 1.7) return vec4(0);
  float rise = smoothstep(0.5, -2.4, p.y);
  p.x += (noise(vec2(p.y * 1.5 + uTime * 3.2, f.z * 90.0)) - 0.5) * 1.5 * rise;
  // A drop with a long tail that licks upwards.
  float wide = p.y < 0.0 ? 1.0 + p.y / 2.7 : p.y < 1.0 ? sqrt(1.0 - p.y * p.y) : -1.0;
  wide *= p.y < 0.0 ? 1.0 - 0.28 * rise : 1.0;
  float body = abs(p.x) - wide;
  float tongues = 0.34 * noise(vec2(p.x * 3.4 + 7.0, p.y * 2.4 + uTime * 4.2)) * rise;
  #define SHAPE(inset) clamp(0.5 - (body + tongues + (inset)) / px, 0.0, 1.0)
  vec4 c = vec4(vec3(0.090, 0.190, 1.0) * exp(-max(length(p) - 0.6, 0.0) * 1.9) * 0.55 * smoothstep(1.7, 0.9, length(p)), 0.0);
  c = mix(c, vec4(0.110, 0.260, 1.0, 1.0), SHAPE(0.0));
  c = mix(c, vec4(0.330, 0.690, 1.0, 1.0), SHAPE(0.26));
  return mix(c, vec4(0.930, 0.985, 1.0, 1.0), SHAPE(0.54) * step(-1.9, p.y));
}
void lay(inout vec3 c, vec4 over) { c = c * (1.0 - over.a) + over.rgb; }

vec3 effect(vec2 at) {
  // Until the outline of the person arrives, an oval has to do.
  float oval = smoothstep(1.0, 0.8, length((at - uHead + vec2(0.0, 0.06 * uTall)) / (uTall * vec2(0.52, 0.72))));
  float who = mix(oval, person(at), uHasPerson);
  vec3 c = vec3(0);
  if (who < 0.996) {
    c = night(at);
    for (int i = 0; i < 6; i++) if (uFlame[i].w < 0.0) lay(c, flame(at, uFlame[i]));
  }

  // The person, seen by moonlight.
  vec3 raw = camera(at);
  float light = luma(raw);
  vec3 lit = mix(vec3(light), raw, 0.62) * mix(vec3(0.42, 0.44, 0.92), vec3(0.96, 0.95, 1.08), smoothstep(0.12, 0.72, light));
  // Light runs along the outline: fire on one side, the moon on the other.
  float left = clamp(who - person(at + vec2(-0.0046, 0.0014)), 0.0, 1.0), right = clamp(who - person(at + vec2(0.0038, -0.0036)), 0.0, 1.0);
  lit = mix(lit, vec3(0.36, 0.60, 1.0), left * uHasPerson);
  lit = mix(lit, vec3(0.97, 0.95, 0.88), right * uHasPerson * 0.9);
  c = mix(c, lit, who);

  // A shadow under the mask, then the mask itself.
  c *= 1.0 - 0.42 * costume(at + vec2(0.0025, -0.0085)).a * who;
  lay(c, costume(at));
  for (int i = 0; i < 6; i++) if (uFlame[i].w >= 0.0) lay(c, flame(at, uFlame[i]));

  // Embers drifting up.
  vec2 g = vec2(at.x * 9.0 + 0.3 * sin(uTime + at.y * 5.0), at.y * 9.0 + uTime * 0.55), id = floor(g);
  vec2 spot = (vec2(hash(id), hash(id + 7.0)) - 0.5) * 0.7;
  float size = mix(0.0010, 0.0028, hash(id + 11.0)) * step(0.70, hash(id + 3.0)) * (0.65 + 0.35 * sin(uTime * 5.0 + hash(id) * 40.0));
  float far = length(fract(g) - 0.5 - spot) / 9.0;
  return mix(c, vec3(0.62, 0.84, 1.0), clamp(0.5 - (far - size) / uPixel, 0.0, 1.0) * step(0.0002, size));
}

// The ears do not fit in the window, and nor do the nearest flames.
vec4 spill(vec2 at) {
  vec4 c = costume(at) * smoothstep(-0.30, -0.33, (at.y - uHead.y) / max(uTall, 0.01));
  for (int i = 0; i < 6; i++) {
    if (uFlame[i].w < 0.0) continue;
    vec4 f = flame(at, uFlame[i]);
    c = c * (1.0 - f.a) + f;
  }
  return c;
}
