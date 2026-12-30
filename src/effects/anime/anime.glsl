uniform sampler2D uSoft;   // brightness, blurred a little and blurred more
uniform sampler2D uPaint;  // the picture painted with a wide brush
uniform sampler2D uGain;   // what the network does to each piece of the face:
uniform sampler2D uLift;   // times this, plus that, in blue, green, red
uniform vec4 uCrop;        // picture space to the network's square
uniform float uPresence;   // how much of the drawn face to show

vec3 through(vec3 seen, vec3 gain, vec3 lift) { return (gain * (seen * 2.0 - 1.0) + lift).bgr * 0.5 + 0.5; }

// The painted look for everything that is not the face: a little brighter and
// stronger than the camera sees it.
vec3 paint(vec3 seen) {
  vec3 c = pow(seen, vec3(0.86));
  return mix(vec3(luma(c)), c, 1.22) * vec3(1.03, 1.0, 1.02) + 0.02;
}

// The curve that turns the wall next to the head from the colour `paint` gives
// it into the one the network drew. The whole room follows it, so no seam shows.
vec3 curve() {
  const vec2 WALL[4] = vec2[4](vec2(0.07, 0.10), vec2(0.93, 0.10), vec2(0.07, 0.42), vec2(0.93, 0.42));
  vec3 own = vec3(0), drawn = vec3(0);
  for (int i = 0; i < 4; i++) {
    vec2 c = WALL[i] - uCrop.zw;
    vec2 at = vec2(uCrop.x * c.x + uCrop.y * c.y, uCrop.x * c.y - uCrop.y * c.x) / dot(uCrop.xy, uCrop.xy);
    vec3 wall = texture(uPaint, toTexture(at)).rgb;
    own += 0.25 * paint(wall);
    drawn += 0.25 * through(wall.bgr, textureLod(uGain, WALL[i], 5.0).rgb, textureLod(uLift, WALL[i], 5.0).rgb);
  }
  return clamp(log(clamp(drawn, 0.02, 0.98)) / log(clamp(own, 0.02, 0.98)), 0.4, 2.2);
}

// Petals that tumble down on the wind. Colour times cover, and cover.
vec4 petals(vec2 at) {
  vec4 sum = vec4(0);
  for (float layer = 0.0; layer < 3.0; layer++) {
    float size = 3.6 + layer * 1.7, fall = 0.30 - 0.05 * layer;
    vec2 p = at * size + vec2(uTime * 0.17 * size, -uTime * fall * size) + layer * 7.3;
    p.x += 0.25 * sin(uTime * 0.7 + p.y * 1.3 + layer);
    vec2 cell = floor(p);
    float chance = hash(cell + layer * 31.0);
    if (chance < 0.72) continue;
    float own = fract(chance * 91.7) * 6.2832;
    vec2 q = fract(p) - 0.5 - 0.28 * vec2(sin(own * 3.0), cos(own * 5.0));
    float turn = own + uTime * (0.7 + 0.8 * fract(chance * 37.0));
    q = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * q;
    // Seen from the side, a petal is thin.
    q.x /= 0.35 + 0.65 * abs(cos(turn * 0.8 + own));
    // Two arcs that meet at the stalk, with a notch at the other end.
    float shape = max(length(q - vec2(0.045, 0.0)), length(q + vec2(0.045, 0.0))) - 0.095;
    shape = max(shape, 0.030 - length(q - vec2(0.0, 0.092)));
    float edge = uPixel * size * (1.0 + layer);
    float cover = smoothstep(edge, -edge, shape) * (0.95 - 0.2 * layer);
    vec3 pink = mix(vec3(1.0, 0.90, 0.93), vec3(0.98, 0.62, 0.74), smoothstep(-0.10, 0.10, -q.y));
    sum += vec4(pink, 1.0) * cover * (1.0 - sum.a);
  }
  return sum;
}

vec3 effect(vec2 at) {
  vec2 face = vec2(uCrop.x * at.x - uCrop.y * at.y, uCrop.y * at.x + uCrop.x * at.y) + uCrop.zw;
  vec3 flat_ = texture(uPaint, toTexture(at)).rgb;
  vec2 soft = texture(uSoft, toTexture(at)).rg;

  vec3 room = paint(flat_);
  if (uPresence > 0.0) room = pow(clamp(room, 0.0, 1.0), mix(vec3(1), curve(), uPresence));
  // Thin brown lines.
  float line = smoothstep(0.012, 0.05, (soft.g - soft.r) / (0.25 + soft.g));
  room *= mix(vec3(1), vec3(0.34, 0.24, 0.27), line * 0.8);

  vec2 edge = min(face, 1.0 - face);
  float cover = smoothstep(0.0, 0.16, min(edge.x, edge.y)) * uPresence;
  if (cover > 0.0) room = mix(room, through(camera(at).bgr, textureLod(uGain, face, 0.0).rgb, textureLod(uLift, face, 0.0).rgb), cover);

  vec4 petal = petals(at);
  return room * (1.0 - petal.a) + petal.rgb;
}
