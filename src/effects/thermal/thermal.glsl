uniform sampler2D uSoft;
uniform sampler2D uWarmth;     // red: warmer or cooler, green: how much it counts
uniform vec4 uWarmthView;
uniform vec4 uBar;             // both ends of the colour scale, hot end first
uniform float uBarWide;

// Iron: the palette of most heat cameras. Every step has its own hue, so small
// differences can be told apart.
vec3 iron(float t) {
  const vec3 steps[9] = vec3[9](
    vec3(0.005, 0.004, 0.030), vec3(0.085, 0.010, 0.300), vec3(0.325, 0.010, 0.545), vec3(0.610, 0.045, 0.575), vec3(0.845, 0.190, 0.390),
    vec3(0.955, 0.385, 0.130), vec3(0.990, 0.620, 0.035), vec3(1.000, 0.850, 0.240), vec3(1.000, 0.995, 0.900));
  float at = clamp(t, 0.0, 1.0) * 8.0;
  int i = min(int(at), 7);
  return mix(steps[i], steps[i + 1], smoothstep(0.0, 1.0, at - float(i)) * 0.35 + (at - float(i)) * 0.65);
}

// Colour without brightness.
vec2 tint(vec3 c) { return c.rb / max(c.r + c.g + c.b, 0.05); }

vec3 effect(vec2 at) {
  vec2 t = toTexture(at);
  vec3 raw = texture(uVideo, t).rgb;
  vec2 soft = texture(uSoft, t).rg;
  float who = person(at);

  // Hands and neck have the colour of the face, whoever it belongs to.
  vec2 own = vec2(0);
  for (int i = 0; i < 5; i++) own += tint(camera(uSkin[i])) * 0.2;
  vec2 here = vec2(0);
  for (int i = 0; i < 6; i++) {
    float a = float(i) * 1.0472;
    here += tint(camera(at + 0.0045 * vec2(cos(a), sin(a)))) / 6.0;
  }
  float skin = smoothstep(0.125, 0.050, length((here - mix(vec2(0.42, 0.26), own, uHasSkin)) * vec2(1.0, 0.8)));

  vec4 warmth = texture(uWarmth, vec2(at.x - uWarmthView.x, uWarmthView.y + uWarmthView.w - at.y) / uWarmthView.zw);
  float face = warmth.g;
  skin = mix(skin, 1.0, face);

  float body = 0.40 + 0.16 * soft.g + skin * (0.34 - 0.06 * soft.g);
  body += (warmth.r - 0.5 * warmth.a) * face * 0.52;
  float room = 0.055 + 0.13 * soft.g + 0.03 * noise(at * 3.0 + 7.0);
  float heat = mix(room, body, who);

  // Good heat cameras press the outlines of a normal camera into the picture,
  // because warmth alone has none.
  float relief = luma(raw) - soft.r, form = soft.r - soft.g;
  heat += clamp(relief * 0.95, -0.17, 0.12) * mix(0.45, 1.0, who) + clamp(form * 0.42, -0.12, 0.10) * mix(0.4, 1.0, who);
  heat += (hash(floor(gl_FragCoord.xy * 0.5) + floor(uTime * 9.0) * 17.0) - 0.5) * 0.022;
  vec3 c = iron(heat);

  // The scale: which colour is how hot.
  if (uBarWide > 0.0) {
    vec2 along = uBar.zw - uBar.xy, to = at - uBar.xy;
    float share = dot(to, along) / dot(along, along);
    float far = max(abs(to.x * along.y - to.y * along.x) / length(along) - uBarWide, max(-share, share - 1.0) * length(along));
    c = mix(c, vec3(1.0), clamp(0.5 - (far - uPixel * 2.5) / uPixel, 0.0, 1.0));
    c = mix(c, iron(1.0 - share), clamp(0.5 - far / uPixel, 0.0, 1.0));
  }
  return c;
}
