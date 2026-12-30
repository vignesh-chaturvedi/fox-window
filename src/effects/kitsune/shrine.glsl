uniform sampler2D uCostume;
uniform vec4 uCostumeView;
uniform sampler2D uPerson;
uniform float uHasPerson;
uniform vec2 uHead;            // middle of the face
uniform float uTall;           // height of the face
uniform vec4 uFlame[6];        // place, size, and depth: above 0 is in front

vec4 costume(vec2 at) { return texture(uCostume, vec2(at.x - uCostumeView.x, uCostumeView.y + uCostumeView.w - at.y) / uCostumeView.zw); }

float block(vec2 p, vec2 middle, vec2 half_, float soft) {
  vec2 d = abs(p - middle) - half_;
  return smoothstep(soft, -soft, max(d.x, d.y));
}

// One shrine gate, with posts at x = -1 and 1. Returns coverage and shade.
vec2 gate(vec2 p, float soft) {
  float lift = 0.055 * p.x * p.x;
  float post = max(block(vec2(abs(p.x) - 0.02 * (1.0 - p.y), p.y), vec2(1.0, -1.0), vec2(0.085, 2.25), soft), 0.0);
  float foot = block(vec2(abs(p.x), p.y), vec2(1.02, -1.05), vec2(0.115, 0.25), soft);
  float tie = block(p, vec2(0.0, 0.86), vec2(1.20, 0.055), soft);
  float plaque = block(p, vec2(0.0, 1.05), vec2(0.10, 0.13), soft);
  float beam = block(vec2(p.x, p.y - lift), vec2(0.0, 1.27), vec2(1.42, 0.075), soft);
  float cap = block(vec2(p.x, p.y - lift * 1.15), vec2(0.0, 1.385), vec2(1.52, 0.045), soft);
  float cover = max(max(max(post, tie), max(plaque, beam)), max(cap, foot));
  float round_ = 1.0 - 0.6 * smoothstep(0.0, 0.085, abs(abs(p.x) - 0.98)) * post * (1.0 - max(max(tie, beam), cap));
  float dark = max(cap, foot);
  return vec2(cover, mix(round_, 0.16, dark));
}

vec3 night(vec2 at) {
  vec2 far = at - uHead * 0.18 - vec2(uAspect * 0.5, 0.40) * 0.82;
  float up = far.y;
  vec3 c = mix(vec3(0.115, 0.125, 0.36), vec3(0.012, 0.014, 0.060), smoothstep(0.25, -0.45, up));

  // The moon waits at the far end of the path.
  vec2 m = far - vec2(0.0, -0.10);
  float r = length(m), size = 0.215;
  float face = smoothstep(size + 0.002, size - 0.002, r);
  float marks = clouds(m * 11.0 + 3.0);
  c += vec3(0.42, 0.45, 0.88) * exp(-max(r - size, 0.0) / 0.13) * 0.5;
  c = mix(c, mix(vec3(0.93, 0.90, 0.82), vec3(0.66, 0.66, 0.74), smoothstep(0.42, 0.68, marks)), face);

  // Gates, from far to near, always walking towards us.
  float walk = fract(uTime * 0.13);
  for (int i = 9; i >= 0; i--) {
    float depth = 0.42 + (float(i) - walk) * 0.42;
    if (depth < 0.12) continue;
    float k = 0.36 / depth;
    vec2 p = vec2(far.x, -(far.y - 0.02)) / k;
    vec2 g = gate(p * vec2(1.0, 1.06), 0.0022 / k + 0.004);
    float haze = exp(-depth * 0.62);
    float near_ = smoothstep(0.12, 0.42, depth);
    vec3 red = vec3(0.92, 0.17, 0.09) * g.y * (0.42 + 0.58 * haze);
    // Fox fire lights the posts from the path.
    red += vec3(0.12, 0.17, 0.60) * smoothstep(0.7, -1.2, p.y) * 0.55 * haze * step(0.2, g.y);
    c = mix(c, mix(vec3(0.10, 0.11, 0.33), red, haze), g.x * near_ * 0.97);
  }
  float mist = clouds(vec2(at.x * 3.0 - uTime * 0.08, at.y * 6.0 + uTime * 0.03));
  c += vec3(0.16, 0.19, 0.50) * mist * smoothstep(0.0, 0.42, up) * 0.75;
  return c;
}

vec3 flame(vec2 at, vec4 f) {
  vec2 p = (at - f.xy) / f.z;
  p.x += (noise(vec2(p.y * 1.7 + uTime * 2.6, f.z * 90.0)) - 0.5) * 0.55 * smoothstep(0.5, -1.6, p.y);
  float tail = p.y < 0.0 ? 0.52 : 1.0;
  float d = length(vec2(p.x * (1.0 + 0.55 * smoothstep(0.0, -1.7, p.y)), p.y * tail));
  float lick = noise(vec2(p.x * 2.6, p.y * 2.0 + uTime * 3.4)) * 0.42;
  float body = smoothstep(1.0, 0.25, d + lick * smoothstep(0.3, -1.2, p.y));
  float heart = smoothstep(0.62, 0.0, length(p - vec2(0.0, 0.12)));
  return vec3(0.10, 0.22, 1.0) * body * 0.95 + vec3(0.42, 0.75, 1.0) * body * body * 0.75 + vec3(0.9, 0.97, 1.0) * heart * 0.95
       + vec3(0.10, 0.16, 0.62) * exp(-length(p) * 0.85) * 0.5;
}

vec3 effect(vec2 at) {
  vec3 c = night(at);
  for (int i = 0; i < 6; i++) if (uFlame[i].w < 0.0) c += flame(at, uFlame[i]);

  // The person, seen by moonlight, with a blue edge of light.
  vec2 e = vec2(0.007, 0.0);
  float who = texture(uPerson, toTexture(at)).r;
  float around = (texture(uPerson, toTexture(at + e.xy)).r + texture(uPerson, toTexture(at - e.xy)).r + texture(uPerson, toTexture(at + e.yx)).r + texture(uPerson, toTexture(at - e.yx)).r) * 0.25;
  // Until the outline arrives, an oval around the head has to do.
  float oval = smoothstep(1.0, 0.8, length((at - uHead + vec2(0.0, 0.06 * uTall)) / (uTall * vec2(0.52, 0.72))));
  float cut = mix(oval, smoothstep(0.35, 0.72, who), uHasPerson);
  vec3 raw = camera(at);
  vec3 moonlit = mix(vec3(luma(raw)), raw, 0.52) * vec3(0.62, 0.68, 1.02);
  moonlit = moonlit * (0.55 + 0.75 * luma(raw));
  moonlit += vec3(0.22, 0.32, 1.0) * smoothstep(0.95, 0.45, around) * 0.55;
  c = mix(c, moonlit, cut);

  // A soft shadow under the mask, then the mask itself.
  float under = costume(at - vec2(0.0, 0.010)).a;
  c *= 1.0 - 0.38 * under;
  vec4 worn = costume(at);
  c = c * (1.0 - worn.a) + worn.rgb;

  for (int i = 0; i < 6; i++) if (uFlame[i].w >= 0.0) c += flame(at, uFlame[i]);

  // Embers drifting up.
  vec2 g = vec2(at.x * 9.0, at.y * 9.0 + uTime * 0.55);
  vec2 id = floor(g), q = fract(g) - 0.5;
  vec2 off = vec2(hash(id) - 0.5, hash(id + 7.0) - 0.5) * 0.7;
  float spark = smoothstep(0.045, 0.0, length(q - off)) * step(0.72, hash(id + 3.0));
  c += vec3(0.45, 0.65, 1.0) * spark * (0.55 + 0.45 * sin(uTime * 5.0 + hash(id) * 40.0));
  return c;
}

// The ears do not fit in the window, and nor do the nearest flames.
vec4 spill(vec2 at) {
  vec4 worn = costume(at);
  float above = smoothstep(-0.30, -0.36, (at.y - uHead.y) / max(uTall, 0.01));
  vec4 c = worn * above;
  for (int i = 0; i < 6; i++) {
    if (uFlame[i].w < 0.0) continue;
    c.rgb += flame(at, uFlame[i]) * smoothstep(3.2, 1.6, length(at - uFlame[i].xy) / uFlame[i].z);
  }
  return c;
}
