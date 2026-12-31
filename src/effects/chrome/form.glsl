uniform sampler2D uSoft;
uniform sampler2D uBulk;       // how deep into the body a spot is, softened twice
uniform sampler2D uShape;      // the way the face faces, and how much that counts

float height(vec2 at) {
  vec2 t = toTexture(at), b = texture(uBulk, t).rg;
  return (0.35 * b.r + 0.90 * b.g) * 0.060 + texture(uSoft, t).g * 0.052;
}

// Which way the surface leans, across and down. The body is blown up like a
// balloon with its larger folds pressed in. The face has a true shape.
void main() {
  const vec2 e = vec2(0.0070, 0.0);
  vec2 lean = -vec2(height(vAt + e.xy) - height(vAt - e.xy), height(vAt + e.yx) - height(vAt - e.yx)) / (2.0 * e.x);
  lean /= sqrt(1.0 + dot(lean, lean));
  vec4 shape = texture(uShape, vUv);
  vec2 face = shape.a > 0.0 ? shape.xy : vec2(0);
  oColour = vec4(mix(lean, face, shape.a), shape.a, 1.0);
}
