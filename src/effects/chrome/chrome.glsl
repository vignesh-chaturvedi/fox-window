uniform sampler2D uLean;       // which way the surface leans, and where the face is
uniform vec4 uLeanView;
uniform sampler2D uFine;

float box(vec2 p, vec2 middle, vec2 half_) {
  vec2 d = abs(p - middle) - half_;
  return max(d.x, d.y);
}
// What the metal sees: a photographer's studio. A bright ceiling, walls that get
// darker towards a black line at the height of the lens, a grey floor that gets
// lighter towards the viewer, and two large lamps.
vec3 studio(vec3 r, float lamps) {
  vec2 p = r.xy / (1.0 + max(r.z, -0.35));
  float line = p.y - 0.47 - 0.06 * p.x;
  vec3 wall = mix(vec3(0.018, 0.025, 0.040), vec3(0.260, 0.335, 0.440), smoothstep(0.0, 0.40, -line));
  wall = mix(wall, vec3(0.780, 0.855, 0.940), smoothstep(0.40, 0.92, -line));
  wall = mix(wall, vec3(1.02), smoothstep(0.88, 1.30, -line));
  vec3 ground = mix(vec3(0.018, 0.022, 0.032), vec3(0.330, 0.360, 0.410), smoothstep(0.02, 0.50, line));
  vec3 c = mix(wall, ground, smoothstep(-0.02, 0.02, line));
  c = mix(c, vec3(1.25), lamps * smoothstep(0.035, -0.035, box(p, vec2(-0.52, -0.30), vec2(0.110, 0.170))));
  return mix(c, vec3(1.05), lamps * smoothstep(0.070, -0.070, box(p, vec2(0.74, -0.16), vec2(0.100, 0.36))));
}
float fine(vec2 at) { return texture(uFine, toTexture(at)).r; }

vec3 effect(vec2 at) {
  vec3 lean = texture(uLean, vec2(at.x - uLeanView.x, uLeanView.y + uLeanView.w - at.y) / uLeanView.zw).xyz;
  // Strands and creases are pressed in, less on the face than elsewhere.
  const vec2 d = vec2(0.0016, 0.0);
  vec2 crease = vec2(fine(at + d.xy) - fine(at - d.xy), fine(at + d.yx) - fine(at - d.yx));
  vec2 slope = lean.xy - crease * mix(2.4, 1.7, lean.z);
  slope /= max(1.0, length(slope) / 0.985);
  vec3 n = vec3(slope, sqrt(1.0 - dot(slope, slope)));

  // Lamps would run down a face like wet paint, so there they are dimmed.
  vec3 c = studio(vec3(2.0 * n.z * n.xy, 2.0 * n.z * n.z - 1.0), 1.0 - 0.85 * lean.z);
  // Dark and light parts of the real picture show through, as if tarnished.
  float own = texture(uFine, toTexture(at)).g;
  c *= mix(0.80, 1.16, smoothstep(0.05, 0.65, own));
  // Seen edge-on, metal is brighter still.
  c += vec3(0.16, 0.19, 0.23) * pow(1.0 - n.z, 3.0);

  // Behind: the camera picture, stepped back into the dark.
  vec3 plain = camera(at);
  vec3 back = mix(vec3(luma(plain)), plain, 0.25) * vec3(0.17, 0.18, 0.21);
  return mix(back, c, person(at));
}
