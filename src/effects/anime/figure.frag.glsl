#version 300 es
precision highp float;
precision highp int;
precision highp sampler2DShadow;
in vec3 vRest;
in vec3 vNormal;
in vec3 vEye;
in vec2 vUv;
in vec4 vTrait;
in vec3 vSun;
layout(location = 0) out vec4 oColour;

const int INK = 0, SKIN = 1, WHITE = 2, IRIS = 3, MOUTH = 4, LINE = 5, HAIR = 6, CLOTH = 7, HORN = 8, FUR = 9, CHARM = 10;
uniform int uKind;
uniform float uTime;
uniform float uPower;
uniform float uLips;       // how far the lips are apart
uniform float uVeil;       // how much of a line shows through the hair in front of it
uniform vec3 uTone[6];     // light, middle, shade, deep, shine, tips
uniform vec3 uInkColour;
uniform vec3 uGlow;        // colour of the character's energy
uniform vec3 uRim;         // colour of the light from behind
uniform vec3 uKey;         // direction of the main light, towards it
uniform vec3 uBack;        // direction of the light from behind
uniform vec3 uHeadTurn[3]; // where the head's own x, y and z point
uniform vec2 uGrain;       // how far shadows reach over a surface before they count, and its softness
uniform float uStyle;      // 0 for the sorcerer, 1 for the oni
uniform float uRow;        // which strip of the line art
uniform bool uFace;        // the face itself, and not the neck or a hand
uniform vec4 uGaze;        // where the pupils are: left x, y and right x, y
uniform sampler2DShadow uShadow;
uniform sampler2D uPaint;  // ink, markings, blush
uniform sampler2D uFolds;
uniform sampler2D uLines;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

/** A hard step that is exactly one pixel soft. */
float cut(float v, float at) {
  float w = max(fwidth(v) * 0.75, 1e-4);
  return smoothstep(at - w, at + w, v);
}

/** 1 in the light, 0 where something else is in the way. */
float sunlight(float slack) {
  if (any(greaterThan(abs(vSun - 0.5), vec3(0.499)))) return 1.0;
  vec2 texel = 1.0 / vec2(textureSize(uShadow, 0));
  float sum = 0.0;
  sum += texture(uShadow, vec3(vSun.xy + texel * vec2(-0.9, -0.3), vSun.z - slack));
  sum += texture(uShadow, vec3(vSun.xy + texel * vec2(0.3, -0.9), vSun.z - slack));
  sum += texture(uShadow, vec3(vSun.xy + texel * vec2(0.9, 0.3), vSun.z - slack));
  sum += texture(uShadow, vec3(vSun.xy + texel * vec2(-0.3, 0.9), vSun.z - slack));
  return smoothstep(0.32, 0.68, sum * 0.25);
}

/** From the head's own space to the camera's. */
vec3 turned(vec3 v) { return uHeadTurn[0] * v.x + uHeadTurn[1] * v.y + uHeadTurn[2] * v.z; }

/** Light that comes around the edge from behind. */
float rim(vec3 n, float width) {
  return cut(1.0 - abs(n.z), 1.0 - width) * cut(dot(n, uBack), 0.05);
}

vec4 skin(vec3 n) {
  // Faces are drawn with simple shadows, so they are lit like a smooth egg.
  vec3 egg = normalize(turned(normalize((vRest - vec3(0, 161.5, 0.5)) / vec3(62.0, 150.0, 118.0))));
  vec3 soft = uFace ? normalize(mix(egg, n, 0.14)) : n;
  float lit = min(cut(dot(soft, uKey), 0.17), sunlight(uGrain.x));
  vec4 paint = uFace ? texture(uPaint, vUv) : vec4(0);
  vec3 colour = mix(uTone[2], uTone[0], lit);
  // A thin warm line where light turns into shadow.
  float edge = dot(soft, uKey) - 0.17;
  colour = mix(colour, uTone[1], cut(edge, 0.0) * (1.0 - cut(edge, uFace ? 0.022 : 0.035)) * lit);
  colour = mix(colour, mix(uTone[1], uTone[3], 1.0 - lit), paint.b * 0.55);
  if (uStyle < 0.5) {
    // Cracks that let the light out. It runs along them, away from the eye.
    float pulse = 0.5 + 0.5 * sin(uTime * 2.6 - length(vUv - vec2(0.66, 0.54)) * 46.0) + uPower;
    colour = mix(colour, uGlow, smoothstep(0.20, 0.36, paint.g));
    colour = mix(colour, mix(uGlow, vec3(1), clamp(0.55 + 0.45 * pulse, 0.0, 1.0)), smoothstep(0.62, 0.78, paint.g));
  } else {
    colour = mix(colour, mix(uTone[4] * 0.55, uTone[4], lit), smoothstep(0.42, 0.58, paint.g));
  }
  colour = mix(colour, uInkColour, smoothstep(0.42, 0.58, paint.r));
  if (uFace) colour = mix(colour, uRim, rim(soft, 0.36) * 0.7);
  else if (uStyle > 0.5 && abs(vRest.x) > 50.0) {
    // The oni's fingers are black, as if dipped in ink, and glow at the tips.
    float reach = abs(vRest.x) + noise(vRest.zy * 1.7) * 3.0;
    colour = mix(colour, mix(uTone[4], vec3(0.27, 0.09, 0.15), lit), cut(reach, 69.5));
    colour = mix(colour, uGlow, smoothstep(75.0, 77.5, abs(vRest.x)) * 0.9);
  }
  return vec4(colour, 1);
}

vec4 white() {
  float shade = 1.0 - cut(vRest.y, 0.0);
  float lit = cut(-(vUv.y - 0.40), 0.0);
  vec3 colour = mix(uTone[0], uTone[2], lit);
  return vec4(colour, 1.0);
}

vec4 iris() {
  float side = vUv.x < 0.5 ? 0.0 : 1.0;
  vec2 p = (vUv - vec2(mix(0.2455, 0.7545, side), 0.4985)) / vec2(0.1155, 0.2585);
  p *= 1.13;
  float r = length(p), a = atan(p.y, p.x);
  float cover = 1.0 - cut(r, 1.0);
  if (cover <= 0.0) discard;
  float ray = noise(vec2(a * 7.0, 3.0)) * 0.6 + noise(vec2(a * 17.0, 9.0)) * 0.4;
  vec3 colour;
  if (uStyle < 0.5) {
    float down = clamp(p.y * 0.5 + 0.5, 0.0, 1.0);
    colour = mix(uTone[2], uTone[1], smoothstep(0.10, 0.52, down + (ray - 0.5) * 0.22));
    colour = mix(colour, uTone[0], smoothstep(0.52, 0.98, down + (ray - 0.5) * 0.30));
    colour = mix(colour, uTone[3], cut(r, 0.87));
    colour = mix(colour, uTone[3], 1.0 - cut(r, 0.36));
    colour = mix(colour, vec3(1), (cut(r, 0.385) - cut(r, 0.455)) * 0.95);
  } else {
    colour = mix(uTone[0], uTone[1], smoothstep(0.18, 0.66, r + (ray - 0.5) * 0.4));
    colour = mix(colour, uTone[2], smoothstep(0.62, 0.9, r));
    colour = mix(colour, uTone[3], cut(r, 0.90));
    colour = mix(colour, uTone[3], 1.0 - cut(abs(p.x) / max(0.02, 0.17 * (1.0 - p.y * p.y * 1.5)), 1.0));
  }
  // The lids keep the upper part dark, and the light leaves two spots.
  colour *= mix(0.62, 1.0, cut(p.y, -0.52));
  float spot = 1.0 - cut(length((p - vec2(-0.36, -0.36)) / vec2(0.22, 0.27)), 1.0);
  float small = 1.0 - cut(length((p - vec2(0.40, 0.42)) / vec2(0.12, 0.13)), 1.0);
  colour = mix(colour, vec3(1), max(spot, small * 0.85));
  colour += uGlow * uPower * 0.35;
  return vec4(colour, 1.0) * cover;
}

vec4 mouth() {
  vec3 art = texture(uLines, vec2(vUv.x * 0.25, 0.75 + vUv.y * 0.25)).rgb;
  // Teeth are bright and the rest is not. Two flat tones do for both.
  float bright = dot(art, vec3(0.3, 0.6, 0.1));
  vec3 colour = mix(uTone[3], uTone[2], cut(bright, 0.30));
  colour = mix(colour, uTone[0], cut(bright, 0.72));
  // Closed lips are one dark line.
  return vec4(mix(uInkColour, colour, smoothstep(0.06, 0.2, uLips)), 1.0);
}

vec4 line() {
  float v = vUv.y, at = 0.5;
  if (uRow > 1.5) {
    // Brows are drawn thin. Make them stronger, on both sides of their middle.
    float s = (min(vUv.x, 1.0 - vUv.x) - 0.275) / 0.2;
    float middle = 0.505 + 0.125 * s * s;
    v = middle + (v - middle) / 2.1;
    at = 0.16;
  }
  float cover = texture(uLines, vec2(vUv.x, (clamp(v, 0.0, 1.0) + uRow) * 0.25)).r;
  cover = clamp((cover - at) / max(fwidth(cover), 0.02) + 0.5, 0.0, 1.0) * uVeil;
  return vec4(uTone[uRow > 1.5 ? 1 : 0], 1.0) * cover;
}

vec4 hair(vec3 n) {
  float across = vUv.x, down = vUv.y, seed = vTrait.z;
  // Fine strands bend the edge of every shadow into points.
  float strand = noise(vec2(across * 3.4 + seed * 71.0, down * 1.3 + seed * 9.0)) * 0.65 + noise(vec2(across * 9.0 + seed * 31.0, down * 2.1)) * 0.35 - 0.5;
  vec3 ball = turned(normalize((vRest - vec3(0, 163.5, 0.6)) / vec3(88.0, 134.0, 125.0)));
  vec3 soft = normalize(mix(normalize(ball), n, 0.62));
  float light = dot(soft, uKey) + strand * 0.34;
  float sun = sunlight(uGrain.y);
  float lit = min(cut(light, 0.27), sun);
  vec3 colour = mix(uTone[2], uTone[0], lit);
  colour = mix(colour, uTone[1], lit * (1.0 - cut(light, 0.50)));
  colour = mix(colour, uTone[3], (1.0 - cut(light, -0.34)) * (1.0 - lit));
  colour = mix(colour, uTone[5], smoothstep(0.45, 1.0, down + strand * 0.35) * 0.9);
  // The oni's hair is black where it grows.
  colour = mix(colour, uTone[3], (1.0 - smoothstep(0.04, 0.42, down + strand * 0.22)) * uStyle);
  // The shine runs across the locks in a jagged band.
  float shine = dot(soft, normalize(uKey + vec3(0, 0.25, 1.0)));
  float band = cut(shine + strand * 0.10, 0.955) * lit;
  colour = mix(colour, uTone[4], band);
  // Thin dark strands where locks lie over each other.
  float thin = abs(across - (seed - 0.5) * 1.1 - 0.25 * sin(down * 3.0 + seed * 20.0));
  colour = mix(colour, uTone[2], (1.0 - cut(thin, 0.03 * smoothstep(0.2, 0.75, down))) * lit);
  colour = mix(colour, uRim, rim(n, 0.42));
  return vec4(colour, 1.0);
}

/** The painted folds, smoothed so that a hard step through them has no corners. */
float folds(vec2 uv) {
  vec2 size = vec2(textureSize(uFolds, 0)) * 0.5;
  vec2 p = uv * size - 0.5, i = floor(p), f = p - i;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0, w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0;
  vec2 w3 = f * f * f / 6.0, w2 = 1.0 - w0 - w1 - w3;
  vec2 a = i - 0.5 + w1 / (w0 + w1), b = i + 1.5 + w3 / (w2 + w3), s = (w0 + w1);
  a = (a + 0.0) / size;
  b = (b + 0.0) / size;
  return mix(mix(textureLod(uFolds, b, 1.0).r, textureLod(uFolds, vec2(a.x, b.y), 1.0).r, s.x), mix(textureLod(uFolds, vec2(b.x, a.y), 1.0).r, textureLod(uFolds, a, 1.0).r, s.x), s.y);
}

vec4 cloth(vec3 n) {
  float fold = folds(vUv);
  float light = dot(n, uKey) * 0.62 + (min(fold, 0.86) - 0.80) * 2.1;
  float lit = min(cut(light, 0.20), sunlight(uGrain.y));
  vec3 colour = mix(uTone[2], uTone[1], lit);
  colour = mix(colour, uTone[0], lit * cut(light, 0.52));
  colour = mix(colour, uTone[3], 1.0 - cut(light, -0.42));
  // The figure fades into its own darkness towards the bottom.
  return vec4(mix(uTone[3], colour, smoothstep(96.0, 122.0, vRest.y)), 1.0);
}

vec4 horn(vec3 n) {
  float light = dot(n, uKey);
  float lit = min(cut(light, 0.22), sunlight(uGrain.y));
  vec3 colour = mix(uTone[2], uTone[0], lit);
  colour = mix(colour, mix(uTone[3], uTone[1], lit), smoothstep(0.15, 0.85, vUv.y));
  // Ridges run around it, closer to each other towards the root.
  float ridge = abs(fract(pow(vUv.y, 0.8) * 11.0 + 0.12 * vUv.x) - 0.5);
  colour = mix(colour, colour * 0.55, (1.0 - cut(ridge, 0.07)) * (1.0 - smoothstep(0.35, 0.7, vUv.y)));
  colour = mix(colour, uTone[4], cut(light, 0.88) * 0.85);
  colour = mix(colour, uRim, rim(n, 0.42));
  return vec4(colour, 1.0);
}

vec4 charm(vec3 n) {
  float lit = cut(dot(n, uKey), 0.1);
  return vec4(mix(uTone[2], uTone[0], lit), 1.0);
}

void main() {
  vec3 n = normalize(gl_FrontFacing ? vNormal : -vNormal);
  if (uKind == INK) oColour = vec4(uInkColour, 1.0);
  else if (uKind == SKIN) oColour = skin(n);
  else if (uKind == WHITE) oColour = white();
  else if (uKind == IRIS) oColour = iris();
  else if (uKind == MOUTH) oColour = mouth();
  else if (uKind == LINE) oColour = line();
  else if (uKind == HAIR || uKind == FUR) oColour = hair(n);
  else if (uKind == CLOTH) oColour = cloth(n);
  else if (uKind == HORN) oColour = horn(n);
  else oColour = charm(n);
}
