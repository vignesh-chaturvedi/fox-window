uniform sampler2D uBones;      // how much bone each pixel looks through
uniform vec4 uBonesView;       // the part of the picture that texture covers
uniform float uRadius;         // softness of the flesh, in picture space
uniform sampler2D uPerson;
uniform float uHasPerson;

float bones(vec2 at) { return texture(uBones, vec2(at.x - uBonesView.x, uBonesView.y + uBonesView.w - at.y) / uBonesView.zw).r; }

// Dark room, blue flesh, white bone.
vec3 film(float x) {
  vec3 c = mix(vec3(0.004, 0.010, 0.028), vec3(0.020, 0.115, 0.290), smoothstep(0.0, 0.34, x));
  c = mix(c, vec3(0.260, 0.660, 0.960), smoothstep(0.26, 0.66, x));
  return mix(c, vec3(0.940, 0.985, 1.000), smoothstep(0.6, 0.97, x));
}

vec3 effect(vec2 at) {
  // Flesh: a faint body, thin at its edges like anything round, that carries
  // the finer detail of the camera picture. So the person is still there around
  // the bones.
  float here = luma(camera(at)), blurred = 0.0, thick = 0.0;
  for (int i = 0; i < 12; i++) {
    float a = float(i) * 0.5236 + 0.4;
    vec2 to = vec2(cos(a), sin(a)) * (i % 2 == 0 ? 1.0 : 2.0);
    blurred += luma(camera(at + to * uRadius * 0.5)) / 12.0;
    thick += texture(uPerson, toTexture(at + to * uRadius * 1.3)).r / 12.0;
  }
  float body = mix(0.35, sqrt(smoothstep(0.35, 1.0, thick)), uHasPerson);
  float flesh = 0.02 + 0.05 * blurred + body * (0.15 + 0.16 * blurred + 1.1 * clamp(here - blurred, -0.10, 0.14));

  float bone = bones(at);
  float x = 1.0 - exp(-(bone * 0.34 + max(flesh, 0.0) * (1.0 - 0.6 * smoothstep(0.0, 2.0, bone))));

  // A slow scan line, and the grain of a real film.
  float scan = fract(uTime * 0.22) * 1.6 - 0.3;
  x += 0.07 * exp(-pow((at.y - scan) / 0.012, 2.0)) + 0.035 * exp(-max(scan - at.y, 0.0) / 0.08) * step(at.y, scan);
  x += (hash(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) * 0.028;
  return film(clamp(x, 0.0, 1.0));
}
