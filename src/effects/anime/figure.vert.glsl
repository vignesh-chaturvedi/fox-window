#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec3 aAt;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec4 aTrait;   // ink line, swing, a random number, group
layout(location = 4) in uvec4 aJoint;
layout(location = 5) in vec4 aPull;
layout(location = 6) in vec3 aMood;    // what the expression adds

uniform vec4 uJoint[129];  // three rows for every joint: from the figure to the camera
uniform vec3 uSwing[6];
uniform float uWind;       // how hard the energy pulls at the hair
uniform float uTime;
uniform vec4 uView;
uniform float uAspect;
uniform float uLens;       // tan of half the view of the camera
uniform float uMiddle;     // distance of the head
uniform float uFlat;       // 1 for a real lens, less for a flatter, drawn look
uniform float uInk;        // width of the ink line, in picture space. 0 for none
uniform float uInkFar;     // how far behind the surface it lies
uniform mat4 uSun;         // from the camera to the shadow map
uniform bool uShade;       // drawing the shadow map itself?

out vec3 vRest;
out vec3 vNormal;
out vec3 vEye;
out vec2 vUv;
out vec4 vTrait;
out vec3 vSun;

void main() {
  vec3 p = aAt + aMood;
  // Wind moves along each lock, and every lock has a rhythm of its own.
  float beat = uTime * (2.2 + 1.6 * aTrait.z) + aTrait.z * 43.0 - aUv.y * 2.4;
  vec3 wind = vec3(sin(beat), 0.55 + 0.45 * sin(beat * 1.31 + 1.0), 0.5 * cos(beat * 0.83)) * uWind;
  p += (uSwing[int(aTrait.w)] * (0.75 + 0.5 * aTrait.z) + wind) * aTrait.y;

  mat3x4 joint = mat3x4(0.0);
  for (int i = 0; i < 4; i++) {
    int j = int(aJoint[i]) * 3;
    joint += aPull[i] * mat3x4(uJoint[j], uJoint[j + 1], uJoint[j + 2]);
  }
  vec3 q = vec4(p, 1.0) * joint;
  vec3 n = normalize(vec4(aNormal, 0.0) * joint);

  vRest = p;
  vNormal = n;
  vEye = q;
  vUv = aUv;
  vTrait = aTrait;
  vec4 sun = uSun * vec4(q, 1.0);
  vSun = sun.xyz * 0.5 + 0.5;
  if (uShade) {
    gl_Position = sun;
    return;
  }
  float k = 0.5 / (mix(uMiddle, -q.z, uFlat) * uLens);
  vec2 at = vec2(uAspect * 0.5 + q.x * k, 0.5 - q.y * k);
  float far = 0.0;
  if (uInk > 0.0) {
    vec2 side = vec2(n.x, -n.y);
    at += side / max(length(side), 0.25) * uInk * aTrait.x;
    far = uInkFar;
  }
  vec2 s = (at - uView.xy) / uView.zw;
  gl_Position = vec4(s.x * 2.0 - 1.0, 1.0 - s.y * 2.0, clamp((-q.z - uMiddle) / 90.0 + far, -1.0, 1.0), 1.0);
}
