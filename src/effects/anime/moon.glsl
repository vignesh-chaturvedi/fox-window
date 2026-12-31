// A blood moon behind the oni, with ink-black clouds, embers and slashes.
uniform sampler2D uFigure;
uniform sampler2D uAura;  // the same, smaller and softer
uniform vec4 uFigureView;
uniform float uPresence;
uniform vec2 uHead;
uniform vec4 uEyes;
uniform float uSize;    // picture heights in one centimetre at the head
uniform float uPower;   // the mouth is wide open
uniform float uImpact;  // 1 when he appears, then falls to 0

const vec3 NIGHT = vec3(0.045, 0.008, 0.022);
const vec3 BLOOD = vec3(0.62, 0.035, 0.070);
const vec3 FIRE = vec3(1.00, 0.33, 0.10);
const vec3 GOLD = vec3(1.00, 0.78, 0.42);

vec2 onFigure(vec2 at) { return vec2((at.x - uFigureView.x) / uFigureView.z, 1.0 - (at.y - uFigureView.y) / uFigureView.w); }
vec4 figure(vec2 at) { return textureLod(uFigure, onFigure(at), 0.0) * uPresence; }
/** How near the figure is, softened over so many centimetres. */
float aura(vec2 at, float centimetres) {
  return textureLod(uAura, onFigure(at), log2(centimetres * uSize / uPixel) - 2.0).a * uPresence;
}
float cut(float v, float at) {
  float w = fwidth(v) * 0.75 + 1e-4;
  return smoothstep(at - w, at + w, v);
}

/** A blade's path: flashes white, turns red and closes again. */
vec2 slash(vec2 p, float seed, float often) {
  float beat = uTime * often + seed * 7.3, turn = floor(beat), t = fract(beat) / often;
  float angle = (hash(vec2(turn, seed)) - 0.5) * 2.2 + (hash(vec2(seed, turn)) < 0.5 ? 0.6 : -0.6);
  vec2 way = vec2(cos(angle), sin(angle));
  vec2 q = p - (vec2(hash(vec2(turn, seed + 3.0)), hash(vec2(turn, seed + 5.0))) - 0.5) * vec2(34.0, 26.0);
  float along = dot(q, way), side = dot(q, vec2(-way.y, way.x));
  side += along * along * 0.0022 * (hash(vec2(turn, seed + 8.0)) - 0.5);
  float reach = 46.0 * smoothstep(0.0, 0.05, t);
  float width = 0.75 * (1.0 - smoothstep(0.03, 0.30, t)) * max(0.0, 1.0 - pow(abs(along) / reach, 2.0));
  float px = uPixel / uSize;
  return vec2(clamp((width * 0.45 - abs(side)) / px + 0.5, 0.0, 1.0), clamp((width - abs(side)) / px + 0.5, 0.0, 1.0)) * step(t, 0.32) * step(0.001, width);
}

/** Everything behind the figure. */
vec3 world(vec2 at, vec2 p) {
  float px = uPixel / uSize;
  // The sky, in flat tones like a print.
  float drift = clouds(p * vec2(0.022, 0.050) + vec2(uTime * 0.030, 2.0));
  float ink = clouds(p * vec2(0.045, 0.110) + vec2(uTime * 0.055, 0.0) + drift * 1.8);
  vec3 colour = mix(vec3(0.17, 0.014, 0.038), vec3(0.30, 0.018, 0.045), cut(drift, 0.46));

  // The moon is lit from below and cracked all the way through.
  vec2 m = p - vec2(5.0, -7.5);
  float r = length(m), size = 25.5 + uPower * 1.5;
  float moon = clamp((size - r) / px + 0.5, 0.0, 1.0);
  float crust = clouds(m * 0.13 + 7.0);
  float tone = m.y / size * 0.42 + crust * 0.9;
  vec3 stone = mix(vec3(0.50, 0.030, 0.050), vec3(0.74, 0.070, 0.060), cut(tone, 0.34));
  stone = mix(stone, vec3(0.93, 0.18, 0.08), cut(tone, 0.56));
  stone = mix(stone, vec3(1.00, 0.38, 0.14), cut(tone, 0.74));
  float a = atan(m.y, m.x);
  float vein = abs(noise(m * 0.16 + noise(m * 0.42) * 1.1) - 0.5) + 0.02 * (r / size);
  stone = mix(stone, mix(GOLD, vec3(1), 0.4 * uPower), 1.0 - cut(vein, 0.0085 + 0.012 * uPower));
  colour += BLOOD * exp(-max(r - size, 0.0) * 0.075) * (1.0 - moon) * 0.85;
  colour = mix(colour, stone, moon);
  colour = mix(colour, GOLD, clamp((0.32 - abs(r - size)) / px + 0.5, 0.0, 1.0) * (0.5 + 0.5 * sin(a - 1.2)));

  // Clouds of ink pass in front of it.
  float low = smoothstep(-6.0, 34.0, p.y) * 0.24 + smoothstep(16.0, 60.0, abs(p.x)) * 0.10;
  colour = mix(colour, vec3(0.34, 0.020, 0.045), cut(ink + low, 0.640));
  colour = mix(colour, vec3(0.13, 0.010, 0.030), cut(ink + low, 0.690));
  colour = mix(colour, NIGHT, cut(ink + low, 0.750));

  vec2 blade = max(slash(p, 1.0, 0.42 + uPower * 1.6), slash(p, 4.0, 0.31 + uPower * 2.1));
  colour = mix(colour, vec3(1.0, 0.12, 0.10), blade.y);
  colour = mix(colour, vec3(1), blade.x);

  // Black fire with a burning edge.
  float near = aura(at + vec2(0.0, 1.2 * uSize), 2.2) * 0.6 + aura(at + vec2(0.0, 3.4 * uSize), 4.6) * 0.4;
  vec2 up = p * vec2(0.30, 0.13) + vec2(0.0, uTime * 1.25);
  float fire = near + (noise(up + noise(up * 1.6 + 9.0) * 1.4) - 0.5) * 0.74 + uPower * 0.16;
  colour = mix(colour, vec3(0.80, 0.05, 0.06), cut(fire, 0.36));
  colour = mix(colour, NIGHT, cut(fire, 0.41));
  colour = mix(colour, vec3(0.86, 0.07, 0.06), cut(fire, 0.74));
  colour = mix(colour, FIRE, cut(fire, 0.86));
  return colour;
}

vec3 effect(vec2 at) {
  float px = uPixel / uSize;
  vec2 p = (at - uHead) / uSize;   // in centimetres
  // The ground shakes when he roars.
  p += vec2(sin(uTime * 71.0), cos(uTime * 83.0)) * 0.22 * uPower;
  vec4 him = figure(at);
  vec3 colour = him.a > 0.999 ? vec3(0) : world(at, p);

  // The moon draws a line of light around him.
  float reach = uPixel * 2.6 * max(1.0, uFigureView.w / uPixel / 1080.0);
  float edge = him.a - min(min(figure(at + vec2(reach, -reach * 0.6)).a, figure(at + vec2(-reach, -reach * 0.6)).a), figure(at + vec2(0.0, -reach * 1.2)).a);
  colour = colour * (1.0 - him.a) + him.rgb;
  colour = mix(colour, mix(FIRE, GOLD, 0.55), clamp(edge, 0.0, 1.0) * 0.95);

  for (int i = 0; i < 2; i++) {
    vec2 e = (at - (i == 0 ? uEyes.xy : uEyes.zw)) / uSize;
    float glow = exp(-dot(e, e) * 0.45) * 0.20 + exp(-abs(e.y) * 6.0 - abs(e.x) * 0.26) * (0.13 + uPower * 0.5);
    colour += vec3(1.00, 0.30, 0.08) * glow * uPresence;
  }

  // Embers rise in front of everything.
  for (int i = 0; i < 3; i++) {
    float far = 4.6 + 2.6 * float(i);
    vec2 g = p / far;
    g += vec2(sin(uTime * 0.7 + g.y * 1.3 + float(i) * 2.0) * 0.22, uTime * (0.62 - 0.13 * float(i)));
    vec2 id = floor(g);
    float dice = hash(id + 17.0 * float(i));
    if (dice < 0.66) continue;
    vec2 f = (fract(g) - 0.5 - (vec2(hash(id + 3.0), hash(id + 8.0)) - 0.5) * 0.7) * far;
    float bit = length(f * vec2(1.0, 0.72)) - 0.55 * (dice - 0.56) * (0.7 + 0.3 * sin(uTime * 9.0 + dice * 90.0));
    colour = mix(colour, mix(FIRE, GOLD, hash(id + 5.0)), clamp(0.5 - bit / px, 0.0, 1.0));
    colour += FIRE * exp(-max(bit, 0.0) * 5.0) * 0.16;
  }
  return impact(colour, him, p);
}
