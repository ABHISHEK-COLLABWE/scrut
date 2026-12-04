"use client";

import { useEffect, useRef } from "react";

/**
 * The scan's progress fill: Metalforge's `progress` effect, style `smoke`.
 *
 * Ported from the effect's own WGSL (the `mfp_smoke` branch of its progress
 * shader) so the front, the plume and the dither are the reference's maths.
 * The palette is the site's: near-black green ground, a deep emerald body and
 * a pale mint edge. The only change to the effect is the front's mapping: the
 * smoke stops in the bar's number gutter, and at 0% it is fully spent.
 */

const VERT = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;

out vec4 outColor;

uniform vec2 uSize;
uniform float uProgress;
uniform float uAlive;
uniform float uWarp;
uniform float uScale;
uniform float uSpan;
uniform float uDensity;
uniform float uTurbulence;
uniform float uChurn;
uniform float uGrain;
uniform float uFailed;
uniform vec3 uBg;
uniform vec3 uColor1;
uniform vec3 uColor2;
uniform vec3 uColor3;
uniform vec3 uEdge;

// The sheet's three noise helpers, verbatim.
float h21(vec2 p0) {
  vec2 p = fract(p0 * vec2(123.34, 345.45));
  p += vec2(dot(p, p + vec2(34.345, 34.345)));
  return fract(p.x * p.y);
}

float vn(vec2 p0) {
  vec2 i = floor(p0);
  vec2 f = fract(p0);
  vec2 w = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(h21(i), h21(i + vec2(1.0, 0.0)), w.x),
    mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), w.x),
    w.y
  );
}

float fbm(vec2 p0) {
  float v = 0.0;
  float a = 0.5;
  vec2 p = p0;
  for (int i = 0; i < 4; i++) {
    v += a * vn(p);
    p = p * 2.03 + vec2(11.7, 11.7);
    a *= 0.5;
  }
  return v;
}

// smoothstep with the edges the sheet's way round: half its calls run the
// ramp backwards, which GLSL leaves undefined unless the formula is spelled
// out. The sheet spells it out, so this port does too.
float sstep(float e0, float e1, float x) {
  float t = clamp((x - e0) / (e1 - e0), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

void main() {
  vec2 res = max(uSize, vec2(1.0));
  vec2 uv = gl_FragCoord.xy / res;
  float asp = res.x / res.y;
  vec2 p = vec2(uv.x * asp, uv.y);

  float uP = clamp(uProgress, 0.0, 1.0);
  float uA = clamp(uAlive, 0.0, 1.0);
  float t = uWarp;

  // The sheet's front is in aspect units. Keep it tied to the filled area,
  // not the number gutter, so the plume and the readout agree.
  float front = asp * uSpan * uP + 0.02;

  vec2 w = vec2(
    p.x * uScale - t * 0.12 * uA * uChurn,
    uv.y * 2.00 + t * 0.05 * uA * uChurn
  );
  float n = fbm(w + vec2(fbm(w * 1.70) * 1.60 * uTurbulence));
  float dens = sstep(
    0.62,
    0.05,
    (p.x - front) * 1.40 * uDensity + (0.5 - n) * 1.50 * uTurbulence
  );

  // A 0% bar has no plume at all; the sheet's front can bleed one pixel.
  dens *= smoothstep(0.0, 0.012, uP);

  vec3 bg = uBg;
  vec3 c1 = mix(uColor1, vec3(0.12, 0.02, 0.02), uFailed);
  vec3 c2 = mix(uColor2, vec3(0.55, 0.10, 0.10), uFailed);
  vec3 c3 = mix(uColor3, vec3(0.72, 0.11, 0.11), uFailed);
  vec3 edgeCol = mix(uEdge, vec3(0.78, 0.24, 0.24), uFailed);

  // The sheet's body maths, with a slow mottle so a long, low strip does not
  // read as a flat wash. n is the same field that shapes the front.
  float bodyTex = 0.62 + 0.38 * smoothstep(0.18, 0.82, n);
  vec3 smokeCol = c1 * dens;
  smokeCol += c2 * pow(max(dens, 0.0), 2.20) * 0.80 * bodyTex;
  smokeCol += c3 * pow(max(dens, 0.0), 7.00) * 0.65;

  // A short strip needs a little edge shading to read as a volume rather than
  // a flat wash. Kept subtle; the smoke does the rest.
  float mid = smoothstep(0.0, 0.22, uv.y) * smoothstep(0.0, 0.22, 1.0 - uv.y);
  smokeCol *= mix(0.92, 1.0, mid);

  // On a white bar the smoke is a dark fill, not an additive wash. The plume
  // feathers into the empty track; the edge supplies the definition.
  float fill = smoothstep(0.02, 0.72, dens);
  vec3 col = mix(bg, smokeCol, fill);

  // The visible plume's edge is where the smoke density crosses its midpoint.
  // Solving the sheet's density expression for x keeps the glow on the wavy
  // boundary instead of on a straight vertical line.
  float edgeX = front + (0.335 - (0.5 - n) * 1.50 * uTurbulence) / (1.40 * uDensity);
  float edgeD = p.x - edgeX;
  float edgeLine = exp(-pow(edgeD / 0.030, 2.0));
  float edgeHalo = exp(-pow(edgeD / 0.14, 2.0));
  float edgeWisp = 0.55 + 0.45 * fbm(w * 3.2 + vec2(0.0, 3.1));
  float edgeMix = smoothstep(0.0, 0.02, uP);

  // Outer contour: a deep green line that survives the white side. Inner rim:
  // the pale mint of the reference's leading edge, over the dark body only.
  vec3 outerEdge = mix(c2, edgeCol, 0.18);
  col = mix(col, outerEdge, edgeLine * 0.85 * edgeWisp * edgeMix);
  float innerLine = exp(-pow((edgeD + 0.050) / 0.025, 2.0));
  col = mix(
    col,
    edgeCol,
    innerLine * 0.55 * smoothstep(0.55, 0.95, dens) * edgeWisp * edgeMix
  );
  col = mix(col, c2, edgeHalo * (1.0 - fill) * 0.06 * edgeMix);
  col += edgeCol * edgeHalo * 0.10 * fill * edgeMix;

  // The sheet's dither, last and outside every branch.
  col += vec3(h21(gl_FragCoord.xy + vec2(floor(t * 24.0))) - 0.5) * uGrain;

  outColor = vec4(clamp(col, vec3(0.0), vec3(1.0)), 1.0);
}`;

/** The reference smoke preset from the effect's share URL. */
const SCALE = 1.3;
const DENSITY = 1;
const TURBULENCE = 1;
const CHURN = 1;
const GRAIN = 0.008;

/** The host's own rates: how fast activity rises and falls, and how the
 *  warped clock advances. From the effect's `progress` runner. */
const ACTIVITY_UP = 1.8;
const ACTIVITY_DOWN = 0.7;
const WARP_BASE = 0.45;
const WARP_ACTIVE = 0.85;

function hexToRgb(value: string, fallback: [number, number, number]) {
  const hex = value.trim().replace("#", "");
  if (hex.length !== 6) return fallback;
  const n = Number.parseInt(hex, 16);
  if (!Number.isFinite(n)) return fallback;
  return [
    ((n >> 16) & 255) / 255,
    ((n >> 8) & 255) / 255,
    (n & 255) / 255,
  ] as [number, number, number];
}

function compile(gl: WebGL2RenderingContext, type: number, src: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export default function ScanBarFx({
  progress,
  active,
  failed = false,
  className,
}: {
  /** 0–100, the run's proven completion. */
  progress: number;
  /** The run is still moving; drives the smoke's churn. */
  active: boolean;
  /** A stopped run keeps the bar, in the failure red. */
  failed?: boolean;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const progressRef = useRef(progress);
  const activeRef = useRef(active);
  const failedRef = useRef(failed);
  progressRef.current = progress;
  activeRef.current = active;
  failedRef.current = failed;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext("webgl2", {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: "low-power",
      premultipliedAlpha: false,
    });
    if (!gl) return; // CSS fill stays as the fallback.

    const vs = compile(gl, gl.VERTEX_SHADER, VERT);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    const program = vs && fs ? gl.createProgram() : null;
    if (!vs || !fs || !program) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      return;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return;
    }
    gl.useProgram(program);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.clearColor(0.0, 0.0, 0.0, 0.0);

    const u = (name: string) => gl.getUniformLocation(program, name);
    const loc = {
      size: u("uSize"),
      progress: u("uProgress"),
      alive: u("uAlive"),
      warp: u("uWarp"),
      scale: u("uScale"),
      span: u("uSpan"),
      density: u("uDensity"),
      turbulence: u("uTurbulence"),
      churn: u("uChurn"),
      grain: u("uGrain"),
      failed: u("uFailed"),
      bg: u("uBg"),
      c1: u("uColor1"),
      c2: u("uColor2"),
      c3: u("uColor3"),
      edge: u("uEdge"),
    };

    // The palette lives in CSS so the bar follows the site tokens rather than
    // carrying drifting hexes in the component.
    const css = getComputedStyle(canvas);
    const token = (name: string, fallback: string) =>
      css.getPropertyValue(name).trim() || fallback;
    const bg = hexToRgb(token("--bar-bg", "#05130E"), [0.02, 0.075, 0.055]);
    const c1 = hexToRgb(token("--bar-c1", "#061C12"), [0.024, 0.11, 0.07]);
    const c2 = hexToRgb(token("--bar-c2", "#0B5A3A"), [0.043, 0.35, 0.23]);
    const c3 = hexToRgb(token("--bar-c3", "#0B3B2A"), [0.043, 0.231, 0.165]);
    const edge = hexToRgb(token("--bar-edge", "#A7F3D0"), [0.655, 0.953, 0.816]);

    gl.uniform1f(loc.scale, SCALE);
    gl.uniform1f(loc.density, DENSITY);
    gl.uniform1f(loc.turbulence, TURBULENCE);
    gl.uniform1f(loc.churn, CHURN);
    gl.uniform1f(loc.grain, GRAIN);
    gl.uniform3fv(loc.bg, bg);
    gl.uniform3fv(loc.c1, c1);
    gl.uniform3fv(loc.c2, c2);
    gl.uniform3fv(loc.c3, c3);
    gl.uniform3fv(loc.edge, edge);

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    let width = 1;
    let height = 1;

    function resize() {
      const rect = canvas!.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (w === width && h === height) return;
      width = w;
      height = h;
      canvas!.width = w;
      canvas!.height = h;
      gl!.viewport(0, 0, w, h);
      gl!.uniform2f(loc.size, w, h);
      // The last 36 CSS px are the number's gutter. The smoke stops there,
      // exactly where the CSS fallback's width stops.
      gl!.uniform1f(loc.span, Math.max(0.55, 1 - 36 / Math.max(1, rect.width)));
    }

    // The displayed fill eases toward the reported value; the plume keeps its
    // own clock. Both start settled so the first frame is not a sweep from 0.
    let shown = progressRef.current / 100;
    let activity = activeRef.current ? 1 : 0;
    let warp = 12.7; // the runner's seeded start, fixed so frames are stable
    let frame: number | null = null;
    let last = 0;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    function paint() {
      gl!.uniform1f(loc.progress, shown);
      gl!.uniform1f(loc.alive, activity);
      gl!.uniform1f(loc.warp, warp);
      gl!.uniform1f(loc.failed, failedRef.current ? 1 : 0);
      gl!.drawArrays(gl!.TRIANGLES, 0, 3);
    }

    function tick(now: number) {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;

      const target = Math.min(1, Math.max(0, progressRef.current / 100));
      const live = activeRef.current ? 1 : 0;
      activity += (live - activity) * (1 - Math.exp(-(live ? ACTIVITY_UP : ACTIVITY_DOWN) * dt));
      warp += dt * (WARP_BASE + activity * WARP_ACTIVE);
      shown += (target - shown) * (1 - Math.exp(-3.2 * dt));

      paint();
      frame = requestAnimationFrame(tick);
    }

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    if (reduce) {
      // One settled frame: full agitation, no clock.
      shown = Math.min(1, Math.max(0, progressRef.current / 100));
      activity = 1;
      paint();
      return () => {
        ro.disconnect();
        gl.deleteVertexArray(vao);
        gl.deleteProgram(program);
        gl.deleteShader(vs);
        gl.deleteShader(fs);
      };
    }

    function onVisibility() {
      if (document.hidden) {
        if (frame !== null) cancelAnimationFrame(frame);
        frame = null;
        last = 0;
      } else if (frame === null) {
        frame = requestAnimationFrame(tick);
      }
    }
    document.addEventListener("visibilitychange", onVisibility);

    function onLost(event: Event) {
      event.preventDefault();
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      canvas!.style.visibility = "hidden"; // let the CSS fill take over
    }
    canvas.addEventListener("webglcontextlost", onLost);

    frame = requestAnimationFrame(tick);

    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", onVisibility);
      canvas.removeEventListener("webglcontextlost", onLost);
      ro.disconnect();
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className={className ? "scan-progress-canvas " + className : "scan-progress-canvas"}
      aria-hidden="true"
    />
  );
}
