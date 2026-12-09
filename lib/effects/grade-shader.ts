import { getFilter } from "../strip/filters.ts";
import type { ColorId } from "./catalog.ts";
import type { GradeOptions, GradeSettings } from "./runtime.ts";

/**
 * Live colour grading + beauty in one GPU pass (shared WebGL renderer).
 *
 * Colour looks use the *same parameters* as the studio's photo filters, so
 * "Film" live and "Film" on the strip match. Beauty:
 * - Smooth skin: an edge-preserving (bilateral) blur, limited to skin tones
 *   inside the face ellipse, so eyes, brows, lips and hair stay crisp.
 * - Soft glow: soft focus plus a highlight-only bloom from a low mip level
 *   (a cheap, wide blur); the brightness lift is capped to keep skin natural.
 * - Warm light: a gentle golden shift.
 * Straight alpha in, premultiplied out, so overlays can be graded too.
 */

export const STUDIO_FILTER: Record<ColorId, string> = {
  film: "film",
  peach: "peach",
  dreamy: "dreamy",
  vintage: "vintage",
  mono: "seoul",
};

export const GRADE_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const GRADE_FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D tSource;
uniform vec2 uSize;
uniform float uBrightness, uContrast, uSaturation, uWarmth, uRosy, uFade, uSepia, uGrain, uVignette, uSeed;
uniform float uSmooth, uGlow, uWarm;
uniform vec4 uFace;
uniform float uFaceAngle, uFaceSize, uHasFace;
varying vec2 vUv;

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

void main() {
  vec4 src = texture2D(tSource, vUv);
  vec3 c = src.rgb;
  float a = src.a;
  vec2 px = vec2(vUv.x * uSize.x, (1.0 - vUv.y) * uSize.y);

  if (uSmooth > 0.0 && uHasFace > 0.5) {
    vec2 d = px - uFace.xy;
    float ca = cos(uFaceAngle);
    float sa = sin(uFaceAngle);
    vec2 r = vec2(ca * d.x + sa * d.y, -sa * d.x + ca * d.y) / uFace.zw;
    float inside = 1.0 - smoothstep(0.78, 1.0, length(r));
    if (inside > 0.0) {
      float cb = -0.1687 * c.r - 0.3313 * c.g + 0.5 * c.b + 0.5;
      float cr = 0.5 * c.r - 0.4187 * c.g - 0.0813 * c.b + 0.5;
      float skin = (1.0 - smoothstep(0.0, 0.05, abs(cr - 0.6) - 0.07)) * (1.0 - smoothstep(0.0, 0.06, abs(cb - 0.41) - 0.1));
      vec2 texel = 1.0 / uSize;
      float stepPx = max(1.0, uFaceSize * 0.011);
      vec3 sum = c;
      float wsum = 1.0;
      for (int i = 0; i < 12; i++) {
        float ang = float(i) * 0.5236 + 0.26;
        vec2 dir = vec2(cos(ang), sin(ang));
        for (int j = 1; j <= 3; j++) {
          vec3 s = texture2D(tSource, vUv + dir * float(j) * stepPx * texel).rgb;
          vec3 dd = s - c;
          float w = exp(-dot(dd, dd) * 140.0);
          sum += s * w;
          wsum += w;
        }
      }
      c = mix(c, sum / wsum, uSmooth * 0.9 * inside * skin);
    }
  }

  if (uGlow > 0.0) {
    // Diffusion-style glow: a gentle soft focus plus a bloom from highlights
    // only, so mid-tones (skin) keep their colour. The overall lift is capped
    // so the effect never washes the picture out.
    vec3 blur = textureLod(tSource, vUv, 4.0).rgb;
    vec3 lw = vec3(0.299, 0.587, 0.114);
    float l0 = dot(c, lw);
    vec3 bloom = blur * smoothstep(0.55, 0.95, dot(blur, lw));
    c = mix(c, blur, uGlow * 0.16);
    c = 1.0 - (1.0 - c) * (1.0 - bloom * uGlow * 0.5);
    float l1 = dot(c, lw);
    float cap = l0 + 0.05 * uGlow;
    if (l1 > cap) c *= cap / l1;
  }

  if (uWarm > 0.0) {
    c += uWarm * vec3(0.04, 0.012, -0.045);
    c = mix(c, c * vec3(1.05, 1.0, 0.9), uWarm * 0.5);
  }

  c = (c - 0.5) * uContrast + 0.5 + uBrightness;
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = l + (c - l) * uSaturation;
  vec3 sep = vec3(dot(c, vec3(0.393, 0.769, 0.189)), dot(c, vec3(0.349, 0.686, 0.168)), dot(c, vec3(0.272, 0.534, 0.131)));
  c = mix(c, sep, uSepia);
  c += vec3(uWarmth + uRosy, uRosy * 0.2, -uWarmth + uRosy * 0.6);
  c = uFade + c * (1.0 - uFade);
  if (uVignette > 0.0) {
    float dist = length((vUv - 0.5) * uSize) / length(uSize * 0.5);
    c *= 1.0 - uVignette * pow(dist, 2.2);
  }
  if (uGrain > 0.0) c += (hash(px + uSeed) - 0.5) * uGrain * 2.0;
  c = clamp(c, 0.0, 1.0);
  gl_FragColor = vec4(c * a, a);
}
`;

export interface GradeUniformValues {
  uBrightness: number;
  uContrast: number;
  uSaturation: number;
  uWarmth: number;
  uRosy: number;
  uFade: number;
  uSepia: number;
  uGrain: number;
  uVignette: number;
  uSmooth: number;
  uGlow: number;
  uWarm: number;
}

/** Shader values for a selection: studio filter params scaled by strength. */
export function gradeUniforms(settings: GradeSettings, options: GradeOptions): GradeUniformValues {
  const a = settings.color ? settings.colorAmount : 0;
  const p = (settings.color && getFilter(STUDIO_FILTER[settings.color]).params) || {};
  return {
    uBrightness: ((p.brightness ?? 0) / 255) * a,
    uContrast: 1 + ((p.contrast ?? 1) - 1) * a,
    uSaturation: 1 + ((p.saturation ?? 1) - 1) * a,
    uWarmth: ((p.warmth ?? 0) / 255) * a,
    uRosy: ((p.rosy ?? 0) / 255) * a,
    uFade: ((p.fade ?? 0) / 255) * a,
    uSepia: (p.sepia ?? 0) * a,
    // Live grain is subtler than on paper; it moves.
    uGrain: ((p.grain ?? 0) / 255) * a * 0.6,
    uVignette: options.vignette ? (p.vignette ?? 0) * a : 0,
    uSmooth: options.face ? settings.beauty.smooth : 0,
    uGlow: settings.beauty.glow,
    uWarm: settings.beauty.warm,
  };
}
