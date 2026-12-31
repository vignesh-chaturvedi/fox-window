#version 300 es
precision highp float;
in vec3 vAt;
in vec3 vFacing;
in vec2 vSpot;
in vec3 vCorner;
out vec4 oColour;
uniform float uSweep;      // everything above this height has been scanned
uniform float uPixel;

// The face as measured: flat triangles with a hairline on every side.
void main() {
  float done = clamp((uSweep - vAt.y) / uPixel + 0.5, 0.0, 1.0);
  if (done <= 0.0) discard;
  vec3 n = cross(dFdx(vAt), dFdy(vAt));
  n = normalize(n.z < 0.0 ? -n : n);
  vec3 smooth_ = normalize(vFacing);
  n = normalize(mix(n, smooth_, 0.35));

  float key = max(dot(n, normalize(vec3(-0.55, -0.65, 0.60))), 0.0);
  float fill = max(dot(n, normalize(vec3(0.85, 0.10, 0.45))), 0.0);
  float edge = pow(1.0 - max(smooth_.z, 0.0), 2.0);
  vec3 c = vec3(0.012, 0.030, 0.075) + vec3(0.10, 0.27, 0.47) * key * key + vec3(0.09, 0.08, 0.30) * fill * fill + vec3(0.10, 0.28, 0.42) * edge;

  vec3 far = vCorner / max(fwidth(vCorner), vec3(1e-6));
  float line = 1.0 - smoothstep(0.30, 1.20, min(far.x, min(far.y, far.z)));
  // The part that was just measured is still bright.
  float fresh = exp(-max(uSweep - vAt.y, 0.0) * 26.0);
  vec3 wire = mix(vec3(0.34, 0.66, 0.90), vec3(0.86, 0.97, 1.0), max(fresh, key * 0.6));
  c = mix(c + vec3(0.10, 0.32, 0.48) * fresh, wire, line * mix(0.55, 1.0, max(fresh, key * 0.5)));
  oColour = vec4(c, 1.0) * done;
}
