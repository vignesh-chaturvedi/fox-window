// The window between the hands. Its edge is exactly one pixel wide.
uniform vec2 uCorner[4];
uniform float uOpen;    // 0 shut, 1 open
uniform float uFlash;   // 1 at the moment something new appears, then falls to 0
uniform float uSharpen; // how much to crisp up the camera picture
uniform vec2 uTexel;    // one pixel of the camera, in picture space
uniform float uLight;   // how bright the camera picture is, 1 as it comes

// Distance to the window's edge, negative inside. Works for any four corners
// that do not cross, so a dented window is fine too.
float windowEdge(vec2 p) {
  float best = 1e9, side = 1.0;
  for (int i = 0; i < 4; i++) {
    vec2 a = uCorner[i], b = uCorner[(i + 1) & 3];
    vec2 edge = b - a, to = p - a;
    vec2 gap = to - edge * clamp(dot(to, edge) / max(dot(edge, edge), 1e-9), 0.0, 1.0);
    best = min(best, dot(gap, gap));
    bvec3 c = bvec3(p.y >= a.y, p.y < b.y, edge.x * to.y > edge.y * to.x);
    if (all(c) || all(not(c))) side = -side;
  }
  return side * sqrt(best);
}

vec3 effect(vec2 at);
// What an effect lets out of the window: colour times cover, and cover.
vec4 spill(vec2 at);

// Cameras are a little soft. This lifts fine contrast, but never beyond what is
// already next to the pixel, so no bright halos appear.
vec3 crisp(vec2 at) {
  vec3 c = camera(at);
  vec3 n = camera(at - vec2(0, uTexel.y)), s = camera(at + vec2(0, uTexel.y));
  vec3 w = camera(at - vec2(uTexel.x, 0)), e = camera(at + vec2(uTexel.x, 0));
  vec3 low = min(c, min(min(n, s), min(w, e))), high = max(c, max(max(n, s), max(w, e)));
  return clamp(c + (c * 4.0 - n - s - w - e) * uSharpen, low, high);
}

void main() {
  vec3 colour = crisp(vAt) * uLight;
  if (uOpen > 0.0) {
    float inside = clamp(0.5 - windowEdge(vAt) / uPixel, 0.0, 1.0);
    // The world outside steps back while the window is open.
    vec3 back = mix(vec3(luma(colour)), colour, 0.72) * 0.74;
    colour = mix(colour, back, uOpen);
    if (inside > 0.0) colour = mix(colour, effect(vAt) + uFlash * 0.85, inside);
    vec4 out_ = spill(vAt) * smoothstep(0.55, 1.0, uOpen);
    colour = colour * (1.0 - out_.a) + out_.rgb;
  }
  oColour = vec4(colour, 1.0);
}
