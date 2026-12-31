import * as THREE from 'three';
import { seededRng } from './weaponPbr';

/**
 * Chapter 5 — Entropy, 1988 West-German Factory Proof Marks & Functional Wear
 *
 * Applies restraint-first, physically causal aging onto an already-PBR-calibrated
 * HK MP5A3 weapon rig (`85–95%` intact factory satin finish):
 *  - Authentic 1988 Ulm/Oberndorf rollmarks (`HK MP5`, `62-314820`, `Eagle/N`, `II`,
 *    `Ulm staghorn`), curved onto the true R=14.5 mm receiver dome (+0.08 mm offset).
 *  - Magwell cheek stamps (`Cal. 9mm×19` left, `Made in W-Germany` right) + mag lower-left
 *    (`HK`, `9mm×19`, `II`) + crisp upright un-mirrored `S / E / F` paint fills on BOTH cheeks.
 *  - 5 strict tribological friction zones (cocking slot/notch lips, axial A3 fork streaks,
 *    mag upper insertion neck, left-only SEF sweep arc, restrained protruding edge polish).
 *  - Ballistic entropy: 1971 right-side brass-deflector kisses + dry matte muzzle carbon soot.
 *  - Human touch: palm sebum roughness polish, subtle Gaussian CLP oil halos, and a hairline
 *    0.35 mm polymer mold parting seam along the handguard belly and grip backstrap.
 *
 * Zero external assets; every decal is procedurally synthesized on offscreen <canvas>
 * with strict Z-fighting guards (offset >= +0.08 mm, depthWrite: false, polygonOffset -2/-2)
 * and tracked for clean `.dispose()`.
 */

export const ENTROPY_DECAL_OFFSET_MM = 0.08;
export const ENTROPY_POLY_OFFSET_FACTOR = -2;
export const ENTROPY_POLY_OFFSET_UNITS = -2;

export interface EntropyDims {
  domeRadius: number;
  domeCenterU: number;
  cockingCenterU: number;
  cockingOd: number;
  cockingSlotRearS: number;
  cockingNotchFrontS: number;
  cockingSlotFrontS: number;
  ejPortFrontS: number;
  ejPortRearS: number;
  ejPortBotU: number;
  ejPortTopU: number;
  magwellCenterS: number;
  magCurveAngleRad: number;
  selectorPivotS: number;
  selectorPivotU: number;
  frontSightS: number;
  rearSightS: number;
  barrelTipStartS: number;
  muzzleS: number;
  muzzleOd: number;
  boreId: number;
  handguardRearS: number;
  handguardFrontS: number;
  gripRootS: number;
  gripRootU: number;
  gripLength: number;
  gripRakeRad: number;
  buttpadRearExtendedS: number;
}

export interface TropicalSampler {
  (t: number, thetaRad: number, insetMm: number): { r: number; u: number };
}

export interface EntropyBuildResult {
  dispose: () => void;
  decalCount: number;
}

// =============================================================================
// 1. PURE, DOM-FREE MATH & BUFFER GENERATORS (UNIT-TESTED VIA NODE:TEST)
// =============================================================================

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Generates an OpenGL (+Y) debossed tangent-space normal map from an alpha mask [0..255].
 * Raised background = 1.0, stamped/engraved recess = 0.0 (so ink strokes recess INTO steel).
 */
export function buildDebossedNormalFromAlpha(
  alpha: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  strength: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  const sampleH = (x: number, y: number): number => {
    const cx = Math.max(0, Math.min(width - 1, x));
    const cy = Math.max(0, Math.min(height - 1, y));
    return 1.0 - alpha[cy * width + cx] / 255;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dhdu = (sampleH(x + 1, y) - sampleH(x - 1, y)) * 0.5;
      const dhdv = (sampleH(x, y - 1) - sampleH(x, y + 1)) * 0.5;
      let nx = -dhdu * strength;
      let ny = -dhdv * strength;
      const nz = 1.0;
      const invLen = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx *= invLen;
      ny *= invLen;
      const i = (y * width + x) * 4;
      out[i] = Math.round((nx * 0.5 + 0.5) * 255);
      out[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out[i + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      out[i + 3] = 255;
    }
  }
  return out;
}

/**
 * Pure cylindrical dome patch geometry matching the MP5 upper receiver dome roof
 * strictly at `R = domeRadiusMm + offsetMm`.
 *
 * Orientation looking straight down (+u -> -u) with muzzle (-X) on the LEFT:
 *  - UV u = 0 -> front (muzzle, -X), u = 1 -> rear (stock, +X)
 *  - UV v = 1 (canvas top) -> right cheek (-Z, theta = -halfArc)
 *  - UV v = 0 (canvas bottom) -> left cheek (+Z, theta = +halfArc)
 */
export function buildCurvedDomeDecalGeometry(
  sxFn: (sMm: number) => number,
  mmScale: number,
  sCenterMm: number,
  lengthMm: number,
  arcWidthMm: number,
  domeCenterUMm: number,
  domeRadiusMm: number,
  offsetMm = ENTROPY_DECAL_OFFSET_MM,
  segS = 16,
  segArc = 20,
): THREE.BufferGeometry {
  const R = domeRadiusMm + offsetMm;
  const halfArc = (arcWidthMm * 0.5) / R;
  const sFront = sCenterMm + lengthMm * 0.5;
  const sRear = sCenterMm - lengthMm * 0.5;

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segArc; i++) {
    const vNorm = i / segArc; // 0 = bottom (left cheek +Z), 1 = top (right cheek -Z)
    const theta = (0.5 - vNorm) * 2 * halfArc; // +halfArc -> -halfArc
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    for (let j = 0; j <= segS; j++) {
      const uNorm = j / segS; // 0 = muzzle (sFront), 1 = rear (sRear)
      const s = sFront + (sRear - sFront) * uNorm;
      positions.push(sxFn(s), (domeCenterUMm + R * cosT) * mmScale, R * sinT * mmScale);
      normals.push(0, cosT, sinT);
      uvs.push(uNorm, vNorm);
    }
  }

  const stride = segS + 1;
  for (let i = 0; i < segArc; i++) {
    for (let j = 0; j < segS; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = a + stride + 1;
      const d = a + stride;
      // Verified outward normal: (b-a) x (d-a) = (+X) x (+Y*sin - Z*cos) = (0, +cos, +sin)
      indices.push(a, b, c, a, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.userData.hasCustomPbrUVs = true;
  return geo;
}

/**
 * Pure SEF letter angular positions on LEFT (+Z) and RIGHT (-Z) decal canvases.
 * Guarantees S (+45°), E (0°), F (-45°) are forward-facing and un-mirrored on both cheeks.
 */
export function computeSefLabelCoords(
  side: 'left' | 'right',
  canvasSize: number,
  planeSpanMm: number,
  radiusMm = 13.5,
  eRadiusMm?: number,
): Array<{ letter: 'S' | 'E' | 'F'; x: number; y: number; color: string; deg: number }> {
  const half = canvasSize * 0.5;
  const forwardSign = side === 'left' ? -1 : 1; // left plane +X = rear; right plane +X = forward
  const specs: ReadonlyArray<{ deg: number; letter: 'S' | 'E' | 'F'; color: string; rMm: number }> = [
    { deg: 45, letter: 'S', color: '#E4E4DE', rMm: radiusMm },
    { deg: 0, letter: 'E', color: '#C4322B', rMm: eRadiusMm ?? radiusMm },
    { deg: -45, letter: 'F', color: '#C4322B', rMm: radiusMm },
  ];
  return specs.map(({ rMm, ...spec }) => {
    const rPx = (rMm / planeSpanMm) * canvasSize;
    const rad = (spec.deg * Math.PI) / 180;
    return {
      ...spec,
      x: half + forwardSign * Math.cos(rad) * rPx,
      y: half - Math.sin(rad) * rPx, // canvas Y points downward
    };
  });
}

/**
 * Pure RGBA buffer for dry matte muzzle propellant carbon fouling (#1B1B1D sRGB).
 * U maps linearly along barrel station s from sStartMm (0, triple-frame shoulder = 0.0 alpha)
 * to sEndMm (1, muzzle crown = ~0.65 alpha with subtle ±15% patchy radial asymmetry).
 */
export function buildMuzzleSootBuffer(
  width: number,
  height: number,
  sStartMm = 228,
  sEndMm = 255,
  seed = 5101,
): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  const rand = seededRng(seed);
  // Precompute subtle periodic radial harmonics for authentic gas-port asymmetry
  const phases = [rand() * Math.PI * 2, rand() * Math.PI * 2, rand() * Math.PI * 2];
  for (let y = 0; y < height; y++) {
    const v = y / height;
    const ang = v * Math.PI * 2;
    const radialNoise =
      0.08 * Math.sin(ang * 3 + phases[0]) +
      0.05 * Math.sin(ang * 7 + phases[1]) +
      0.03 * Math.cos(ang * 13 + phases[2]);
    for (let x = 0; x < width; x++) {
      const u = x / (width - 1);
      const sMm = sStartMm + (sEndMm - sStartMm) * u;
      // Strict zero behind 228 mm, gentle mid-lug build, strongest at crown/lug roots (248-255)
      const tail = smoothstep(sStartMm, 248, sMm);
      const crownBoost = smoothstep(245, sEndMm, sMm) * 0.24;
      const microSpeck = (rand() - 0.5) * 0.06;
      const baseAlpha = (tail * 0.44 + crownBoost) * (1.0 + radialNoise) + microSpeck * tail;
      const alpha = sMm <= sStartMm ? 0 : Math.max(0, Math.min(0.72, baseAlpha));
      const idx = (y * width + x) * 4;
      rgba[idx] = 0x1b; // #1B1B1D sRGB carbon soot
      rgba[idx + 1] = 0x1b;
      rgba[idx + 2] = 0x1d;
      rgba[idx + 3] = Math.round(alpha * 255);
    }
  }
  return rgba;
}

/**
 * Pure RGBA buffer for axial longitudinal steel wear streaks (A3 stock rails).
 * Streaks vary sharply along V (cross-rail) and softly along U (parallel to +f!).
 * Peaks along the upper/lower edge bands where rails rub inside endcap channels.
 */
export function buildAxialWearBuffer(
  width: number,
  height: number,
  maxAlpha = 0.40,
  seed = 5207,
): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  const rand = seededRng(seed);
  const rowGain = new Float32Array(height);
  for (let y = 0; y < height; y++) {
    const vNorm = y / Math.max(1, height - 1);
    const edgeWeight = Math.max(
      smoothstep(0.32, 0.06, vNorm),
      smoothstep(0.68, 0.94, vNorm),
    );
    const streak = 0.25 + 0.75 * Math.pow(rand(), 1.6);
    rowGain[y] = edgeWeight * streak;
  }

  for (let y = 0; y < height; y++) {
    const base = rowGain[y];
    const phase = rand() * Math.PI * 2;
    for (let x = 0; x < width; x++) {
      const u = x / Math.max(1, width - 1);
      // Soft longitudinal modulation so wear travels along channel stroke zone
      const strokeEnv = 0.55 + 0.45 * Math.sin(u * Math.PI);
      const streakFade = 0.78 + 0.22 * Math.sin(u * Math.PI * 6 + phase);
      const a = Math.max(0, Math.min(maxAlpha, base * strokeEnv * streakFade * maxAlpha));
      const idx = (y * width + x) * 4;
      rgba[idx] = 0xbe; // #BEC1C4 burnished bare carbon steel
      rgba[idx + 1] = 0xc1;
      rgba[idx + 2] = 0xc4;
      rgba[idx + 3] = Math.round(a * 255);
    }
  }
  return rgba;
}

/**
 * Pure RGBA buffer for soft Gaussian CLP gun-oil wet halo around push-pins/screws.
 * Center is transparent (pin hole), annulus peaks around r = 0.46 then decays cleanly to 0.
 */
export function buildOilHaloBuffer(size: number, maxAlpha = 0.34): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(size * size * 4);
  const half = (size - 1) * 0.5;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const d = Math.sqrt(dx * dx + dy * dy);
      const ring = Math.exp(-Math.pow((d - 0.46) / 0.24, 2));
      const edgeFade = 1.0 - smoothstep(0.84, 1.0, d);
      const alpha = Math.max(0, Math.min(maxAlpha, ring * edgeFade * maxAlpha));
      const idx = (y * size + x) * 4;
      rgba[idx] = 0x16;
      rgba[idx + 1] = 0x18;
      rgba[idx + 2] = 0x1a;
      rgba[idx + 3] = Math.round(alpha * 255);
    }
  }
  return rgba;
}

/**
 * Pure RGBA buffer for 1971 brass deflector kisses: patchy tarnished C260 smears
 * angled rearward-upward on the sloped deflector ramp.
 */
export function buildBrassKissBuffer(size: number, seed = 5309): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(size * size * 4);
  const rand = seededRng(seed);
  // Paint ~18 overlapping short diagonal impact smears clustered around center-mid
  const strokes: Array<{ cx: number; cy: number; rx: number; ry: number; ang: number; peak: number }> = [];
  for (let i = 0; i < 20; i++) {
    const cx = 0.5 + (rand() - 0.5) * 0.52;
    const cy = 0.48 + (rand() - 0.5) * 0.50;
    strokes.push({
      cx,
      cy,
      rx: 0.045 + rand() * 0.095,
      ry: 0.018 + rand() * 0.032,
      ang: -0.35 + (rand() - 0.5) * 0.35, // angled rearward-upward
      peak: 0.26 + rand() * 0.46,
    });
  }

  for (let y = 0; y < size; y++) {
    const v = y / (size - 1);
    for (let x = 0; x < size; x++) {
      const u = x / (size - 1);
      // Softly fade outside ramp margins so zero hard rectangular edge appears
      const mask =
        smoothstep(0.02, 0.20, u) *
        smoothstep(0.98, 0.80, u) *
        smoothstep(0.02, 0.18, v) *
        smoothstep(0.98, 0.82, v);
      let acc = 0;
      for (let i = 0; i < strokes.length; i++) {
        const s = strokes[i];
        const dx = u - s.cx;
        const dy = v - s.cy;
        const ca = Math.cos(s.ang);
        const sa = Math.sin(s.ang);
        const lx = (dx * ca + dy * sa) / s.rx;
        const ly = (-dx * sa + dy * ca) / s.ry;
        const d2 = lx * lx + ly * ly;
        if (d2 < 2.6) {
          acc = Math.max(acc, Math.exp(-d2 * 1.45) * s.peak);
        }
      }
      // Subtle grain speckle
      const grain = 0.86 + 0.14 * rand();
      const alpha = Math.max(0, Math.min(0.75, acc * mask * grain));
      const idx = (y * size + x) * 4;
      // Tarnished C260 brass sRGB approximating linear (0.82, 0.68, 0.36)
      rgba[idx] = 0xe8;
      rgba[idx + 1] = 0xd6;
      rgba[idx + 2] = 0xa2;
      rgba[idx + 3] = Math.round(alpha * 255);
    }
  }
  return rgba;
}

/**
 * Pure RGBA buffer for subtle radial palm-sebum polymer polish patch.
 * Translucent Gaussian highlight lowering effective roughness over gripped swells.
 */
export function buildSoftEllipseAlphaBuffer(
  width: number,
  height: number,
  rgb: readonly [number, number, number],
  maxAlpha: number,
): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const ny = (y / (height - 1)) * 2 - 1;
    for (let x = 0; x < width; x++) {
      const nx = (x / (width - 1)) * 2 - 1;
      const d2 = nx * nx + ny * ny;
      const g = Math.exp(-d2 * 2.2) * (1 - smoothstep(0.68, 1.0, Math.sqrt(d2)));
      const idx = (y * width + x) * 4;
      rgba[idx] = rgb[0];
      rgba[idx + 1] = rgb[1];
      rgba[idx + 2] = rgb[2];
      rgba[idx + 3] = Math.round(Math.max(0, Math.min(maxAlpha, g * maxAlpha)) * 255);
    }
  }
  return rgba;
}

// =============================================================================
// 2. CANVAS2D FACTORY ROLLMARK & PROOF SYMBOL GENERATORS
// =============================================================================

function makeCanvasTextureFromRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  isColor: boolean,
  anisotropy: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(width, height);
  img.data.set(rgba);
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = Math.max(1, Math.min(8, anisotropy || 4));
  tex.needsUpdate = true;
  return tex;
}

function finalizeDecalCanvas(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  normalStrength: number,
): { colorTex: THREE.CanvasTexture; normalTex: THREE.CanvasTexture } {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.getImageData(0, 0, w, h);
  const alpha = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) alpha[i] = img.data[i * 4 + 3];

  const colorTex = new THREE.CanvasTexture(canvas);
  colorTex.colorSpace = THREE.SRGBColorSpace;
  colorTex.wrapS = THREE.ClampToEdgeWrapping;
  colorTex.wrapT = THREE.ClampToEdgeWrapping;
  colorTex.generateMipmaps = true;
  colorTex.minFilter = THREE.LinearMipmapLinearFilter;
  colorTex.magFilter = THREE.LinearFilter;
  colorTex.anisotropy = Math.max(1, Math.min(8, anisotropy || 4));
  colorTex.needsUpdate = true;

  const normalRgba = buildDebossedNormalFromAlpha(alpha, w, h, normalStrength);
  const normalTex = makeCanvasTextureFromRgba(normalRgba, w, h, false, anisotropy);
  return { colorTex, normalTex };
}

/** Stylized West-German Bundesadler nitro proof mark (`Eagle/N`). */
function drawEagleN(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  fillStyle: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = fillStyle;
  ctx.strokeStyle = fillStyle;
  ctx.lineWidth = Math.max(1.5, size * 0.06);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const s = size * 0.5;
  // Spread-wing Bundesadler silhouette perched above N
  ctx.beginPath();
  ctx.moveTo(0, -s * 0.92); // head crown
  ctx.lineTo(s * 0.14, -s * 0.78); // beak tip right
  ctx.lineTo(s * 0.08, -s * 0.62); // neck
  ctx.lineTo(s * 0.92, -s * 0.80); // upper right wingtip
  ctx.lineTo(s * 0.86, -s * 0.56);
  ctx.lineTo(s * 0.68, -s * 0.52);
  ctx.lineTo(s * 0.78, -s * 0.34);
  ctx.lineTo(s * 0.52, -s * 0.32);
  ctx.lineTo(s * 0.60, -s * 0.16);
  ctx.lineTo(s * 0.28, -s * 0.16);
  ctx.lineTo(s * 0.20, s * 0.08); // right tail flare
  ctx.lineTo(0, s * 0.18); // tail tip
  ctx.lineTo(-s * 0.20, s * 0.08);
  ctx.lineTo(-s * 0.28, -s * 0.16);
  ctx.lineTo(-s * 0.60, -s * 0.16);
  ctx.lineTo(-s * 0.52, -s * 0.32);
  ctx.lineTo(-s * 0.78, -s * 0.34);
  ctx.lineTo(-s * 0.68, -s * 0.52);
  ctx.lineTo(-s * 0.86, -s * 0.56);
  ctx.lineTo(-s * 0.92, -s * 0.80); // upper left wingtip
  ctx.lineTo(-s * 0.08, -s * 0.62);
  ctx.closePath();
  ctx.fill();

  // Capital 'N' directly beneath the eagle
  ctx.font = `700 ${Math.round(size * 0.44)}px "Barlow Condensed", "Arial Narrow", Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('N', 0, s * 0.22);
  ctx.restore();
}

/** Stylized Beschussamt Ulm staghorn antler proof mark (curving beam + 4 left tines). */
function drawUlmAntler(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  strokeStyle: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = strokeStyle;
  ctx.fillStyle = strokeStyle;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const s = size * 0.5;
  ctx.lineWidth = Math.max(2.0, size * 0.105);

  // Main curving vertical beam
  ctx.beginPath();
  ctx.moveTo(s * 0.18, s * 0.82);
  ctx.bezierCurveTo(s * 0.42, s * 0.25, s * 0.32, -s * 0.35, -s * 0.08, -s * 0.85);
  ctx.stroke();

  // 4 small left-pointing tines
  const tines: Array<[number, number, number, number]> = [
    [s * 0.26, s * 0.45, -s * 0.36, s * 0.36],
    [s * 0.32, s * 0.08, -s * 0.42, -s * 0.04],
    [s * 0.24, -s * 0.28, -s * 0.42, -s * 0.38],
    [s * 0.08, -s * 0.62, -s * 0.36, -s * 0.72],
  ];
  ctx.lineWidth = Math.max(1.6, size * 0.075);
  for (const [x0, y0, x1, y1] of tines) {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo((x0 + x1) * 0.5, y0 - s * 0.05, x1, y1);
    ctx.stroke();
  }
  ctx.restore();
}

function makeRollmarkDomeTextures(anisotropy: number) {
  const w = 1024;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  // Subtle etched grazing edge-catch under recessed dark steel impression
  const drawStamp = (fill: string, ox: number, oy: number) => {
    ctx.fillStyle = fill;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Row 1: HK MP5
    ctx.font = '800 78px "Barlow Condensed", "Arial Narrow", Arial, sans-serif';
    ctx.fillText('HK  MP5', w * 0.5 + ox, 48 + oy);

    // Row 2: 62-314820 (1988 prefix)
    ctx.font = '700 62px "Barlow Condensed", "Arial Narrow", Arial, sans-serif';
    ctx.fillText('62-314820', w * 0.5 + ox, 118 + oy);

    // Row 3: [Eagle/N]   II   [Ulm Antler]
    drawEagleN(ctx, w * 0.34 + ox, 198 + oy, 86, fill);
    ctx.font = '800 60px "Barlow Condensed", "Arial Narrow", Arial, sans-serif';
    ctx.fillText('II', w * 0.5 + ox, 198 + oy);
    drawUlmAntler(ctx, w * 0.66 + ox, 196 + oy, 86, fill);
  };

  // Faint bright lip catch offset +2px down-right, recessed slate core on top (die-struck read!)
  drawStamp('rgba(176, 182, 190, 0.42)', 2, 2);
  drawStamp('rgba(132, 138, 146, 0.72)', 0, 0);

  return finalizeDecalCanvas(canvas, anisotropy, 3.6);
}

function makeMagwellCheekRollmark(text: string, anisotropy: number) {
  const w = 1024;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  // Authentic die-struck rollmark: faint edge highlight catch + crisp slate-gray fill (not white sticker)
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const maxTextW = w * 0.92;
  ctx.font = '700 112px "Barlow Condensed", "Arial Narrow", Arial, sans-serif';
  ctx.fillStyle = 'rgba(182, 188, 196, 0.42)';
  ctx.fillText(text, w * 0.5 + 2, h * 0.52 + 2, maxTextW);
  ctx.fillStyle = 'rgba(146, 152, 160, 0.72)';
  ctx.fillText(text, w * 0.5, h * 0.52, maxTextW);

  return finalizeDecalCanvas(canvas, anisotropy, 3.2);
}

function makeSubtleStampedRollmark(text: string, anisotropy: number) {
  const w = 1024;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  // Low-contrast recessed armory stamp (#6E737A, ~0.55 alpha) — zero bright screen-print!
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '600 106px "Barlow Condensed", "Arial Narrow", Arial, sans-serif';
  ctx.fillStyle = 'rgba(110, 115, 122, 0.55)';
  ctx.fillText(text, w * 0.5, h * 0.52, w * 0.92);

  return finalizeDecalCanvas(canvas, anisotropy, 2.2);
}

function makeSefPaintFillTextures(side: 'left' | 'right', anisotropy: number) {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  // E sits cleanly forward (20.6 mm) inside 54 mm span so all 3 marks stay fully readable past the lever tip!
  const labels = computeSefLabelCoords(side, size, 54, 13.8, 20.6);
  ctx.font = '800 78px "Plus Jakarta Sans", "Arial", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (const item of labels) {
    ctx.strokeStyle = 'rgba(20, 22, 26, 0.65)';
    ctx.lineWidth = 3;
    ctx.strokeText(item.letter, item.x, item.y);
    ctx.fillStyle = item.color;
    ctx.fillText(item.letter, item.x, item.y);
  }

  return finalizeDecalCanvas(canvas, anisotropy, 2.0);
}

function makeMagLowerStampTextures(anisotropy: number) {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(140, 146, 154, 0.64)';
  ctx.font = '700 84px "Barlow Condensed", "Arial Narrow", Arial, sans-serif';
  ctx.fillText('HK', w * 0.5, 128);
  ctx.font = '600 58px "Barlow Condensed", "Arial Narrow", Arial, sans-serif';
  ctx.fillText('9mm×19', w * 0.5, 252);
  ctx.font = '700 68px "Barlow Condensed", "Arial Narrow", Arial, sans-serif';
  ctx.fillText('II', w * 0.5, 376);

  return finalizeDecalCanvas(canvas, anisotropy, 2.8);
}

function makeSefSweepArcTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const half = size * 0.5;
  // Radius 18 mm inside 42 mm span -> 219 px, subtle quarter-circle sweep (+45° -> -45° on LEFT)
  const rPx = (18.2 / 42) * size;
  const startAng = Math.PI - (46 * Math.PI) / 180; // lower-left (-45° forward-down)
  const endAng = Math.PI + (46 * Math.PI) / 180; // upper-left (+45° forward-up)

  ctx.strokeStyle = 'rgba(104, 108, 114, 0.19)';
  ctx.lineWidth = (1.55 / 42) * size;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(half, half, rPx, startAng, endAng);
  ctx.stroke();

  // Slightly tighter secondary hairline inside arc where steel tip drags hardest
  ctx.strokeStyle = 'rgba(130, 134, 140, 0.13)';
  ctx.lineWidth = (0.65 / 42) * size;
  ctx.beginPath();
  ctx.arc(half, half, rPx - 3, startAng + 0.04, endAng - 0.04);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  tex.anisotropy = Math.max(1, Math.min(8, anisotropy || 4));
  return tex;
}

/** Build a thin curved strip hugging the tropical handguard outer contour (+0.08 mm outward). */
function buildTropicalPatchOverlay(
  sxFn: (sMm: number) => number,
  mmScale: number,
  dims: EntropyDims,
  sampleTropical: TropicalSampler,
  s0: number,
  s1: number,
  deg0: number,
  deg1: number,
  sSteps = 12,
  dSteps = 10,
  offsetMm = ENTROPY_DECAL_OFFSET_MM,
): THREE.BufferGeometry {
  const sSpan = dims.handguardFrontS - dims.handguardRearS;
  const pos: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= sSteps; i++) {
    const u = i / sSteps;
    const s = s0 + (s1 - s0) * u;
    const t = Math.max(0, Math.min(1, (s - dims.handguardRearS) / sSpan));
    for (let j = 0; j <= dSteps; j++) {
      const v = j / dSteps;
      const deg = deg0 + (deg1 - deg0) * v;
      const p = sampleTropical(t, (deg * Math.PI) / 180, -offsetMm);
      pos.push(sxFn(s), p.u, -p.r);
      uvs.push(u, v);
    }
  }
  const stride = dSteps + 1;
  for (let i = 0; i < sSteps; i++) {
    for (let j = 0; j < dSteps; j++) {
      const a = i * stride + j;
      const b = a + stride;
      const c = b + 1;
      const d = a + 1;
      idx.push(a, b, c, a, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  geo.userData.hasCustomPbrUVs = true;
  return geo;
}

/** Build a cylindrical open-arc overlay strip hugging the cocking tube (+0.08 mm outward). */
function buildCockingLipArcOverlay(
  sxFn: (sMm: number) => number,
  mmScale: number,
  cockCenterUMm: number,
  outerRMm: number,
  sStartMm: number,
  sEndMm: number,
  gapDegStart: number,
  gapDegEnd: number,
  segS = 10,
  segDeg = 4,
): THREE.BufferGeometry {
  const R = (outerRMm + ENTROPY_DECAL_OFFSET_MM) * mmScale;
  const cy = cockCenterUMm * mmScale;
  const pos: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= segS; i++) {
    const u = i / segS;
    const x = sxFn(sStartMm + (sEndMm - sStartMm) * u);
    for (let j = 0; j <= segDeg; j++) {
      const v = j / segDeg;
      // Angles measured upward from LEFT (-r = +Z) in (r, u) plane
      const rad = ((gapDegStart + (gapDegEnd - gapDegStart) * v) * Math.PI) / 180;
      const y = cy + Math.sin(rad) * R;
      const z = Math.cos(rad) * R;
      pos.push(x, y, z);
      uvs.push(u, v);
    }
  }
  const stride = segDeg + 1;
  for (let i = 0; i < segS; i++) {
    for (let j = 0; j < segDeg; j++) {
      const a = i * stride + j;
      const b = a + stride;
      const c = b + 1;
      const d = a + 1;
      idx.push(a, c, b, a, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  geo.userData.hasCustomPbrUVs = true;
  return geo;
}

// =============================================================================
// 3. MASTER APPLIER — ATTACHES ALL CHAPTER 5 ENTROPY LAYERS CLEANLY
// =============================================================================

export interface ApplyEntropyTargets {
  riflePivot: THREE.Group;
  magGroup: THREE.Group;
  stockSlide: THREE.Group;
  buttpadGroup: THREE.Group;
  dims: EntropyDims;
  sx: (sMm: number) => number;
  mmScale: number;
  sampleTropical: TropicalSampler;
  maxAnisotropy?: number;
}

export function applyWeaponEntropy(targets: ApplyEntropyTargets): EntropyBuildResult {
  const {
    riflePivot,
    magGroup,
    stockSlide,
    buttpadGroup,
    dims,
    sx,
    mmScale,
    sampleTropical,
    maxAnisotropy = 4,
  } = targets;

  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];
  const ownedTex: THREE.Texture[] = [];
  let decalCount = 0;

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    ownedGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    m.userData.skipWeaponAO = true;
    ownedMats.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    ownedTex.push(t);
    return t;
  };

  const makeDecalMat = (
    map: THREE.Texture | undefined,
    opts: {
      normalMap?: THREE.Texture;
      normalScale?: number;
      metalness?: number;
      roughness?: number;
      opacity?: number;
      side?: THREE.Side;
      color?: number;
    } = {},
  ): THREE.MeshStandardMaterial => {
    const params: THREE.MeshStandardMaterialParameters = {
      color: opts.color ?? 0xffffff,
      metalness: opts.metalness ?? 0.0,
      roughness: opts.roughness ?? 0.65,
      opacity: opts.opacity ?? 1.0,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: ENTROPY_POLY_OFFSET_FACTOR,
      polygonOffsetUnits: ENTROPY_POLY_OFFSET_UNITS,
      side: opts.side ?? THREE.FrontSide,
    };
    if (map) params.map = map;
    if (opts.normalMap) {
      params.normalMap = opts.normalMap;
      params.normalScale = new THREE.Vector2(opts.normalScale ?? 0.65, opts.normalScale ?? 0.65);
    }
    return trackMat(new THREE.MeshStandardMaterial(params));
  };

  const entropyGroup = new THREE.Group();
  entropyGroup.name = 'Mp5EntropyLayer';
  riflePivot.add(entropyGroup);

  const addMesh = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    name: string,
  ): THREE.Mesh => {
    const m = new THREE.Mesh(trackGeo(geo), mat);
    m.name = name;
    m.castShadow = false;
    m.receiveShadow = false;
    m.renderOrder = 2;
    parent.add(m);
    decalCount += 1;
    return m;
  };

  // =========================================================================
  // 5.1 AUTHENTIC 1988 WEST-GERMAN ROLLMARKS & SEF PAINT FILLS
  // =========================================================================

  // (a) Curved cylindrical dome rollmark (HK MP5 / 62-314820 / Eagle/N II Ulm Antler)
  const domeTex = makeRollmarkDomeTextures(maxAnisotropy);
  trackTex(domeTex.colorTex);
  trackTex(domeTex.normalTex);
  const domeGeo = buildCurvedDomeDecalGeometry(
    sx,
    mmScale,
    -27,
    54, // clears front claw lug (s=+14) and rear claw lug (s=-68) easily
    16.2, // ±31.8° arc stays cleanly inside 36° claw lugs!
    dims.domeCenterU / mmScale,
    dims.domeRadius / mmScale,
    ENTROPY_DECAL_OFFSET_MM,
  );
  addMesh(
    entropyGroup,
    domeGeo,
    makeDecalMat(domeTex.colorTex, {
      normalMap: domeTex.normalTex,
      normalScale: 0.85,
      metalness: 0.42,
      roughness: 0.36,
      opacity: 0.96,
    }),
    'DecalDomeRollmark',
  );

  // (b) Left magwell/upper cheek: Cal. 9mm×19 (clean unobstructed steel band u=-5.6, s=+24)
  const leftMarkTex = makeMagwellCheekRollmark('Cal. 9mm×19', maxAnisotropy);
  trackTex(leftMarkTex.colorTex);
  trackTex(leftMarkTex.normalTex);
  const leftMark = addMesh(
    entropyGroup,
    new THREE.PlaneGeometry(26 * mmScale, 6.6 * mmScale),
    makeDecalMat(leftMarkTex.colorTex, {
      normalMap: leftMarkTex.normalTex,
      normalScale: 0.72,
      metalness: 0.32,
      roughness: 0.40,
      opacity: 0.94,
    }),
    'DecalLeftMagwell',
  );
  leftMark.position.set(sx(24), -5.6 * mmScale, (15.9 + ENTROPY_DECAL_OFFSET_MM) * mmScale);

  // (c) Right magwell cheek (lower flat steel cheek!): Made in W-Germany — subtle low-contrast recessed mark
  const rightMarkTex = makeSubtleStampedRollmark('Made in W-Germany', maxAnisotropy);
  trackTex(rightMarkTex.colorTex);
  trackTex(rightMarkTex.normalTex);
  const rightMark = addMesh(
    entropyGroup,
    new THREE.PlaneGeometry(29 * mmScale, 5.8 * mmScale),
    makeDecalMat(rightMarkTex.colorTex, {
      normalMap: rightMarkTex.normalTex,
      normalScale: 0.55,
      metalness: 0.20,
      roughness: 0.46,
      opacity: 1.0,
    }),
    'DecalRightMagwell',
  );
  // Placed cleanly on unobstructed right magwell cheek (s = +14..+43 mm, u = -26.5 mm, z = -16.5 mm)
  rightMark.position.set(sx(28.5), -26.5 * mmScale, -(16.5 + ENTROPY_DECAL_OFFSET_MM) * mmScale);
  rightMark.rotation.y = Math.PI;

  // (d) SEF trigger housing paint fills — BOTH cheeks, upright & un-mirrored at +45° / 0° / -45°
  const sefLeftTex = makeSefPaintFillTextures('left', maxAnisotropy);
  const sefRightTex = makeSefPaintFillTextures('right', maxAnisotropy);
  trackTex(sefLeftTex.colorTex);
  trackTex(sefLeftTex.normalTex);
  trackTex(sefRightTex.colorTex);
  trackTex(sefRightTex.normalTex);

  const sefLeft = addMesh(
    entropyGroup,
    new THREE.PlaneGeometry(54 * mmScale, 54 * mmScale),
    makeDecalMat(sefLeftTex.colorTex, {
      normalMap: sefLeftTex.normalTex,
      normalScale: 0.55,
      metalness: 0.0,
      roughness: 0.58,
      opacity: 0.99,
    }),
    'DecalSefLeft',
  );
  sefLeft.position.set(
    sx(dims.selectorPivotS),
    dims.selectorPivotU * mmScale,
    (16.4 + ENTROPY_DECAL_OFFSET_MM) * mmScale,
  );

  const sefRight = addMesh(
    entropyGroup,
    new THREE.PlaneGeometry(54 * mmScale, 54 * mmScale),
    makeDecalMat(sefRightTex.colorTex, {
      normalMap: sefRightTex.normalTex,
      normalScale: 0.55,
      metalness: 0.0,
      roughness: 0.58,
      opacity: 0.99,
    }),
    'DecalSefRight',
  );
  sefRight.position.set(
    sx(dims.selectorPivotS),
    dims.selectorPivotU * mmScale,
    -(16.4 + ENTROPY_DECAL_OFFSET_MM) * mmScale,
  );
  sefRight.rotation.y = Math.PI;

  // (e) Magazine lower-left flank stamp (HK / 9mm×19 / II) traveling with magGroup!
  const magStampTex = makeMagLowerStampTextures(maxAnisotropy);
  trackTex(magStampTex.colorTex);
  trackTex(magStampTex.normalTex);
  const magStampTheta = (18.5 * Math.PI) / 180;
  const magRadiusMm = 308.0;
  const magStampS = dims.magwellCenterS + magRadiusMm * (1 - Math.cos(magStampTheta));
  const magStampU = -36.0 - magRadiusMm * Math.sin(magStampTheta);
  const magStamp = addMesh(
    magGroup,
    new THREE.PlaneGeometry(7.2 * mmScale, 15.0 * mmScale),
    makeDecalMat(magStampTex.colorTex, {
      normalMap: magStampTex.normalTex,
      normalScale: 0.5,
      metalness: 0.25,
      roughness: 0.44,
      opacity: 0.82,
    }),
    'DecalMagStamp',
  );
  magStamp.position.set(sx(magStampS), magStampU * mmScale, (11.0 + ENTROPY_DECAL_OFFSET_MM) * mmScale);
  magStamp.rotation.z = -magStampTheta;

  // =========================================================================
  // 5.2 TRIBOLOGICAL WEAR (5 STRICT FRICTION ZONES)
  // =========================================================================

  const axialWearTex = trackTex(
    makeCanvasTextureFromRgba(buildAxialWearBuffer(256, 64, 0.42, 5207), 256, 64, true, maxAnisotropy),
  );
  const bareEdgeWearMat = (opacity: number, map?: THREE.Texture) => {
    const params: THREE.MeshStandardMaterialParameters = {
      color: 0xbec1c4,
      metalness: 1.0,
      roughness: 0.24,
      opacity,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: ENTROPY_POLY_OFFSET_FACTOR,
      polygonOffsetUnits: ENTROPY_POLY_OFFSET_UNITS,
      side: THREE.DoubleSide,
    };
    if (map) params.map = map;
    return trackMat(new THREE.MeshStandardMaterial(params));
  };

  // Zone 1: Cocking-tube slot lips & HK-slap upward locking shoulder (-r = +Z)
  const cockR = (dims.cockingOd / mmScale) * 0.5;
  const cockU = dims.cockingCenterU / mmScale;
  const lipWearMat = bareEdgeWearMat(0.42);
  // Tight ~0.9 mm lower travel lip along entire slot + notch
  addMesh(
    entropyGroup,
    buildCockingLipArcOverlay(sx, mmScale, cockU, cockR, dims.cockingSlotRearS, dims.cockingSlotFrontS, -9.2, -5.2),
    lipWearMat,
    'WearCockingLowerLip',
  );
  // Tight ~0.9 mm upper travel lip along straight slot
  addMesh(
    entropyGroup,
    buildCockingLipArcOverlay(sx, mmScale, cockU, cockR, dims.cockingNotchFrontS, dims.cockingSlotFrontS, 35.2, 39.2),
    lipWearMat,
    'WearCockingUpperLip',
  );
  // Upward HK-slap notch rear shoulder & top hook lip — slightly brighter chamfered worn steel!
  const notchBrightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd2d6dc,
      metalness: 1.0,
      roughness: 0.20,
      opacity: 0.78,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: ENTROPY_POLY_OFFSET_FACTOR,
      polygonOffsetUnits: ENTROPY_POLY_OFFSET_UNITS,
      side: THREE.DoubleSide,
    }),
  );
  addMesh(
    entropyGroup,
    buildCockingLipArcOverlay(sx, mmScale, cockU, cockR, dims.cockingSlotRearS - 1.4, dims.cockingSlotRearS + 1.8, -5.0, 84.5, 2, 10),
    notchBrightMat,
    'WearCockingNotchShoulder',
  );
  addMesh(
    entropyGroup,
    buildCockingLipArcOverlay(sx, mmScale, cockU, cockR, dims.cockingSlotRearS - 0.5, dims.cockingNotchFrontS + 0.6, 80.5, 85.2, 4, 4),
    notchBrightMat,
    'WearCockingNotchTopLip',
  );
  addMesh(
    entropyGroup,
    buildCockingLipArcOverlay(sx, mmScale, cockU, cockR, dims.cockingNotchFrontS - 1.0, dims.cockingNotchFrontS + 1.2, 35.0, 84.5, 2, 8),
    lipWearMat,
    'WearCockingNotchFrontCorner',
  );

  // Zone 2: A3 telescoping stock fork axial rub tracks (travel strictly with stockSlide!)
  const railWearMat = makeDecalMat(axialWearTex, {
    metalness: 1.0,
    roughness: 0.22,
    opacity: 0.88,
    side: THREE.DoubleSide,
  });
  const railLenMm = 266; // s = -152 -> -418 mm
  for (const side of [1, -1] as const) {
    const railOuter = addMesh(
      stockSlide,
      new THREE.PlaneGeometry(railLenMm * mmScale, 13.0 * mmScale),
      railWearMat,
      `WearStockRail_${side > 0 ? 'L' : 'R'}`,
    );
    railOuter.position.set(sx(-285), -2.0 * mmScale, side * (21.2 + ENTROPY_DECAL_OFFSET_MM) * mmScale);
    if (side < 0) railOuter.rotation.y = Math.PI;
  }

  // Zone 3: Curved magazine upper insertion neck (travels strictly with magGroup!)
  const magNeckTex = trackTex(
    makeCanvasTextureFromRgba(buildAxialWearBuffer(128, 64, 0.36, 5219), 128, 64, true, maxAnisotropy),
  );
  const magNeckMat = makeDecalMat(magNeckTex, {
    metalness: 0.92,
    roughness: 0.28,
    opacity: 0.78,
  });
  for (const side of [1, -1] as const) {
    const neck = addMesh(
      magGroup,
      new THREE.PlaneGeometry(39 * mmScale, 42.2 * mmScale),
      magNeckMat,
      `WearMagNeck_${side > 0 ? 'L' : 'R'}`,
    );
    neck.rotation.z = Math.PI * 0.5;
    neck.position.set(sx(dims.magwellCenterS), -16.5 * mmScale, side * (11.0 + ENTROPY_DECAL_OFFSET_MM) * mmScale);
    if (side < 0) neck.rotation.y = Math.PI;
  }

  // Zone 4: Faint SEF selector sweep arc — LEFT (-r = +Z) side ONLY!
  const sweepTex = trackTex(makeSefSweepArcTexture(maxAnisotropy));
  const sweepArc = addMesh(
    entropyGroup,
    new THREE.PlaneGeometry(42 * mmScale, 42 * mmScale),
    makeDecalMat(sweepTex, {
      metalness: 0.0,
      roughness: 0.34,
      opacity: 0.92,
    }),
    'WearSefSweepArcLeft',
  );
  sweepArc.position.set(
    sx(dims.selectorPivotS),
    dims.selectorPivotU * mmScale,
    (16.4 + ENTROPY_DECAL_OFFSET_MM * 0.75) * mmScale,
  );

  // Zone 5: Restrained high-edge ridge polish (10–22% specular catch strictly on proud rims!)
  const ridgeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xaeb4bc,
      metalness: 0.95,
      roughness: 0.28,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: ENTROPY_POLY_OFFSET_FACTOR,
      polygonOffsetUnits: ENTROPY_POLY_OFFSET_UNITS,
    }),
  );
  // Front sight hood front/rear circular bevel catch
  for (const sOff of [-7.3, 7.3]) {
    const rim = addMesh(
      entropyGroup,
      new THREE.TorusGeometry(8.95 * mmScale, 0.24 * mmScale, 6, 28),
      ridgeMat,
      `WearHoodRim_${sOff > 0 ? 'F' : 'R'}`,
    );
    rim.rotation.y = Math.PI * 0.5;
    rim.position.set(sx(dims.frontSightS + sOff), 54.0 * mmScale, 0);
  }
  // 3-lug leading chamfer catches (12 / 4 / 8 o'clock)
  const tipR = (dims.muzzleOd / mmScale) * 0.5;
  for (let i = 0; i < 3; i++) {
    const ang = (i * Math.PI * 2) / 3;
    const lugCatch = addMesh(
      entropyGroup,
      new THREE.BoxGeometry(0.45 * mmScale, 0.45 * mmScale, 2.8 * mmScale),
      ridgeMat,
      `WearLugEdge_${i}`,
    );
    lugCatch.position.set(
      sx(251.5),
      Math.cos(ang) * (tipR + 1.52) * mmScale,
      -Math.sin(ang) * (tipR + 1.52) * mmScale,
    );
    lugCatch.rotation.x = ang;
  }
  // 4 claw-mount lug outer top edge catches
  const clawPhi = (36 * Math.PI) / 180;
  for (const sMm of [14, -68]) {
    for (const side of [1, -1] as const) {
      const ang = side * clawPhi;
      const rEdge = dims.domeRadius / mmScale + 2.42;
      const clawCatch = addMesh(
        entropyGroup,
        new THREE.BoxGeometry(9.6 * mmScale, 0.35 * mmScale, 0.5 * mmScale),
        ridgeMat,
        `WearClawEdge_${sMm}_${side}`,
      );
      clawCatch.position.set(
        sx(sMm),
        (dims.domeCenterU / mmScale + rEdge * Math.cos(ang)) * mmScale,
        -rEdge * Math.sin(ang) * mmScale,
      );
      clawCatch.rotation.x = -ang;
    }
  }
  // Rear diopter active turret rim lip (matches thicker armored 6.0 ID / 3.3 wall lobe)
  const diopterCatch = addMesh(
    entropyGroup,
    new THREE.TorusGeometry(6.1 * mmScale, 0.24 * mmScale, 6, 24),
    ridgeMat,
    'WearDiopterRim',
  );
  diopterCatch.rotation.y = Math.PI * 0.5;
  diopterCatch.position.set(sx(dims.rearSightS - 1.9), 54.0 * mmScale, 0);

  // =========================================================================
  // 5.3 BALLISTIC & THERMAL ENTROPY (BRASS DEFLECTOR KISSES + MUZZLE SOOT)
  // =========================================================================

  // (a) 1971 Brass Deflector Kisses strictly on forward-angled ramp (+r RIGHT side ONLY!)
  const brassKissTex = trackTex(
    makeCanvasTextureFromRgba(buildBrassKissBuffer(256, 5309), 256, 256, true, maxAnisotropy),
  );
  const defH = (dims.ejPortTopU - dims.ejPortBotU + 1.4) * mmScale;
  const defMidY = ((dims.ejPortBotU + dims.ejPortTopU) * 0.5) * mmScale;
  // Ramp spans local (-3.5, -15.8) -> (-0.8, -19.9) around sx(-83.0) (4.1 mm proud!)
  const rampDx = 2.7;
  const rampDz = 4.1;
  const rampLen = Math.hypot(rampDx, rampDz) * mmScale;
  const nLen = Math.hypot(rampDz, rampDx);
  const nxRamp = -rampDz / nLen;
  const nzRamp = -rampDx / nLen;
  const rampOffsetMm = 0.42; // clears ExtrudeGeometry 0.30 mm bevelSize + 0.12 mm guard
  const brassKissRamp = addMesh(
    entropyGroup,
    new THREE.PlaneGeometry(rampLen * 1.02, defH * 0.96),
    makeDecalMat(brassKissTex, {
      color: 0xe6ca80,
      metalness: 0.88,
      roughness: 0.42,
      opacity: 0.94,
      side: THREE.DoubleSide,
    }),
    'EntropyBrassKissRamp',
  );
  brassKissRamp.position.set(
    sx(-83.0) + (-2.15 + nxRamp * rampOffsetMm) * mmScale,
    defMidY,
    (-17.85 + nzRamp * rampOffsetMm) * mmScale,
  );
  // Orient outward normal toward (-X forward, -Z right) strictly perpendicular to ramp slope
  brassKissRamp.rotation.y = Math.PI + Math.atan2(rampDz, rampDx);

  // Subtle brass smear tail (<= 3.5 mm) kissing rear lip of ejection port frame
  const brassTail = addMesh(
    entropyGroup,
    new THREE.PlaneGeometry(3.2 * mmScale, defH * 0.72),
    makeDecalMat(brassKissTex, {
      color: 0xe6ca80,
      metalness: 0.88,
      roughness: 0.46,
      opacity: 0.48,
    }),
    'EntropyBrassKissTail',
  );
  brassTail.position.set(sx(-79.1), defMidY, -(16.85 + 0.42) * mmScale);
  brassTail.rotation.y = Math.PI;

  // (b) Dry matte carbon soot gradient on 3-lug barrel journal + crown face (s = 228 -> 255 mm)
  const sootTex = trackTex(
    makeCanvasTextureFromRgba(buildMuzzleSootBuffer(256, 128, 228, 255, 5101), 256, 128, true, maxAnisotropy),
  );
  const sootMat = makeDecalMat(sootTex, {
    metalness: 0.0,
    roughness: 0.94,
    opacity: 0.96,
    side: THREE.FrontSide,
  });

  // Cylindrical carbon soot wrap around 15.0 mm 3-lug journal (s = 228..255 mm)
  const sootLenMm = dims.muzzleS - 228;
  const sootCyl = new THREE.CylinderGeometry(
    (tipR + 0.10) * mmScale,
    (tipR + 0.56) * mmScale,
    sootLenMm * mmScale,
    28,
    4,
    true,
  );
  // Cylinder default axis is Y (height goes -h/2 -> +h/2); rotateZ(+PI/2) aligns +Y to -X (+f muzzle!)
  // Remap UV so U = longitudinal s (0 rear -> 1 muzzle crown), V = radial angle
  {
    const uvAttr = sootCyl.getAttribute('uv');
    for (let i = 0; i < uvAttr.count; i++) {
      const u = uvAttr.getX(i);
      const v = uvAttr.getY(i);
      uvAttr.setXY(i, v, u);
    }
    uvAttr.needsUpdate = true;
  }
  sootCyl.rotateZ(Math.PI * 0.5);
  const sootBarrel = addMesh(entropyGroup, sootCyl, sootMat, 'EntropyMuzzleSootJournal');
  sootBarrel.position.set(sx(228 + sootLenMm * 0.5), 0, 0);

  // Heavy dry soot ring coating the flat/recessed muzzle crown face
  const crownSoot = addMesh(
    entropyGroup,
    new THREE.RingGeometry((dims.boreId / mmScale) * 0.5 * mmScale, (tipR - 0.15) * mmScale, 28),
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1b1b1d,
        metalness: 0.0,
        roughness: 0.94,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: ENTROPY_POLY_OFFSET_FACTOR,
        polygonOffsetUnits: ENTROPY_POLY_OFFSET_UNITS,
      }),
    ),
    'EntropyMuzzleSootCrown',
  );
  crownSoot.rotation.y = -Math.PI * 0.5; // faces +f (-X) straight out muzzle
  crownSoot.position.set(sx(dims.muzzleS + 0.08), 0, 0);

  // =========================================================================
  // 5.4 HUMAN CONTACT CHEMISTRY, CLP OIL HALOS & MOLD PARTING SEAM
  // =========================================================================

  // (a) Palm sebum roughness polish overlays (broad smooth sheen over handguard & grip swells)
  const sebumTex = trackTex(
    makeCanvasTextureFromRgba(buildSoftEllipseAlphaBuffer(128, 128, [56, 58, 63], 0.24), 128, 128, true, maxAnisotropy),
  );
  const sebumMat = makeDecalMat(sebumTex, {
    metalness: 0.0,
    roughness: 0.44,
    opacity: 0.92,
  });

  // Left & right Tropical handguard palm swells (s = 85..175 mm)
  addMesh(
    entropyGroup,
    buildTropicalPatchOverlay(sx, mmScale, dims, sampleTropical, 85, 175, -28, 22, 12, 10, 0.09),
    sebumMat,
    'EntropyHandguardSebumRight',
  );
  addMesh(
    entropyGroup,
    buildTropicalPatchOverlay(sx, mmScale, dims, sampleTropical, 85, 175, 158, 208, 12, 10, 0.09),
    sebumMat,
    'EntropyHandguardSebumLeft',
  );

  // SEF pistol grip mid-belly palm polish (t in [0.25, 0.70])
  const gripS = dims.gripRootS - dims.gripLength * Math.sin(dims.gripRakeRad) * 0.48;
  const gripU = dims.gripRootU - dims.gripLength * Math.cos(dims.gripRakeRad) * 0.48;
  for (const side of [1, -1] as const) {
    const gripSebum = addMesh(
      entropyGroup,
      new THREE.PlaneGeometry(34 * mmScale, 46 * mmScale),
      sebumMat,
      `EntropyGripSebum_${side > 0 ? 'L' : 'R'}`,
    );
    gripSebum.position.set(sx(gripS), gripU * mmScale, side * (15.65 + 0.09) * mmScale);
    gripSebum.rotation.z = dims.gripRakeRad;
    if (side < 0) gripSebum.rotation.y = Math.PI;
  }

  // Buttpad rib crests (subtle rub polish 0.84 -> 0.66 along rear tips of 7 traction ribs)
  const ribPolishMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x35373b,
      metalness: 0.0,
      roughness: 0.66,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: ENTROPY_POLY_OFFSET_FACTOR,
      polygonOffsetUnits: ENTROPY_POLY_OFFSET_UNITS,
    }),
  );
  const bpRearX = sx(dims.buttpadRearExtendedS);
  const padMidU = -40.0 * mmScale;
  const Rconc = 180.0 * mmScale;
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    const u = padMidU - 40.0 * mmScale + t * 80.0 * mmScale;
    const dy = u - padMidU;
    const offsetX = -(Rconc - Math.sqrt(Math.max(0.01, Rconc * Rconc - dy * dy)));
    const ribCrest = addMesh(
      buttpadGroup,
      new THREE.PlaneGeometry(28.0 * mmScale, 1.3 * mmScale),
      ribPolishMat,
      `EntropyButtpadRibPolish_${i}`,
    );
    ribCrest.rotation.y = Math.PI * 0.5;
    ribCrest.position.set(bpRearX + offsetX + 2.08 * mmScale, u, 0);
  }

  // (b) Subtle Gaussian CLP oil halos around push-pins, windage screw, cocking rear & port lip
  const oilTex = trackTex(
    makeCanvasTextureFromRgba(buildOilHaloBuffer(128, 0.34), 128, 128, true, maxAnisotropy),
  );
  const oilMat = makeDecalMat(oilTex, {
    metalness: 0.04,
    roughness: 0.26, // slightly glossier damp CLP capillary halo (never mirror puddles!)
    opacity: 0.94,
    side: THREE.DoubleSide,
  });

  const oilSpots: Array<[string, number, number, number, number, number]> = [
    // [name, sMm, uMm, zMm, diamMm, rotY]
    ['OilPin1_L', 208, 10, 16.68, 10.5, 0],
    ['OilPin1_R', 208, 10, -16.68, 10.5, Math.PI],
    ['OilPin2_L', 2, -25, 18.28, 12.0, 0],
    ['OilPin2_R', 2, -25, -18.28, 12.0, Math.PI],
    ['OilPin3_L', -164, -19, 19.08, 13.5, 0],
    ['OilPin3_R', -164, -19, -19.08, 13.5, Math.PI],
    ['OilWindageScrew', dims.rearSightS - 2, 31.2, -12.08, 11.5, Math.PI],
    ['OilEjPortRearLip', dims.ejPortRearS + 3.5, dims.ejPortBotU - 1.2, -16.95, 10.0, Math.PI],
  ];
  for (const [name, sMm, uMm, zMm, diamMm, rotY] of oilSpots) {
    const h = addMesh(entropyGroup, new THREE.PlaneGeometry(diamMm * mmScale, diamMm * mmScale), oilMat, name);
    h.position.set(sx(sMm), uMm * mmScale, zMm * mmScale);
    h.rotation.y = rotY;
  }
  // Curved CLP oil halo at rear collar end of cocking slot
  addMesh(
    entropyGroup,
    buildCockingLipArcOverlay(sx, mmScale, cockU, cockR, dims.cockingSlotRearS - 6, dims.cockingSlotRearS + 5, -16, 48, 4, 8),
    makeDecalMat(oilTex, {
      metalness: 0.04,
      roughness: 0.28,
      opacity: 0.65,
      side: THREE.DoubleSide,
    }),
    'OilCockingSlotRear',
  );

  // (c) Hairline 0.35 mm × 0.10 mm polymer mold parting seam along belly & grip backstrap
  const moldLineMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b3e43,
      metalness: 0.0,
      roughness: 0.56,
    }),
  );
  // Tropical handguard bottom centerline (r = 0, deg = 270°)
  const hgSeamPts: THREE.Vector3[] = [];
  const hgSpan = dims.handguardFrontS - dims.handguardRearS;
  for (let i = 0; i <= 14; i++) {
    const s = 58 + (208 - 58) * (i / 14);
    const t = Math.max(0, Math.min(1, (s - dims.handguardRearS) / hgSpan));
    const p = sampleTropical(t, Math.PI * 1.5, -0.06);
    hgSeamPts.push(new THREE.Vector3(sx(s), p.u, 0));
  }
  addMesh(
    entropyGroup,
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hgSeamPts), 16, 0.17 * mmScale, 4, false),
    moldLineMat,
    'EntropyMoldSeamHandguard',
  );

  // SEF pistol grip rear backstrap centerline (r = 0, scaled +15% front-to-back!)
  const gripSeamPts: THREE.Vector3[] = [];
  const cosA = Math.cos(dims.gripRakeRad);
  const sinA = Math.sin(dims.gripRakeRad);
  for (let i = 0; i <= 12; i++) {
    const t = 0.08 + 0.86 * (i / 12);
    const rearBowMm = -3.8 * Math.sin(Math.PI * t);
    const dsRearMm = -26.5 - 2.6 * t;
    const cx = dims.gripRootS - dims.gripLength * sinA * t + rearBowMm * 0.55;
    const cy = dims.gripRootU - dims.gripLength * cosA * t;
    gripSeamPts.push(
      new THREE.Vector3(sx(cx) - dsRearMm * mmScale * cosA, (cy - dsRearMm * sinA) * mmScale, 0),
    );
  }
  addMesh(
    entropyGroup,
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(gripSeamPts), 14, 0.16 * mmScale, 4, false),
    moldLineMat,
    'EntropyMoldSeamGrip',
  );

  return {
    decalCount,
    dispose: () => {
      entropyGroup.removeFromParent();
      ownedGeos.forEach((g) => g.dispose());
      ownedMats.forEach((m) => m.dispose());
      ownedTex.forEach((t) => t.dispose());
    },
  };
}
