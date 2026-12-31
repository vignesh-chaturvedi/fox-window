// An eclipse in an endless void, with the sorcerer in front of it.
uniform sampler2D uFigure;
uniform sampler2D uAura;  // the same, smaller and softer
uniform vec4 uFigureView;
uniform float uPresence;
uniform vec2 uHead;
uniform vec4 uEyes;
uniform float uSize;    // picture heights in one centimetre at the head
uniform float uPower;   // the mouth is wide open
uniform float uImpact;  // 1 when he appears, then falls to 0

const vec3 ICE = vec3(0.72, 0.95, 1.00);
const vec3 BLUE = vec3(0.13, 0.42, 1.00);
const vec3 VIOLET = vec3(0.33, 0.13, 0.86);

vec2 onFigure(vec2 at) { return vec2((at.x - uFigureView.x) / uFigureView.z, 1.0 - (at.y - uFigureView.y) / uFigureView.w); }
vec4 figure(vec2 at) { return textureLod(uFigure, onFigure(at), 0.0) * uPresence; }
/** How near the figure is, softened over so many centimetres. */
float aura(vec2 at, float centimetres) {
  return textureLod(uAura, onFigure(at), log2(centimetres * uSize / uPixel) - 2.0).a * uPresence;
}

/** Light that rushes out of the middle, one streak per cell. */
float streaks(float r, float a, float many, float speed, float seed, float px) {
  vec2 cell = vec2(a / 6.2831853 * many, log(r) * 2.3 - uTime * speed);
  float row = floor(cell.y);
  cell.x += row * 0.37;
  vec2 id = vec2(mod(floor(cell.x), many), row);
  float dice = hash(id * 1.7 + seed);
  if (dice < 0.62) return 0.0;
  vec2 f = fract(cell) - 0.5;
  float side = abs(f.x + (hash(id + seed + 5.0) - 0.5) * 0.7) * 6.2831853 * r / many;
  float width = mix(0.03, 0.11, hash(id + seed + 9.0)) * (0.5 + r * 0.03);
  float along = 1.0 - smoothstep(0.10, 0.42, abs(f.y));
  return clamp((width * along - side) / px + 0.5, 0.0, 1.0) * smoothstep(0.62, 0.9, dice);
}

/** A thin circle, exactly as wide as asked for. */
float circle(float r, float at, float width, float px) {
  return clamp((width * 0.5 - abs(r - at)) / px + 0.5, 0.0, 1.0);
}

/** Everything behind the figure. */
vec3 world(vec2 at, vec2 p) {
  float px = uPixel / uSize;
  float r = length(p), a = atan(p.y, p.x);
  float size = 19.0 + uPower * 2.5 + 0.25 * sin(uTime * 1.3);
  float out_ = max(r - size, 0.0);

  // Space is dragged around the hole in long arms.
  float turn = a + 26.0 / (r + 8.0) - uTime * 0.06;
  vec2 q = vec2(cos(turn), sin(turn)) * (2.0 + log(r + 1.0) * 1.5);
  float mist = clouds(q * 1.3 + vec2(uTime * 0.05, 3.0));
  float veil = clouds(q * 2.6 + mist * 2.2 - uTime * 0.04);
  vec3 colour = mix(vec3(0.012, 0.012, 0.050), vec3(0.055, 0.045, 0.210), mist);
  colour += VIOLET * pow(veil, 3.0) * 1.5 * exp(-out_ * 0.030);
  colour += BLUE * pow(veil, 5.0) * 3.0 * exp(-out_ * 0.060);

  float rush = streaks(r, a, 46.0, 0.34 + uPower * 0.8, 1.0, px) + 0.8 * streaks(r, a, 90.0, 0.55 + uPower, 7.0, px);
  colour += mix(BLUE, ICE, 0.75) * rush * smoothstep(size, size + 9.0, r);

  // The eclipse: a black disc with fire around its edge.
  float flare = noise(vec2(a * 3.2 + 4.0 * sin(a), uTime * 0.7)) * noise(vec2(a * 9.0, uTime * 1.3 + 20.0));
  float corona = exp(-out_ / (1.5 + 7.0 * flare + uPower * 3.0));
  float disc = clamp((r - size) / px + 0.5, 0.0, 1.0);
  colour = mix(vec3(0.004, 0.005, 0.022), colour, disc);
  colour += (mix(VIOLET, BLUE, corona) * 1.1 + ICE * pow(corona, 5.0) * 1.2) * corona * disc;
  colour = mix(colour, vec3(1), circle(r, size, 0.55, px) * (0.75 + 0.25 * sin(a * 2.0 + uTime)));

  // Rings of a seal turn slowly around it.
  float faint = 0.55 + 0.45 * uPower;
  float tick = abs(fract(a / 6.2831853 * 96.0 + uTime * 0.6) - 0.5) * 6.2831853 * r / 96.0;
  float ticks = clamp((0.07 - tick) / px + 0.5, 0.0, 1.0) * step(abs(r - size - 5.4), 0.55);
  float gap = step(0.18, fract(a / 6.2831853 * 6.0 - uTime * 0.05));
  colour += ICE * faint * (circle(r, size + 4.4, 0.13, px) + ticks + circle(r, size + 7.2, 0.28, px) * gap);

  // His energy burns around him, in flames with hard edges.
  float near = aura(at + vec2(0.0, 0.9 * uSize), 1.9) * 0.6 + aura(at + vec2(0.0, 2.6 * uSize), 3.8) * 0.4;
  vec2 up = p * vec2(0.36, 0.17) + vec2(0.0, uTime * 1.5);
  float fire = near + (noise(up + noise(up * 1.7 + 9.0) * 1.3) - 0.5) * 0.62 + uPower * 0.14;
  float w = fwidth(fire) * 0.8 + 1e-4;
  colour = mix(colour, colour * 0.4 + vec3(0.04, 0.13, 0.62), smoothstep(0.40 - w, 0.40 + w, fire) * 0.85);
  colour = mix(colour, vec3(0.10, 0.52, 1.00), smoothstep(0.52 - w, 0.52 + w, fire));
  colour = mix(colour, ICE, smoothstep(0.68 - w, 0.68 + w, fire));
  return colour;
}

vec3 effect(vec2 at) {
  vec2 p = (at - uHead) / uSize + vec2(0.0, 2.0);   // in centimetres
  float px = uPixel / uSize;
  vec4 him = figure(at);
  vec3 colour = him.a > 0.999 ? vec3(0) : world(at, p);

  // The eclipse lights him from behind, in a line along his outline.
  float reach = uPixel * 2.6 * max(1.0, uFigureView.w / uPixel / 1080.0);
  float edge = him.a - min(min(figure(at + vec2(reach, -reach * 0.6)).a, figure(at + vec2(-reach, -reach * 0.6)).a), figure(at + vec2(0.0, -reach * 1.2)).a);
  colour = colour * (1.0 - him.a) + him.rgb;
  colour = mix(colour, mix(ICE, vec3(1), 0.3), clamp(edge, 0.0, 1.0) * 0.9);

  // Eyes that burn. The light is small and sharp, with a thin flare to the sides.
  for (int i = 0; i < 2; i++) {
    vec2 e = (at - (i == 0 ? uEyes.xy : uEyes.zw)) / uSize;
    float glow = exp(-dot(e, e) * 0.55) * 0.16 + exp(-abs(e.y) * 6.0 - abs(e.x) * 0.28) * (0.14 + uPower * 0.5);
    colour += vec3(0.16, 0.62, 1.00) * glow * uPresence;
  }

  // Sparks drift up in front of everything.
  for (int i = 0; i < 2; i++) {
    float far = i == 0 ? 5.2 : 8.7;
    vec2 g = p / far + vec2(sin(uTime * 0.3 + float(i) * 2.0) * 0.3, uTime * (0.42 - 0.12 * float(i)));
    vec2 id = floor(g);
    float dice = hash(id + 31.0 * float(i));
    if (dice < 0.62) continue;
    vec2 f = (fract(g) - 0.5 - (vec2(hash(id + 3.0), hash(id + 8.0)) - 0.5) * 0.7) * far;
    float spin = uTime * (dice - 0.5) * 5.0 + dice * 40.0;
    f = mat2(cos(spin), sin(spin), -sin(spin), cos(spin)) * f;
    float bit = (abs(f.x) * (1.4 + 2.0 * abs(sin(spin * 0.7))) + abs(f.y)) - 0.30 * (dice - 0.4);
    colour = mix(colour, mix(BLUE, vec3(1), 0.75), clamp(0.5 - bit / px, 0.0, 1.0));
  }
  return impact(colour, him, p);
}
