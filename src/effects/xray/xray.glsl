uniform sampler2D uBones;      // how much bone each pixel looks through
uniform vec4 uBonesView;       // the part of the picture that texture covers
uniform sampler2D uPerson;
uniform float uHasPerson;

// Dark room, blue flesh, white bone.
vec3 film(float x) {
  vec3 c = mix(vec3(0.004, 0.008, 0.020), vec3(0.016, 0.075, 0.180), smoothstep(0.0, 0.26, x));
  c = mix(c, vec3(0.120, 0.420, 0.710), smoothstep(0.18, 0.48, x));
  c = mix(c, vec3(0.600, 0.870, 0.990), smoothstep(0.42, 0.72, x));
  return mix(c, vec3(1.0), smoothstep(0.68, 0.94, x));
}
float dark(float thick) { return 1.0 - exp(-max(thick, 0.0) * 0.58); }

vec3 effect(vec2 at) {
  vec2 uv = vec2(at.x - uBonesView.x, uBonesView.y + uBonesView.w - at.y) / uBonesView.zw;
  float bone = texture(uBones, uv).r;

  // Clinics sharpen their X-rays too: what is denser than its surroundings gets
  // brighter, what is thinner gets darker. Two scales, for edges and for shape.
  float fine = textureLod(uBones, uv, 2.5).r, broad = textureLod(uBones, uv, 5.0).r;
  float x = dark(bone) * 0.90;
  // Measured against what is around, so that dense places keep their detail.
  x += (bone - fine) / (fine + 0.9) * 0.30 + (bone - broad) / (broad + 1.3) * 0.20;

  // Flesh: a faint body, thin at its edges like anything round, that carries the
  // finer detail of the camera picture.
  float here = luma(camera(at)), around = 0.0, thick = 0.0;
  for (int i = 0; i < 12; i++) {
    float a = float(i) * 0.5236 + 0.4;
    vec2 to = vec2(cos(a), sin(a)) * (i % 2 == 0 ? 1.0 : 2.0);
    around += luma(camera(at + to * 0.0035)) / 12.0;
    thick += texture(uPerson, toTexture(at + to * 0.012)).r / 12.0;
  }
  float body = mix(0.4, sqrt(smoothstep(0.35, 1.0, thick)), uHasPerson);
  float flesh = body * (0.135 + 0.07 * around + 1.1 * clamp(here - around, -0.05, 0.08));
  x = max(x, 0.0) + flesh * (1.0 - 0.75 * smoothstep(0.05, 0.6, x));

  x += (hash(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) * 0.016;
  return film(clamp(x, 0.0, 1.0));
}
