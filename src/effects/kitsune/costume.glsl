#version 300 es
precision highp float;
in vec3 vNormal;
in vec2 vUv;
in float vPart;      // 0 for the mask, 1 for an ear
out vec4 oColour;
uniform sampler2D uPaint;

// An edge that is one pixel wide, wherever this value crosses the limit.
float sharp(float value, float limit) { return clamp(0.5 + (value - limit) / max(fwidth(value), 1e-5), 0.0, 1.0); }

void main() {
  vec3 n = normalize(vNormal);
  vec4 paint;
  float gloss;
  if (vPart < 0.5) {
    paint = texture(uPaint, vec2(vUv.x, 1.0 - vUv.y));
    gloss = 1.0;
  } else {
    // An ear: white fur outside in thin strands, red lacquer inside, a dark tip.
    float s = vUv.x, t = vUv.y, side = abs(s);
    float inner = sharp(0.60 - side - 0.16 * t, 0.0) * sharp(0.84 - t, 0.0);
    float strand = abs(fract(s * 9.0 + 0.5 * t) - 0.5);
    vec3 fur = mix(vec3(0.99, 0.97, 0.94), vec3(0.72, 0.72, 0.84), sharp(0.10 + 0.05 * sin(s * 31.0) - strand, 0.0) * 0.75);
    vec3 red = mix(vec3(0.24, 0.01, 0.06), vec3(0.84, 0.10, 0.16), smoothstep(0.05, 0.80, t));
    vec3 c = mix(fur, red, inner);
    c = mix(c, vec3(0.99, 0.97, 0.94), sharp(0.17 + 0.10 * sin(s * 27.0) - t, 0.0) * step(side, 0.60));
    c = mix(c, vec3(0.075, 0.055, 0.110), sharp(t - 0.84 - 0.035 * sin(s * 24.0), 0.0));
    // Tufts of fur at the root, instead of a straight cut.
    float cover = sharp(t - 0.035 - 0.055 * abs(fract(s * 4.5) - 0.5) * 2.0, 0.0);
    paint = vec4(c, 1.0) * cover;
    gloss = 0.35 * inner;
  }
  if (paint.a < 0.004) discard;

  vec3 moon = normalize(vec3(0.45, 0.75, 0.55)), fire = normalize(vec3(-0.85, -0.10, 0.45));
  float key = max(dot(n, moon), 0.0), fill = max(dot(n, fire), 0.0);
  // Lacquer has hard highlights.
  float shine = smoothstep(0.30, 0.72, pow(max(dot(n, normalize(moon + vec3(0, 0, 1))), 0.0), 60.0)) + 0.4 * smoothstep(0.35, 0.85, pow(max(dot(n, normalize(fire + vec3(0, 0, 1))), 0.0), 60.0));
  vec3 light = vec3(0.46, 0.46, 0.60) + vec3(0.62, 0.60, 0.52) * smoothstep(0.10, 0.85, key) + vec3(0.0, 0.06, 0.44) * pow(fill, 5.0);
  oColour = vec4(paint.rgb * light + paint.a * gloss * shine * vec3(0.55, 0.62, 0.80), paint.a);
}
