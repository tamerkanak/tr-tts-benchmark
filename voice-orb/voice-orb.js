/*!
 * Voice orb by UV · https://github.com/imuvrays1/voice-orb
 * Copyright (c) 2026 UV · MIT License (see LICENSE). Keep this notice in copies.
 */

/*
 * A plain-JS port, for this page (no build step), of voice-orb at commit d3663a5:
 * src/lib/orb/shaders.ts, fluid.ts, renderer.ts, audio.ts (AnalyserLevels, SimulatedVoice),
 * src/data/orb.ts (palettes, defaults) and src/components/VoiceOrb.tsx (states, easing,
 * clocks). Changes for this page: one orb drawn straight into <canvas id="orb"> (no shared
 * hidden context, no React), no artwork type and no ?flow debug view, and a small API for
 * app.js:
 *   Orb.listen(audioElement)  route the page's <audio> through an analyser (once); resolves
 *                             when it is safe to call play()
 *   Orb.state(name)           the resting state while nothing plays: "ready" or "connecting"
 *   Orb.pulse(v)              a short swell without audio (a runner finishing the speed race)
 * The look is chosen on the canvas with data-variant (painted, glass, silk, halftone) and
 * data-palette (twilight, sunset, lagoon, forest, midnight); ?orb= and ?palette= in the
 * address override them for a quick preview.
 */
(() => {
  "use strict";

  /* ---------- palettes and the look (src/data/orb.ts) ---------- */

  // deep, mid, light, glint
  const PALETTES = {
    twilight: ["#4a3aff", "#8a7fff", "#d2cfff", "#f6c9ff"],
    sunset: ["#55206e", "#e8566c", "#ffab73", "#ffe6a6"],
    lagoon: ["#003f86", "#018dff", "#8fd2ff", "#c4fff1"],
    forest: ["#0b5134", "#1da463", "#93e2b6", "#fff0b8"],
    midnight: ["#080064", "#4a3aff", "#bfbaff", "#ffffff"],
  };

  const PARAMS = {
    speed: 1, warp: 0.8, sphere: 0.85, detail: 1.1, grain: 0.22,
    pulse: 0.6, highlight: 0.7, exposure: 0, saturation: 1, fluid: 0.7,
  };

  /* ---------- shaders (src/lib/orb/shaders.ts) ---------- */

  const VERTEX = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

  const PRELUDE = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 outColor;

uniform vec2 uResolution;
uniform float uTime;
uniform float uDrift;
uniform float uPulse;
uniform vec4 uBands;
uniform float uLevel;
uniform float uInput;
uniform float uThink;
uniform float uScale;
uniform float uDim;
uniform float uSeed;

uniform vec3 uC0;
uniform vec3 uC1;
uniform vec3 uC2;
uniform vec3 uC3;

uniform float uWarp;
uniform float uSphere;
uniform float uDetail;
uniform float uGrain;
uniform float uPulseAmt;
uniform float uHighlight;
uniform float uExposure;
uniform float uSaturation;

uniform sampler2D uFlow;
uniform sampler2D uFlowVelocity;
uniform float uFlowAmt;

const float PI = 3.14159265;
const vec3 LIGHT = vec3(-0.45, 0.55, 0.70);

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float grainHash(vec2 pixel, float frame) {
  uvec2 q = uvec2(ivec2(pixel)) * uvec2(1597334673u, 3812015801u);
  uint n = (q.x ^ q.y ^ (uint(frame) * 2654435761u)) * 1597334673u;
  return float(n) * (1.0 / 4294967295.0);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = r * p * 2.03 + 17.1;
    a *= 0.5;
  }
  return v;
}

vec2 flowUv(vec2 p) {
  return p * 0.5 + 0.5;
}

vec2 carried(vec2 p) {
  return p - texture(uFlow, flowUv(p)).xy * 2.0 * uFlowAmt;
}

vec2 sphereMap(vec2 p) {
  float z = sqrt(max(1.0 - dot(p, p), 0.0));
  return p / (1.0 + uSphere * z);
}

struct Ball {
  vec2 p;
  vec2 uv;
  vec3 n;
  float r;
  float mask;
};

Ball ball() {
  Ball b;
  b.p = (vUv - 0.5) * 2.0 / uScale;
  b.r = length(b.p);
  float aa = max(fwidth(b.r) * 1.25, 1e-4);
  b.mask = 1.0 - smoothstep(1.0 - aa, 1.0, b.r);
  float z = sqrt(max(1.0 - b.r * b.r, 0.0));
  b.n = vec3(b.p, z);
  b.uv = sphereMap(carried(b.p));

  float ph = fract(b.r * 1.35 - uPulse);
  float wave = sin(ph * 2.0 * PI) * smoothstep(0.0, 0.2, ph) * (1.0 - smoothstep(0.55, 1.0, ph));
  vec2 dir = b.r > 1e-4 ? b.p / b.r : vec2(0.0);
  b.uv += dir * wave * uBands.y * uPulseAmt * 0.075 * smoothstep(0.05, 0.3, b.r);
  b.uv *= 1.0 - uBands.x * 0.06;
  return b;
}

float fbmSoft(vec2 p) {
  return vnoise(p) * 0.66 + vnoise(p * 2.1 + 17.1) * 0.34;
}

float softLight(vec2 w, vec2 p, float size, float angle, float stretch) {
  vec2 d = w - p;
  float c = cos(angle);
  float s = sin(angle);
  d = vec2(c * d.x + s * d.y, -s * d.x + c * d.y);
  d.y *= stretch;
  return exp(-dot(d, d) * size);
}

vec3 field(vec2 uv, float t) {
  vec2 s = vec2(uSeed * 13.7, uSeed * 7.3);
  vec2 q = vec2(
    fbmSoft(uv * uDetail + s + vec2(0.0, t * 0.11)),
    fbmSoft(uv * uDetail + s + vec2(5.2, -t * 0.09))
  ) - 0.5;
  vec2 w = uv + q * uWarp * 1.3;
  vec2 q2 = vec2(
    fbmSoft(w * uDetail * 2.2 + s + vec2(t * 0.07, 3.1)),
    fbmSoft(w * uDetail * 2.2 + s + vec2(9.2, -t * 0.06))
  ) - 0.5;
  w += q2 * uWarp * 0.5;

  float a = uSeed * 6.2831;
  vec3 col = mix(uC1, uC2, 0.3);
  col = mix(col, uC0, softLight(w, vec2(cos(t * 0.21 + a), sin(t * 0.17 + a * 1.3)) * 0.55, 2.0, t * 0.05 + a, 1.4) * 0.9);
  col = mix(col, mix(uC0, uC1, 0.5), softLight(w, vec2(cos(t * 0.15 + a + 1.0), sin(t * 0.19 + a + 2.2)) * 0.45, 4.0, -t * 0.07 + a * 2.0, 2.6) * 0.8);
  col = mix(col, uC2, softLight(w, vec2(cos(t * 0.17 + a + 2.1), sin(t * 0.21 + a + 1.4)) * 0.5, 2.4, t * 0.04 + 1.1, 1.2) * 0.85);
  col = mix(col, uC2, softLight(w, vec2(cos(t * 0.25 + a + 3.3), sin(t * 0.13 + a + 4.4)) * 0.4, 6.0, t * 0.09 + a + 0.6, 3.0) * 0.75);
  col = mix(col, uC3, softLight(w, vec2(cos(t * 0.29 + a + 4.0), sin(t * 0.25 + a + 3.3)) * 0.42, 5.0, -t * 0.06 + 2.0, 1.6) * 0.8);
  col = mix(col, mix(uC3, vec3(1.0), 0.45), softLight(w, vec2(cos(t * 0.19 + a + 5.1), sin(t * 0.23 + a + 0.6)) * 0.35, 11.0, t * 0.08 + a, 2.2) * 0.7);
  col *= 0.94 + 0.12 * fbmSoft(w * 1.4 + s + t * 0.05);
  return col;
}

float diffuse(vec3 n) {
  return clamp(dot(n, normalize(LIGHT)), 0.0, 1.0);
}

vec3 voiceLight(Ball b) {
  float ph = fract(b.r * 1.35 - uPulse);
  float ring = smoothstep(0.0, 0.16, ph) * (1.0 - smoothstep(0.16, 0.5, ph));
  ring *= (1.0 - 0.55 * b.r) * smoothstep(0.05, 0.3, b.r);
  vec3 c = uC2 * ring * uBands.y * uPulseAmt * 0.14;

  float ang = atan(b.p.y, b.p.x);
  float aim = uDrift * 0.7 + uSeed * 6.0 - uInput * 1.2;
  float da = abs(mod(ang - aim + PI, 2.0 * PI) - PI);
  float arc = exp(-da * da * 2.6) * smoothstep(0.5, 0.9, b.r) * (1.0 - smoothstep(0.94, 1.0, b.r));
  float drive = clamp(uBands.w * 2.4 + uThink * 0.6 + uInput * 0.8, 0.0, 1.0);
  c += mix(uC2, uC3, 0.6) * arc * drive * uHighlight;
  return c;
}

vec3 finish(vec3 col) {
  float g = grainHash(gl_FragCoord.xy, floor(uTime * 24.0)) - 0.5;
  col += g * uGrain * 0.35;
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(l), col, uSaturation * (1.0 - uDim * 0.22));
  col *= 1.0 + uExposure - uDim * 0.05;
  return clamp(col, 0.0, 1.0);
}

void emit(vec3 col, float alpha) {
  outColor = vec4(col * alpha, alpha);
}
`;

  const FRAGMENTS = {
    painted: `${PRELUDE}
void main() {
  Ball b = ball();
  if (b.mask <= 0.0) { outColor = vec4(0.0); return; }
  vec3 col = field(b.uv, uDrift);
  col *= mix(0.74, 1.14, diffuse(b.n));
  float rim = pow(1.0 - b.n.z, 2.2);
  col = mix(col, uC0 * 0.85, rim * 0.42);
  vec3 h = normalize(normalize(LIGHT) + vec3(0.0, 0.0, 1.0));
  col += pow(clamp(dot(b.n, h), 0.0, 1.0), 9.0) * 0.1;
  col += voiceLight(b);
  emit(finish(col), b.mask);
}
`,
    glass: `${PRELUDE}
void main() {
  Ball b = ball();
  if (b.mask <= 0.0) { outColor = vec4(0.0); return; }
  float t = uDrift;
  vec2 refr = b.uv * (1.0 - 0.25 * b.n.z) + b.n.xy * 0.08;
  vec3 inside = field(refr * 1.1, t * 0.8);
  inside = mix(inside, mix(uC2, vec3(1.0), 0.3), 0.42);
  float n = fbmSoft(b.uv * uDetail * 2.0 + vec2(t * 0.2, -t * 0.15) + uSeed);
  float threads = pow(1.0 - abs(sin(n * 7.0 + t * 0.5)), 6.0);
  threads *= 0.18 + uLevel * 0.7 + uThink * 0.25 + uBands.x * 0.3;
  vec3 col = inside + mix(uC3, vec3(1.0), 0.3) * threads * 0.5 * (0.5 + uWarp * 0.5);
  float fres = pow(1.0 - b.n.z, 3.0);
  col = mix(col, mix(uC2, vec3(1.0), 0.55), fres * 0.85);
  col *= mix(0.84, 1.06, diffuse(b.n));
  vec3 h = normalize(normalize(LIGHT) + vec3(0.0, 0.0, 1.0));
  float spec = pow(clamp(dot(b.n, h), 0.0, 1.0), 70.0);
  col += spec * 0.9;
  col += voiceLight(b);
  emit(finish(col), b.mask);
}
`,
    silk: `${PRELUDE}
void main() {
  Ball b = ball();
  if (b.mask <= 0.0) { outColor = vec4(0.0); return; }
  float t = uDrift;
  vec2 uv = b.uv * 1.25;
  vec3 col = field(b.uv, t * 0.6) * 0.92;
  float amp = 0.16 + uLevel * 0.22 + uBands.x * 0.18;
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    float y = sin(uv.x * (2.1 + fi * 0.7) + t * (0.9 + fi * 0.25) + fi * 1.7 + uSeed * 6.0)
            * amp * (0.65 + 0.35 * sin(t * 0.3 + fi))
            + (fi - 1.5) * 0.27;
    y += (fbm(uv * uDetail + vec2(fi * 3.1, t * 0.1)) - 0.5) * uWarp * 0.5;
    float d = uv.y - y;
    float width = 0.06 + 0.06 * uBands.y + 0.02 * fi;
    float glow = exp(-d * d / (width * width));
    vec3 rc = i == 0 ? uC2 : (i == 1 ? uC3 : (i == 2 ? mix(uC2, vec3(1.0), 0.4) : uC3));
    vec3 add = rc * glow * (0.38 + 0.45 * uLevel);
    col = 1.0 - (1.0 - col) * (1.0 - add);
  }
  col *= mix(0.78, 1.1, diffuse(b.n));
  col = mix(col, uC0 * 0.8, pow(1.0 - b.n.z, 2.4) * 0.4);
  col += voiceLight(b);
  emit(finish(col), b.mask);
}
`,
    halftone: `${PRELUDE}
void main() {
  Ball b = ball();
  if (b.mask <= 0.0) { outColor = vec4(0.0); return; }
  float cells = 22.0;
  vec2 gv = b.p * cells * 0.5;
  vec2 id = floor(gv);
  vec2 f = fract(gv) - 0.5;
  vec2 cp = (id + 0.5) / (cells * 0.5);
  float inside = step(length(cp), 1.0);
  vec3 c = field(sphereMap(carried(cp)), uDrift);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float z = sqrt(max(1.0 - dot(cp, cp), 0.0));
  float shade = mix(0.7, 1.0, clamp(dot(vec3(cp, z), normalize(LIGHT)), 0.0, 1.0));
  float ph = fract(length(cp) * 1.35 - uPulse);
  float ring = (smoothstep(0.0, 0.16, ph) * (1.0 - smoothstep(0.16, 0.5, ph))) * uBands.y * uPulseAmt
             * smoothstep(0.05, 0.3, length(cp));
  float radius = sqrt(clamp(1.15 - l * shade, 0.08, 1.0)) * 0.52 * (0.9 + uLevel * 0.35 + ring * 0.4);
  float aa = fwidth(length(f)) * 1.2;
  float dot1 = 1.0 - smoothstep(radius - aa, radius, length(f));
  vec3 paper = mix(uC2, vec3(1.0), 0.8);
  vec3 ink = mix(uC0, uC1, smoothstep(0.35, 0.85, l));
  vec3 col = mix(paper, ink, dot1 * inside);
  col += voiceLight(b) * 0.5;
  emit(finish(col), b.mask);
}
`,
  };

  const UNIFORMS = [
    "uResolution", "uTime", "uDrift", "uPulse", "uBands", "uLevel", "uInput", "uThink",
    "uScale", "uDim", "uSeed", "uC0", "uC1", "uC2", "uC3", "uWarp", "uSphere", "uDetail",
    "uGrain", "uPulseAmt", "uHighlight", "uExposure", "uSaturation",
    "uFlow", "uFlowVelocity", "uFlowAmt",
  ];

  function compile(gl, type, source, name) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error(`[orb] ${name}:`, gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  function link(gl, fragment, uniforms, name) {
    const vs = compile(gl, gl.VERTEX_SHADER, VERTEX, name);
    const fs = compile(gl, gl.FRAGMENT_SHADER, fragment, name);
    if (!vs || !fs) return null;
    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.bindAttribLocation(program, 0, "aPos");
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.error(`[orb] ${name} link:`, gl.getProgramInfoLog(program));
      return null;
    }
    const loc = {};
    for (const u of uniforms) loc[u] = gl.getUniformLocation(program, u);
    return { program, loc };
  }

  /* ---------- the voice's liquid (src/lib/orb/fluid.ts) ----------
   * Stable fluids (Stam 1999; GPU Gems ch. 38) on a 128 x 128 half-float grid: splat,
   * advect, divergence, pressure (Jacobi), gradient, then carry an offset field that the
   * orb reads, so speech drags the colour into swirls and silence lets it drift home. */

  const FLUID_SIZE = 128;
  const VELOCITY_KEEP = 0.25;
  const OFFSET_KEEP = 0.35;
  const PRESSURE_KEEP = 0.8;
  const PRESSURE_ITERATIONS = 16;
  const SPLAT_COUNT = 3;
  const SPLAT_RING = 0.2;
  const SPLAT_RADIUS = 0.006;
  const SPLAT_FORCE = 9;
  const QUIET_AFTER = 6;

  const HEAD = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform vec2 uTexel;
`;

  const FLUID_PASSES = {
    splat: `${HEAD}
uniform sampler2D uVelocity;
uniform vec4 uSplats[${SPLAT_COUNT}];
uniform float uRadius;
void main() {
  vec2 v = texture(uVelocity, vUv).xy;
  for (int i = 0; i < ${SPLAT_COUNT}; i++) {
    vec2 d = vUv - uSplats[i].xy;
    v += uSplats[i].zw * exp(-dot(d, d) / uRadius);
  }
  outColor = vec4(v, 0.0, 1.0);
}
`,
    advect: `${HEAD}
uniform sampler2D uVelocity;
uniform sampler2D uSource;
uniform float uDt;
uniform float uKeep;
void main() {
  vec2 back = vUv - uDt * texture(uVelocity, vUv).xy;
  outColor = texture(uSource, back) * uKeep;
}
`,
    divergence: `${HEAD}
uniform sampler2D uVelocity;
void main() {
  vec2 c = texture(uVelocity, vUv).xy;
  float l = texture(uVelocity, vUv - vec2(uTexel.x, 0.0)).x;
  float r = texture(uVelocity, vUv + vec2(uTexel.x, 0.0)).x;
  float b = texture(uVelocity, vUv - vec2(0.0, uTexel.y)).y;
  float t = texture(uVelocity, vUv + vec2(0.0, uTexel.y)).y;
  if (vUv.x - uTexel.x < 0.0) l = -c.x;
  if (vUv.x + uTexel.x > 1.0) r = -c.x;
  if (vUv.y - uTexel.y < 0.0) b = -c.y;
  if (vUv.y + uTexel.y > 1.0) t = -c.y;
  outColor = vec4((r - l + t - b) / (2.0 * uTexel.x), 0.0, 0.0, 1.0);
}
`,
    pressure: `${HEAD}
uniform sampler2D uPressure;
uniform sampler2D uDivergence;
void main() {
  float l = texture(uPressure, vUv - vec2(uTexel.x, 0.0)).x;
  float r = texture(uPressure, vUv + vec2(uTexel.x, 0.0)).x;
  float b = texture(uPressure, vUv - vec2(0.0, uTexel.y)).x;
  float t = texture(uPressure, vUv + vec2(0.0, uTexel.y)).x;
  float div = texture(uDivergence, vUv).x;
  outColor = vec4((l + r + b + t - uTexel.x * uTexel.x * div) * 0.25, 0.0, 0.0, 1.0);
}
`,
    gradient: `${HEAD}
uniform sampler2D uPressure;
uniform sampler2D uVelocity;
void main() {
  float l = texture(uPressure, vUv - vec2(uTexel.x, 0.0)).x;
  float r = texture(uPressure, vUv + vec2(uTexel.x, 0.0)).x;
  float b = texture(uPressure, vUv - vec2(0.0, uTexel.y)).x;
  float t = texture(uPressure, vUv + vec2(0.0, uTexel.y)).x;
  vec2 v = texture(uVelocity, vUv).xy - vec2(r - l, t - b) / (2.0 * uTexel.x);
  outColor = vec4(v, 0.0, 1.0);
}
`,
    scale: `${HEAD}
uniform sampler2D uSource;
uniform float uKeep;
void main() {
  outColor = texture(uSource, vUv) * uKeep;
}
`,
    carry: `${HEAD}
uniform sampler2D uVelocity;
uniform sampler2D uOffset;
uniform float uDt;
uniform float uKeep;
void main() {
  vec2 v = texture(uVelocity, vUv).xy;
  vec2 d = texture(uOffset, vUv - uDt * v).xy;
  outColor = vec4((d + v * uDt) * uKeep, 0.0, 1.0);
}
`,
  };

  const PASS_UNIFORMS = [
    "uTexel", "uVelocity", "uSource", "uPressure", "uDivergence", "uOffset", "uSplats",
    "uRadius", "uDt", "uKeep",
  ];

  class Fluid {
    // null where the GPU cannot render to half-float textures: the orb then has no liquid
    static create(gl) {
      if (!gl.getExtension("EXT_color_buffer_float") && !gl.getExtension("EXT_color_buffer_half_float")) return null;
      const fluid = new Fluid(gl);
      for (const [name, source] of Object.entries(FLUID_PASSES)) {
        const pass = link(gl, source, PASS_UNIFORMS, `fluid ${name}`);
        if (!pass) return null;
        fluid.passes[name] = pass;
      }
      // one trial target: some drivers list the extension and still refuse
      const probe = fluid.target(gl.RG16F, gl.RG);
      if (!probe) return null;
      fluid.release(probe);
      return fluid;
    }

    constructor(gl) {
      this.gl = gl;
      this.passes = {};
    }

    target(internal, format) {
      const gl = this.gl;
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, internal, FLUID_SIZE, FLUID_SIZE, 0, format, gl.HALF_FLOAT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      if (ok) {
        gl.viewport(0, 0, FLUID_SIZE, FLUID_SIZE);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (!ok) {
        gl.deleteFramebuffer(fbo);
        gl.deleteTexture(texture);
        return null;
      }
      return { texture, fbo };
    }

    pair(internal, format) {
      return { read: this.target(internal, format), write: this.target(internal, format) };
    }

    release(t) {
      this.gl.deleteFramebuffer(t.fbo);
      this.gl.deleteTexture(t.texture);
    }

    createState(seed) {
      const gl = this.gl;
      return {
        velocity: this.pair(gl.RG16F, gl.RG),
        pressure: this.pair(gl.R16F, gl.RED),
        divergence: this.target(gl.R16F, gl.RED),
        offset: this.pair(gl.RG16F, gl.RG),
        phase: seed * 6.2831,
        quiet: 0,
      };
    }

    run(name, out, inputs, set) {
      const gl = this.gl;
      const pass = this.passes[name];
      gl.useProgram(pass.program);
      gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo);
      gl.uniform2f(pass.loc.uTexel, 1 / FLUID_SIZE, 1 / FLUID_SIZE);
      let unit = 0;
      for (const [uniform, texture] of Object.entries(inputs)) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.uniform1i(pass.loc[uniform], unit);
        unit++;
      }
      if (set) set(pass.loc);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    static swap(pair) {
      const t = pair.read;
      pair.read = pair.write;
      pair.write = t;
    }

    // advance the liquid by dt seconds; leaves the default framebuffer bound
    step(state, bands, dt) {
      if (dt <= 0) return;
      const gl = this.gl;
      const bass = bands[0], treble = bands[3];
      state.quiet = bass > 0.02 ? 0 : state.quiet + dt;
      if (state.quiet > QUIET_AFTER) return;

      gl.viewport(0, 0, FLUID_SIZE, FLUID_SIZE);
      const v = state.velocity;

      // 1. three pushes on a ring around the centre, the ring turning with the treble
      state.phase += dt * (0.35 + treble * 1.6);
      const splats = new Float32Array(SPLAT_COUNT * 4);
      const force = SPLAT_FORCE * bass * dt;
      const sway = Math.PI / 2 + Math.sin(state.phase * 0.9) * 0.9;
      for (let i = 0; i < SPLAT_COUNT; i++) {
        const a = state.phase + (i / SPLAT_COUNT) * Math.PI * 2;
        const dir = a + sway;
        splats.set([
          0.5 + Math.cos(a) * SPLAT_RING,
          0.5 + Math.sin(a) * SPLAT_RING,
          Math.cos(dir) * force,
          Math.sin(dir) * force,
        ], i * 4);
      }
      this.run("splat", v.write, { uVelocity: v.read.texture }, (loc) => {
        gl.uniform4fv(loc.uSplats, splats);
        gl.uniform1f(loc.uRadius, SPLAT_RADIUS);
      });
      Fluid.swap(v);

      // 2. advect the velocity along itself, letting it fade
      this.run("advect", v.write, { uVelocity: v.read.texture, uSource: v.read.texture }, (loc) => {
        gl.uniform1f(loc.uDt, dt);
        gl.uniform1f(loc.uKeep, Math.pow(VELOCITY_KEEP, dt));
      });
      Fluid.swap(v);

      // 3-5. project: remove the part of the flow that compresses, keep the swirl
      this.run("divergence", state.divergence, { uVelocity: v.read.texture });
      const p = state.pressure;
      this.run("scale", p.write, { uSource: p.read.texture }, (loc) => {
        gl.uniform1f(loc.uKeep, PRESSURE_KEEP);
      });
      Fluid.swap(p);
      for (let i = 0; i < PRESSURE_ITERATIONS; i++) {
        this.run("pressure", p.write, { uPressure: p.read.texture, uDivergence: state.divergence.texture });
        Fluid.swap(p);
      }
      this.run("gradient", v.write, { uPressure: p.read.texture, uVelocity: v.read.texture });
      Fluid.swap(v);

      // 6. carry the colour's offsets with the flow, relaxing them home
      const o = state.offset;
      this.run("carry", o.write, { uVelocity: v.read.texture, uOffset: o.read.texture }, (loc) => {
        gl.uniform1f(loc.uDt, dt);
        gl.uniform1f(loc.uKeep, Math.pow(OFFSET_KEEP, dt));
      });
      Fluid.swap(o);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
  }

  /* ---------- hearing a voice (src/lib/orb/audio.ts) ----------
   * Four bands (bass 90-350 Hz, low mid 350 Hz-1.1 kHz, high mid 1.1-2.8 kHz, treble
   * 2.8-7 kHz), each read in dB and scaled between its own recent floor and peak, so a
   * quiet and a loud recording both use the full range. */

  const EDGES = [90, 350, 1100, 2800, 7000];
  const DB_LOW = -95;
  const DB_HIGH = -20;
  const PEAK_FALL = 0.05;
  const FLOOR_RISE = 0.15;
  const MIN_SPAN = 0.14;

  const followEnv = (current, target, dt) =>
    current + (target - current) * (1 - Math.exp(-dt * (target > current ? 28 : 8)));
  const levelOf = (b) => Math.min(1, b[0] * 0.32 + b[1] * 0.36 + b[2] * 0.22 + b[3] * 0.1);

  class AnalyserLevels {
    constructor(analyser) {
      this.analyser = analyser;
      this.data = null;
      this.env = [0, 0, 0, 0];
      this.floor = [1, 1, 1, 1];
      this.peak = [0, 0, 0, 0];
    }

    read(dt) {
      const a = this.analyser;
      const step = dt || 1 / 60;
      if (!this.data || this.data.length !== a.frequencyBinCount) this.data = new Float32Array(a.frequencyBinCount);
      a.getFloatFrequencyData(this.data);
      const hzPerBin = a.context.sampleRate / a.fftSize;
      for (let band = 0; band < 4; band++) {
        const from = Math.max(1, Math.floor(EDGES[band] / hzPerBin));
        const to = Math.min(this.data.length, Math.ceil(EDGES[band + 1] / hzPerBin));
        // average the band's power, not its decibels, then back to decibels
        let power = 0;
        for (let i = from; i < to; i++) {
          const db = this.data[i];
          if (Number.isFinite(db)) power += Math.pow(10, db / 10);
        }
        const db = to > from && power > 0 ? 10 * Math.log10(power / (to - from)) : DB_LOW;
        const raw = Math.min(1, Math.max(0, (db - DB_LOW) / (DB_HIGH - DB_LOW)));
        this.floor[band] = Math.min(raw, this.floor[band] + FLOOR_RISE * step);
        this.peak[band] = Math.max(raw, this.peak[band] - PEAK_FALL * step);
        const span = Math.max(this.peak[band] - this.floor[band], MIN_SPAN);
        const value = Math.pow(Math.min(1, Math.max(0, (raw - this.floor[band]) / span)), 1.8);
        this.env[band] = followEnv(this.env[band], value, step);
      }
      return { bands: [...this.env], level: levelOf(this.env) };
    }
  }

  function hash(n) {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return s - Math.floor(s);
  }
  function noise(t) {
    const i = Math.floor(t);
    const f = t - i;
    const u = f * f * (3 - 2 * f);
    return hash(i) * (1 - u) + hash(i + 1) * u;
  }
  function smooth(edge0, edge1, x) {
    const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  }

  // speech, roughly: for a clip the orb cannot hear (audio started before Web Audio could)
  class SimulatedVoice {
    constructor(seed = 1) {
      this.seed = seed;
      this.t = seed * 7.31;
      this.env = [0, 0, 0, 0];
    }

    read(dt) {
      const step = dt || 1 / 60;
      this.t += step;
      const t = this.t;
      const s = this.seed * 19.7;
      const cycle = 2.6 + noise(Math.floor(t / 2.6) + s) * 0.8;
      const phase = (t % cycle) / cycle;
      const gate = smooth(0.0, 0.06, phase) * (1 - smooth(0.68 + noise(t * 0.3 + s) * 0.18, 0.86, phase));
      const rate = 4.6 + noise(t * 0.5 + s) * 1.6;
      const syllable = Math.pow(Math.max(0, Math.sin(t * rate * Math.PI * 2 + noise(t + s) * 2)), 1.6);
      const stress = 0.65 + 0.35 * noise(t * 2.2 + s * 2) * (1.2 - phase);
      const envelope = Math.min(1, gate * syllable * stress * 2.0);
      const sibilant = noise(t * 6 + s * 3) > 0.62 ? 1 : 0.25;
      const target = [
        envelope * (0.75 + 0.25 * noise(t * 3 + s)),
        envelope * (0.8 + 0.2 * noise(t * 5 + s + 4)),
        envelope * (0.45 + 0.35 * noise(t * 7 + s + 9)),
        envelope * 0.9 * sibilant,
      ];
      for (let band = 0; band < 4; band++) this.env[band] = followEnv(this.env[band], target[band], step);
      return { bands: [...this.env], level: levelOf(this.env) };
    }
  }

  const A = { ctx: null, levels: null, el: null, playing: false };

  function audioContext() {
    if (!A.ctx) {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return null;
      A.ctx = new C();
    }
    if (A.ctx.state === "suspended") A.ctx.resume().catch(() => {});
    return A.ctx;
  }
  // browsers only start audio after a user gesture, so open the context on the first one
  for (const ev of ["pointerdown", "keydown"]) window.addEventListener(ev, audioContext, { passive: true, capture: true });

  function watch(el) {
    if (A.watched === el) return;
    A.watched = el;
    el.addEventListener("playing", () => { A.playing = true; wake(); });
    for (const ev of ["pause", "ended", "emptied", "error"]) el.addEventListener(ev, () => { A.playing = false; });
  }

  // An element can be routed into Web Audio only once, so the analyser is kept.
  async function listen(el) {
    watch(el);
    if (A.el === el) { audioContext(); return; }
    const ctx = audioContext();
    if (!ctx) return;
    if (ctx.state !== "running") {
      await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 300))]);
    }
    // routing into a context that is not running would mute the clip: play it directly instead
    if (ctx.state !== "running") return;
    try {
      const source = ctx.createMediaElementSource(el);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.55;
      source.connect(analyser);
      analyser.connect(ctx.destination);
      A.levels = new AnalyserLevels(analyser);
      A.el = el;
    } catch (e) { /* already routed elsewhere: it still plays, and the orb simulates the voice */ }
  }

  /* ---------- the orb (src/components/VoiceOrb.tsx + renderer.ts) ---------- */

  // what each state eases toward: drift speed, connecting wander, colour drain, ball size
  const TARGETS = {
    dormant: { speed: 0, think: 0, dim: 1, scale: 0.9, voice: false },
    ready: { speed: 1, think: 0, dim: 0, scale: 0.96, voice: false },
    connecting: { speed: 2.2, think: 1, dim: 0, scale: 0.94, voice: false },
    talking: { speed: 2.4, think: 0, dim: 0, scale: 0.94, voice: true },
    settled: { speed: 0.45, think: 0, dim: 0.35, scale: 0.94, voice: false },
  };
  const EASE = 4;
  const SPEED_AFTER = 0.25;
  const PULSE_FROM = 0.45;
  const PULSE_TO = 1.1;
  const DRIFT_RATE = 0.42;
  const BREATH = 0.05;
  const ATTACK = 24;
  const RELEASE = 7;
  // Orb.pulse: how the swell spreads over the bands (bass stirs the liquid, low mid sends
  // a ring, treble lights the rim) and how fast it dies away, per second
  const KICK = [0.8, 1, 0.5, 0.7];
  const KICK_DECAY = 2.4;

  function seedFor(key) {
    let h = 2166136261;
    for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
    return ((h >>> 0) % 1000) / 1000;
  }

  function hexToRgb(hex) {
    const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex.trim());
    return m ? [1, 2, 3].map((i) => parseInt(m[i], 16) / 255) : [0.5, 0.5, 0.5];
  }

  const canvas = document.getElementById("orb");
  const query = new URLSearchParams(location.search);
  const pick = (options, ...wanted) => wanted.find((w) => w && Object.prototype.hasOwnProperty.call(options, w));
  const variant = canvas && pick(FRAGMENTS, query.get("orb"), canvas.dataset.variant, "painted");
  const paletteId = canvas && pick(PALETTES, query.get("palette"), canvas.dataset.palette, "lagoon");
  const stops = canvas ? PALETTES[paletteId] : PALETTES.lagoon;
  const colors = stops.map(hexToRgb);
  const seed = seedFor(paletteId || "lagoon");
  const sim = new SimulatedVoice(seed * 10 + 1);

  let base = "ready";
  let kick = 0;
  const cur = {
    time: 0, drift: seed * 40, pulse: 0, speed: 1, think: 0, dim: 0, scale: 0.96,
    bands: [0, 0, 0, 0], level: 0, talk: 0,
  };

  const stateNow = () => (A.playing || kick > 0.04 ? "talking" : base);

  function advance(dt) {
    const t = TARGETS[stateNow()];
    const k = 1 - Math.exp(-dt * EASE);
    const talking = A.playing;
    cur.talk = talking ? cur.talk + dt : 0;
    // hold the drift a moment after Play, then speed up
    const speedTarget = talking && cur.talk < SPEED_AFTER ? cur.speed : t.speed;
    cur.speed += (speedTarget - cur.speed) * k;
    cur.think += (t.think - cur.think) * k;
    cur.dim += (t.dim - cur.dim) * k;

    const heard = talking ? (A.levels && A.el && !A.el.paused ? A.levels : sim).read(dt) : null;
    const gain = smooth(PULSE_FROM, PULSE_TO, cur.talk);  // the voice fades in after the speed-up
    kick *= Math.exp(-dt * KICK_DECAY);
    const up = 1 - Math.exp(-dt * ATTACK);
    const down = 1 - Math.exp(-dt * RELEASE);
    const follow = (from, to) => from + (to - from) * (to > from ? up : down);
    for (let i = 0; i < 4; i++) {
      cur.bands[i] = follow(cur.bands[i], Math.max(heard ? heard.bands[i] * gain : 0, kick * KICK[i]));
    }
    cur.level = follow(cur.level, Math.max(heard ? heard.level * gain : 0, kick * 0.7));

    // the drift clock: time scaled by state plus the voice, so speech speeds it and
    // silence lets it coast without a jump
    cur.time += dt;
    cur.drift += dt * PARAMS.speed * (DRIFT_RATE * cur.speed + 0.9 * cur.level);
    cur.pulse += dt * (0.22 * cur.speed + 1.6 * cur.bands[1]);
    const breathe = Math.sin(cur.time * 2.4) * 0.012 * cur.think;
    const targetScale = t.scale + cur.level * (t.voice ? BREATH : 0.025) + breathe;
    cur.scale += (targetScale - cur.scale) * (1 - Math.exp(-dt * 9));
  }

  // no WebGL2 (or a shader that will not build): a still ball in the same palette, from CSS
  function fallback() {
    if (!canvas) return;
    canvas.style.setProperty("--orb-0", stops[0]);
    canvas.style.setProperty("--orb-1", stops[1]);
    canvas.style.setProperty("--orb-2", stops[2]);
    canvas.classList.add("fallback");
  }

  const gl = canvas && canvas.getContext("webgl2", {
    alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false,
    preserveDrawingBuffer: false, powerPreference: "default",
  });
  let prog = null, fluid = null, liquid = null, still = null;
  let raf = 0, last = 0, lost = false, visible = true, dirty = true;
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");

  function setup() {
    // the one triangle every program draws, bound once to attribute 0
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    // bound in place of a liquid: reads as no offset and no velocity
    still = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, still);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    prog = link(gl, FRAGMENTS[variant], UNIFORMS, variant);
    fluid = Fluid.create(gl);
    liquid = null;
    return Boolean(prog);
  }

  function draw(dt) {
    if (lost || gl.isContextLost()) return false;
    const w = canvas.width, h = canvas.height;
    if (!w || !h || !prog) return false;

    // the liquid first: its passes draw into their own textures
    if (fluid && PARAMS.fluid > 0) {
      if (!liquid && dt > 0 && cur.bands[0] > 0.02) liquid = fluid.createState(seed);
      if (liquid) fluid.step(liquid, cur.bands, dt);
    }

    const { loc } = prog;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(prog.program);
    gl.uniform2f(loc.uResolution, w, h);
    gl.uniform1f(loc.uTime, cur.time);
    gl.uniform1f(loc.uDrift, cur.drift);
    gl.uniform1f(loc.uPulse, cur.pulse);
    gl.uniform4f(loc.uBands, cur.bands[0], cur.bands[1], cur.bands[2], cur.bands[3]);
    gl.uniform1f(loc.uLevel, cur.level);
    gl.uniform1f(loc.uInput, 0);
    gl.uniform1f(loc.uThink, cur.think);
    gl.uniform1f(loc.uScale, cur.scale);
    gl.uniform1f(loc.uDim, cur.dim);
    gl.uniform1f(loc.uSeed, seed);
    gl.uniform3fv(loc.uC0, colors[0]);
    gl.uniform3fv(loc.uC1, colors[1]);
    gl.uniform3fv(loc.uC2, colors[2]);
    gl.uniform3fv(loc.uC3, colors[3]);
    gl.uniform1f(loc.uWarp, PARAMS.warp);
    gl.uniform1f(loc.uSphere, PARAMS.sphere);
    gl.uniform1f(loc.uDetail, PARAMS.detail);
    gl.uniform1f(loc.uGrain, PARAMS.grain);
    gl.uniform1f(loc.uPulseAmt, PARAMS.pulse);
    gl.uniform1f(loc.uHighlight, PARAMS.highlight);
    gl.uniform1f(loc.uExposure, PARAMS.exposure);
    gl.uniform1f(loc.uSaturation, PARAMS.saturation);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, liquid ? liquid.offset.read.texture : still);
    gl.uniform1i(loc.uFlow, 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, liquid ? liquid.velocity.read.texture : still);
    gl.uniform1i(loc.uFlowVelocity, 2);
    gl.uniform1f(loc.uFlowAmt, PARAMS.fluid);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }

  // draws only while on screen and in a visible tab; under reduced motion it holds a still frame
  function tick(now) {
    raf = 0;
    const dt = Math.min(Math.max((now - last) / 1000, 0), 1 / 20);  // no leap after a pause
    last = now;
    if (!visible || lost) return;
    const moving = !motion.matches;
    if (!moving && !dirty) return;
    const step = moving ? dt : 0;
    advance(step);
    if (draw(step)) dirty = false;
    if (moving && !document.hidden) raf = requestAnimationFrame(tick);
  }

  function wake() {
    if (raf || lost || !gl || !prog || document.hidden) return;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  }

  if (!gl || !setup()) {
    fallback();
  } else {
    // buffer at the display's pixels, capped at 2x
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const density = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(rect.width * density));
      const h = Math.max(1, Math.round(rect.height * density));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        dirty = true;
        wake();
      }
    };
    resize();
    new ResizeObserver(resize).observe(canvas);
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) wake();
    }).observe(canvas);
    document.addEventListener("visibilitychange", wake);
    motion.addEventListener("change", () => { dirty = true; wake(); });
    canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      lost = true;
      cancelAnimationFrame(raf);
      raf = 0;
    });
    canvas.addEventListener("webglcontextrestored", () => {
      lost = false;
      if (!setup()) return fallback();
      dirty = true;
      wake();
    });
    wake();
  }

  window.Orb = {
    listen,
    state: (name) => { if (TARGETS[name] && !TARGETS[name].voice) { base = name; dirty = true; wake(); } },
    pulse: (v) => { kick = Math.max(kick, Math.min(1, v)); wake(); },
    // for checks in the console
    look: () => ({ variant, palette: paletteId, webgl2: Boolean(prog), fluid: Boolean(fluid), state: stateNow() }),
    level: () => cur.level,
    running: () => Boolean(A.ctx) && A.ctx.state === "running",
  };
})();
