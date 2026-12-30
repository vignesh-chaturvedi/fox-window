#version 300 es
precision highp float;
in vec3 vNormal;
in vec2 vUv;
in float vPart;      // 0 for the mask, 1 for an ear
in float vLight;     // brightness of the camera picture here
out vec4 oColour;
uniform sampler2D uPaint;

void main() {
  vec3 n = normalize(vNormal);
  vec4 paint;
  float gloss;
  if (vPart < 0.5) {
    paint = texture(uPaint, vec2(vUv.x, 1.0 - vUv.y));
    gloss = 1.0;
  } else {
    // An ear: white fur outside, red lacquer inside, dark towards its root.
    float s = abs(vUv.x), t = vUv.y;
    float inner = smoothstep(0.62, 0.50, s + 0.12 * t) * smoothstep(0.02, 0.14, t) * smoothstep(0.93, 0.80, t);
    vec3 fur = mix(vec3(0.93, 0.90, 0.86), vec3(0.99, 0.97, 0.94), t);
    vec3 red = mix(vec3(0.30, 0.02, 0.07), vec3(0.80, 0.10, 0.17), smoothstep(0.05, 0.75, t));
    float strand = 0.5 + 0.5 * sin(vUv.x * 46.0 + t * 9.0);
    vec3 c = mix(fur * (0.93 + 0.07 * strand), red, inner);
    c = mix(c, vec3(0.10, 0.07, 0.12), smoothstep(0.80, 1.0, t) * 0.88);
    paint = vec4(c, smoothstep(1.0, 0.93, s) * smoothstep(0.0, 0.10, t));
    paint.rgb *= paint.a;
    gloss = 0.35 * inner;
  }
  if (paint.a < 0.004) discard;

  vec3 moon = normalize(vec3(0.45, 0.75, 0.55));
  vec3 fire = normalize(vec3(-0.75, -0.15, 0.55));
  float key = max(dot(n, moon), 0.0), fill = max(dot(n, fire), 0.0);
  float shine = pow(max(dot(n, normalize(moon + vec3(0, 0, 1))), 0.0), 60.0) + 0.6 * pow(max(dot(n, normalize(fire + vec3(0, 0, 1))), 0.0), 34.0);
  vec3 light = vec3(0.30, 0.32, 0.46) + vec3(0.78, 0.76, 0.74) * key + vec3(0.12, 0.17, 0.55) * fill;
  light *= 0.72 + 0.5 * vLight;
  oColour = vec4(paint.rgb * light + paint.a * gloss * shine * vec3(0.62, 0.68, 0.95), paint.a);
}
