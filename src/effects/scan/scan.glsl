uniform sampler2D uSoft;
uniform sampler2D uMesh;
uniform vec4 uMeshView;
uniform float uSweep;      // height of the scanning line
uniform float uBusy;       // 1 while it moves

float line(float far, float width) { return clamp(0.5 + (width * 0.5 - far) / uPixel, 0.0, 1.0); }

vec3 effect(vec2 at) {
  // Graph paper, with small crosses where the thicker lines would meet.
  const float square = 1.0 / 24.0;
  vec2 grid = abs(fract(at / square + 0.5) - 0.5) * square;
  vec2 big = abs(fract(at / (square * 4.0) + 0.5) - 0.5) * square * 4.0;
  vec3 c = vec3(0.010, 0.016, 0.036);
  c += vec3(0.030, 0.046, 0.080) * max(line(grid.x, uPixel), line(grid.y, uPixel));
  float cross_ = max(line(big.x, uPixel * 1.5) * step(big.y, 0.0055), line(big.y, uPixel * 1.5) * step(big.x, 0.0055));
  c = mix(c, vec3(0.32, 0.45, 0.62), cross_);

  // The person in points of light, in rows that are half a step apart.
  const vec2 pitch = vec2(0.0050, 0.00433);
  float row = floor(at.y / pitch.y);
  vec2 cell = vec2(floor(at.x / pitch.x + 0.5 * mod(row, 2.0)), row);
  vec2 middle = vec2((cell.x + 0.5 - 0.5 * mod(row, 2.0)) * pitch.x, (row + 0.5) * pitch.y);
  float bright = luma(camera(middle));
  vec2 soft = texture(uSoft, toTexture(middle)).rg;
  // What is lighter than its surroundings gets lighter still.
  float tone = clamp(0.10 + 0.62 * soft.g + 1.7 * (bright - soft.g) + 0.10, 0.0, 1.0);
  float cover = person(middle);
  float radius = pitch.y * 0.56 * sqrt(tone) * mix(0.30, 1.0, cover);
  float spot = clamp(0.5 + (radius - length(at - middle)) / uPixel, 0.0, 1.0);
  c = mix(c, mix(vec3(0.20, 0.38, 0.60), vec3(0.82, 0.93, 1.0), tone * tone) * mix(0.34, 1.0, cover), spot);

  vec4 mesh = texture(uMesh, vec2(at.x - uMeshView.x, uMeshView.y + uMeshView.w - at.y) / uMeshView.zw);
  c = c * (1.0 - mesh.a) + mesh.rgb;

  // The scanning line, with a short trail on the side it came from.
  float past = uSweep - at.y;
  c += vec3(0.10, 0.34, 0.50) * uBusy * exp(-max(past, 0.0) * 34.0) * step(0.0, past) * 0.55;
  return mix(c, vec3(0.90, 0.99, 1.0), line(abs(past), uPixel * 2.5) * uBusy);
}
