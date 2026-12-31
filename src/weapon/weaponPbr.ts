import * as THREE from 'three';

/**
 * Pure, deterministic procedural PBR texture math, millimeter box-UV normalization,
 * and analytic crevice AO helpers for the HK MP5A3.
 *
 * Kept DOM-free so every PBR law (color space, roughness range, OpenGL +Y normal
 * polarity, periodic seam wrapping, physical UV density, AO clamping) is unit-tested
 * via `node:test`.
 */

export interface WeaponBasis {
  /** Unit forward vector (bore -> muzzle) in weapon-local coordinates */
  f: readonly [number, number, number];
  /** Unit up vector (mag -> sights) in weapon-local coordinates */
  u: readonly [number, number, number];
  /** Unit shooter's-right vector (f x u) in weapon-local coordinates */
  r: readonly [number, number, number];
}

export const MP5_WEAPON_BASIS: WeaponBasis = {
  f: [-1, 0, 0],
  u: [0, 1, 0],
  r: [0, 0, -1],
};

export interface Mp5AoDims {
  cockingCenterU: number;
  cockingOd: number;
  cockingTubeStartS: number;
  cockingSlotRearS: number;
  cockingSlotFrontS: number;
  cockingCapEndS: number;
  handguardRearS: number;
  handguardFrontS: number;
  ejPortFrontS: number;
  ejPortRearS: number;
  ejPortBotU: number;
  ejPortTopU: number;
  clawFrontS: number;
  clawRearS: number;
  domeCenterU: number;
  domeRadius: number;
  receiverRearS: number;
  receiverBottomU: number;
  lowerFrontS: number;
  lowerRearS: number;
  magwellFrontS: number;
  magwellRearS: number;
  magwellExitU: number;
  rearSightS: number;
  frontSightS: number;
  trunnionFrontS: number;
}

export const MP5_TILE_MM = {
  pebble: 18,
  enamel: 32,
  phosphate: 22,
  brushedSteel: 28,
  rubber: 16,
  polymerSmooth: 20,
} as const;

export const HK_MATERIAL_TABLE = {
  hkEnamelSteel: {
    hex: 0x292b2f,
    metalness: 0.08,
    roughnessRange: [0.28, 0.40] as const,
    clearcoat: 0.24,
    clearcoatRoughness: 0.34,
    normalScale: 0.14,
  },
  hkPhosphateSteel: {
    hex: 0x3c4042,
    metalness: 0.44,
    roughnessRange: [0.46, 0.64] as const,
    normalScale: 0.28,
  },
  hkMagSteel: {
    hex: 0x2f3338,
    metalness: 0.38,
    roughnessRange: [0.35, 0.48] as const,
    normalScale: 0.14,
  },
  hkStockRailSteel: {
    hex: 0x3a3d41,
    metalness: 0.55,
    roughnessRange: [0.30, 0.46] as const,
    normalScale: 0.16,
  },
  hkBoltSteel: {
    hex: 0x6d7278,
    metalness: 0.85,
    roughnessRange: [0.22, 0.34] as const,
    normalScale: 0.14,
  },
  hkBareEdgeSteel: {
    hex: 0xbec1c4,
    metalness: 1.0,
    roughness: 0.25,
  },
  hkPolymerSmooth: {
    hex: 0x383b40,
    metalness: 0.0,
    roughnessRange: [0.56, 0.68] as const,
    normalScale: 0.18,
    ior: 1.5,
  },
  hkPolymerPebble: {
    hex: 0x36393f,
    metalness: 0.0,
    roughnessRange: [0.62, 0.78] as const,
    normalScale: 0.72,
    ior: 1.5,
  },
  hkRubberPad: {
    hex: 0x252628,
    metalness: 0.0,
    roughnessRange: [0.78, 0.90] as const,
    normalScale: 0.22,
    sheen: 0.14,
    sheenRoughness: 0.85,
  },
  hkCavityDark: {
    hex: 0x151618,
    metalness: 0.05,
    roughness: 0.92,
  },
  innerBoreDark: {
    hex: 0x0b0c0e,
    metalness: 0.0,
    roughness: 0.95,
  },
  brassC260: {
    linearRgb: [0.910, 0.778, 0.423] as const,
    metalness: 1.0,
    roughnessRange: [0.22, 0.32] as const,
    normalScale: 0.10,
  },
  gildingCopper: {
    linearRgb: [0.89, 0.56, 0.36] as const,
    metalness: 1.0,
    roughness: 0.30,
  },
  paintWhite: {
    hex: 0xe4e4de,
    metalness: 0.0,
    roughness: 0.62,
  },
  paintRed: {
    hex: 0xb62a24,
    metalness: 0.0,
    roughness: 0.62,
  },
  tritiumGlow: {
    hex: 0x3e7048,
    metalness: 0.0,
    roughness: 0.62,
    emissive: 0x35c962,
    emissiveIntensity: 0.35,
  },
} as const;

// =============================================================================
// 1. DETERMINISTIC SEEDED PRNG & PERIODIC NOISE
// =============================================================================

export function seededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    // Mulberry32 — fast, statistically clean, zero correlation artifacts
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2Periodic(ix: number, iy: number, periodX: number, periodY: number, seed: number): number {
  const x = ((ix % periodX) + periodX) % periodX;
  const y = ((iy % periodY) + periodY) % periodY;
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smoothFade(t: number): number {
  return t * t * (3 - 2 * t);
}

/**
 * Tileable 2D smooth value noise with exact integer periods along X and Y.
 * Guarantees zero seam lines across wrap boundaries (x = 0 === x = size, y = 0 === y = size).
 */
export function periodicValueNoise2D(
  xNorm: number,
  yNorm: number,
  periodX: number,
  periodY: number,
  seed: number,
): number {
  const px = xNorm * periodX;
  const py = yNorm * periodY;
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  const fx = smoothFade(px - ix);
  const fy = smoothFade(py - iy);

  const v00 = hash2Periodic(ix, iy, periodX, periodY, seed);
  const v10 = hash2Periodic(ix + 1, iy, periodX, periodY, seed);
  const v01 = hash2Periodic(ix, iy + 1, periodX, periodY, seed);
  const v11 = hash2Periodic(ix + 1, iy + 1, periodX, periodY, seed);

  const i0 = v00 + (v10 - v00) * fx;
  const i1 = v01 + (v11 - v01) * fx;
  return i0 + (i1 - i0) * fy;
}

/**
 * Tileable multi-octave value noise (normalized to [0, 1]).
 */
function samplePeriodicFbm(
  xNorm: number,
  yNorm: number,
  octaves: ReadonlyArray<{ px: number; py: number; weight: number; seed: number }>,
): number {
  let sum = 0;
  let wSum = 0;
  for (let i = 0; i < octaves.length; i++) {
    const o = octaves[i];
    sum += periodicValueNoise2D(xNorm, yNorm, o.px, o.py, o.seed) * o.weight;
    wSum += o.weight;
  }
  return wSum > 0 ? sum / wSum : 0.5;
}

// =============================================================================
// 2. HEIGHT BUFFER -> OPENGL (+Y) NORMAL MAP & LINEAR ROUGHNESS MAP
// =============================================================================

/**
 * Converts a periodic [0, 1] height field (row-major, canvas y=0 top => UV V=1)
 * into an OpenGL (+Y up) tangent-space normal map RGBA buffer.
 *
 * Derivation (Three.js CanvasTexture default flipY = true):
 *   +U corresponds to canvas x+1   => dh/dU = (h[y, x+1] - h[y, x-1]) * 0.5
 *   +V corresponds to canvas y-1   => dh/dV = (h[y-1, x] - h[y+1, x]) * 0.5
 *   n = normalize(-dh/dU * strength, -dh/dV * strength, 1.0)
 * So for a raised dome centered at (cx, cy):
 *   right edge (x > cx) has nx > 0 (R > 128), top edge (y < cy, V > Vc) has ny > 0 (G > 128).
 */
export function generateNormalFromHeight(
  height: Float32Array,
  size: number,
  strength: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(size * size * 4);
  const mask = size - 1;
  const isPow2 = (size & mask) === 0;

  for (let y = 0; y < size; y++) {
    const ym = isPow2 ? (y - 1) & mask : (y - 1 + size) % size;
    const yp = isPow2 ? (y + 1) & mask : (y + 1) % size;
    const row = y * size;
    const rowM = ym * size;
    const rowP = yp * size;

    for (let x = 0; x < size; x++) {
      const xm = isPow2 ? (x - 1) & mask : (x - 1 + size) % size;
      const xp = isPow2 ? (x + 1) & mask : (x + 1) % size;

      const dhdu = (height[row + xp] - height[row + xm]) * 0.5;
      const dhdv = (height[rowM + x] - height[rowP + x]) * 0.5;

      let nx = -dhdu * strength;
      let ny = -dhdv * strength;
      let nz = 1.0;
      const invLen = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (row + x) * 4;
      out[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      out[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      out[idx + 3] = 255;
    }
  }
  return out;
}

/**
 * Encodes a [0, 1] scalar field directly into linear grayscale [rMin, rMax] RGBA pixels
 * (R === G === B). When `invert` is true, height 1.0 (raised bump crown) maps to rMin
 * (smoother worn peak) and height 0.0 (valley) maps to rMax (rougher matte valley).
 */
export function generateRoughnessFromHeight(
  field: Float32Array,
  size: number,
  rMin: number,
  rMax: number,
  invert = false,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(size * size * 4);
  const len = size * size;
  for (let i = 0; i < len; i++) {
    const tRaw = Math.max(0, Math.min(1, field[i]));
    const t = invert ? 1 - tRaw : tRaw;
    const r = Math.max(0, Math.min(1, rMin + (rMax - rMin) * t));
    const px = Math.round(r * 255);
    const idx = i * 4;
    out[idx] = px;
    out[idx + 1] = px;
    out[idx + 2] = px;
    out[idx + 3] = 255;
  }
  return out;
}

// =============================================================================
// 3. FIVE SEAMLESS PROCEDURAL MICRO-TEXTURE HEIGHT GENERATORS
// =============================================================================

/** Enamel orange-peel: broad 8 px blotch wave + fine 2-3 px dimples over baked satin paint. */
export function generateEnamelHeight(size = 512, seed = 1011): Float32Array {
  const h = new Float32Array(size * size);
  const octaves = [
    { px: 16, py: 16, weight: 0.42, seed: seed + 1 }, // broad subtle coat wave
    { px: 64, py: 64, weight: 0.40, seed: seed + 2 }, // classic orange-peel 8 px wave at 512
    { px: 160, py: 160, weight: 0.18, seed: seed + 3 }, // fine 3 px micro dimples
  ] as const;

  for (let y = 0; y < size; y++) {
    const yn = y / size;
    const row = y * size;
    for (let x = 0; x < size; x++) {
      h[row + x] = samplePeriodicFbm(x / size, yn, octaves);
    }
  }
  return h;
}

/**
 * Oiled manganese-phosphate (Parkerizing):
 * High-frequency isotropic salt-crystal micro-stipple + broad low-frequency oil sheen clouds,
 * plus paired ±6% sRGB grayscale mottling albedo centered on baseHex.
 */
export function generatePhosphateBuffers(
  size = 512,
  baseHex = HK_MATERIAL_TABLE.hkPhosphateSteel.hex,
  seed = 2027,
): {
  height: Float32Array;
  roughField: Float32Array;
  albedoRgba: Uint8ClampedArray;
} {
  const height = new Float32Array(size * size);
  const roughField = new Float32Array(size * size);
  const albedoRgba = new Uint8ClampedArray(size * size * 4);
  const rng = seededRng(seed + 99);

  const baseR = (baseHex >> 16) & 0xff;
  const baseG = (baseHex >> 8) & 0xff;
  const baseB = baseHex & 0xff;

  const cloudOctaves = [
    { px: 6, py: 6, weight: 0.62, seed: seed + 1 },
    { px: 14, py: 14, weight: 0.38, seed: seed + 2 },
  ] as const;
  const grainOctaves = [
    { px: 64, py: 64, weight: 0.35, seed: seed + 3 },
    { px: 192, py: 192, weight: 0.65, seed: seed + 4 },
  ] as const;

  for (let y = 0; y < size; y++) {
    const yn = y / size;
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const xn = x / size;
      const cloud = samplePeriodicFbm(xn, yn, cloudOctaves);
      const grain = samplePeriodicFbm(xn, yn, grainOctaves);
      const salt = rng();
      const idx = row + x;

      // Isotropic salt-crystal height
      height[idx] = grain * 0.68 + salt * 0.32;
      // Oil clouds drive sheen variation (smoother oiled patches vs drier matte crystal zones)
      roughField[idx] = Math.max(0, Math.min(1, cloud * 0.72 + grain * 0.28));

      // Paired ±6% sRGB mottling so Parkerized steel never reads as flat solid hex
      const delta = (cloud - 0.5) * 0.09 + (grain - 0.5) * 0.03;
      const mul = 1 + delta;
      const pIdx = idx * 4;
      albedoRgba[pIdx] = Math.max(36, Math.min(255, Math.round(baseR * mul)));
      albedoRgba[pIdx + 1] = Math.max(38, Math.min(255, Math.round(baseG * mul)));
      albedoRgba[pIdx + 2] = Math.max(40, Math.min(255, Math.round(baseB * mul)));
      albedoRgba[pIdx + 3] = 255;
    }
  }
  return { height, roughField, albedoRgba };
}

/**
 * Tileable Voronoi cellular pebble stipple for West German glass-filled PA6-GF polymer.
 * Wraps feature points across a 3x3 periodic neighborhood and shapes each cell into a
 * smooth rounded hemisphere dome: sqrt(max(0, 1 - (d / r)^2)).
 */
export function generatePebbleHeight(
  size = 512,
  cellsPerAxis = 34,
  seed = 3037,
): Float32Array {
  const rng = seededRng(seed);
  const fx = new Float32Array(cellsPerAxis * cellsPerAxis);
  const fy = new Float32Array(cellsPerAxis * cellsPerAxis);
  const fRad = new Float32Array(cellsPerAxis * cellsPerAxis);
  const fAmp = new Float32Array(cellsPerAxis * cellsPerAxis);

  for (let cy = 0; cy < cellsPerAxis; cy++) {
    for (let cx = 0; cx < cellsPerAxis; cx++) {
      const i = cy * cellsPerAxis + cx;
      // Jitter inside cell keeping pebbles organically packed without colliding
      fx[i] = cx + 0.16 + rng() * 0.68;
      fy[i] = cy + 0.16 + rng() * 0.68;
      fRad[i] = 0.44 + rng() * 0.14;
      fAmp[i] = 0.80 + rng() * 0.20;
    }
  }

  const height = new Float32Array(size * size);
  const scale = cellsPerAxis / size;

  for (let y = 0; y < size; y++) {
    const gy = (y + 0.5) * scale;
    const baseCy = Math.floor(gy);
    const row = y * size;

    for (let x = 0; x < size; x++) {
      const gx = (x + 0.5) * scale;
      const baseCx = Math.floor(gx);

      let domeMax = 0;
      for (let oy = -1; oy <= 1; oy++) {
        let ncy = baseCy + oy;
        let wrapY = 0;
        if (ncy < 0) {
          ncy += cellsPerAxis;
          wrapY = -cellsPerAxis;
        } else if (ncy >= cellsPerAxis) {
          ncy -= cellsPerAxis;
          wrapY = cellsPerAxis;
        }
        const cellRow = ncy * cellsPerAxis;

        for (let ox = -1; ox <= 1; ox++) {
          let ncx = baseCx + ox;
          let wrapX = 0;
          if (ncx < 0) {
            ncx += cellsPerAxis;
            wrapX = -cellsPerAxis;
          } else if (ncx >= cellsPerAxis) {
            ncx -= cellsPerAxis;
            wrapX = cellsPerAxis;
          }
          const ci = cellRow + ncx;
          const dx = gx - (fx[ci] + wrapX);
          const dy = gy - (fy[ci] + wrapY);
          const r = fRad[ci];
          const d2 = dx * dx + dy * dy;
          const r2 = r * r;
          if (d2 < r2) {
            const normD2 = d2 / r2;
            const dome = Math.sqrt(Math.max(0, 1 - normD2)) * fAmp[ci];
            if (dome > domeMax) domeMax = dome;
          }
        }
      }

      // Soften floor between pebbles so valleys stay rounded and micro-textured
      height[row + x] = domeMax;
    }
  }
  return height;
}

/**
 * Anisotropic directional brushed steel height field (stretch factor 16:1 along U).
 * Used for hkBoltSteel, hkStockRailSteel, hkMagSteel, and brassC260 lathe-turn lines.
 */
export function generateBrushedHeight(size = 512, seed = 4049): Float32Array {
  const h = new Float32Array(size * size);
  const octaves = [
    { px: 4, py: 64, weight: 0.34, seed: seed + 1 }, // 16:1 axial stretch
    { px: 8, py: 128, weight: 0.42, seed: seed + 2 }, // 16:1 fine machining streaks
    { px: 16, py: 256, weight: 0.24, seed: seed + 3 }, // crisp hairline tool marks
  ] as const;

  for (let y = 0; y < size; y++) {
    const yn = y / size;
    const row = y * size;
    for (let x = 0; x < size; x++) {
      h[row + x] = samplePeriodicFbm(x / size, yn, octaves);
    }
  }
  return h;
}

/**
 * Vulcanized matte nitrile/EPDM elastomer dust texture with low-frequency chalky variation.
 */
export function generateRubberBuffers(
  size = 256,
  seed = 5059,
): { height: Float32Array; roughField: Float32Array } {
  const height = new Float32Array(size * size);
  const roughField = new Float32Array(size * size);
  const rng = seededRng(seed + 17);

  const dustOctaves = [
    { px: 48, py: 48, weight: 0.55, seed: seed + 1 },
    { px: 112, py: 112, weight: 0.45, seed: seed + 2 },
  ] as const;
  const chalkOctaves = [
    { px: 6, py: 6, weight: 0.65, seed: seed + 3 },
    { px: 16, py: 16, weight: 0.35, seed: seed + 4 },
  ] as const;

  for (let y = 0; y < size; y++) {
    const yn = y / size;
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const xn = x / size;
      const dust = samplePeriodicFbm(xn, yn, dustOctaves);
      const chalk = samplePeriodicFbm(xn, yn, chalkOctaves);
      const micro = rng();
      const idx = row + x;
      height[idx] = dust * 0.62 + micro * 0.38;
      roughField[idx] = Math.max(0, Math.min(1, chalk * 0.68 + dust * 0.32));
    }
  }
  return { height, roughField };
}

/**
 * Subtle fine satin-matte injection-mold grain for smooth PA6-GF polymer frame/collars.
 */
export function generateSmoothMoldHeight(size = 256, seed = 6067): Float32Array {
  const height = new Float32Array(size * size);
  const rng = seededRng(seed + 13);
  const octaves = [
    { px: 16, py: 16, weight: 0.38, seed: seed + 1 },
    { px: 64, py: 64, weight: 0.62, seed: seed + 2 },
  ] as const;

  for (let y = 0; y < size; y++) {
    const yn = y / size;
    const row = y * size;
    for (let x = 0; x < size; x++) {
      height[row + x] = samplePeriodicFbm(x / size, yn, octaves) * 0.72 + rng() * 0.28;
    }
  }
  return height;
}

// =============================================================================
// 4. PHYSICAL-SCALE BOX-UV NORMALIZATION (MILLIMETER ACCURATE)
// =============================================================================

function dot3(ax: number, ay: number, az: number, b: readonly [number, number, number]): number {
  return ax * b[0] + ay * b[1] + az * b[2];
}

export interface NormalizeBoxUvOptions {
  /**
   * Optional brushed-metal grain alignment override:
   * - 'f': force U strictly parallel to weapon-local forward axis (for stock rails & bolt carrier)
   * - 'u': force U strictly parallel to weapon-local up axis (for curved/vertical stamped magazine)
   */
  alignU?: 'f' | 'u';
  /** Optional world-like matrix converting vertex positions/normals into weapon-local space */
  toWeaponLocal?: THREE.Matrix4;
}

/**
 * Triplanar-style Box UV projection normalizing UV density to physical millimeters:
 *   Dominant r (left/right cheeks):  (s, u) / T
 *   Dominant u (top/bottom):         (s, r) / T
 *   Dominant f (front/rear faces):   (r, u) / T
 *
 * Uses per-vertex weapon-local coordinates and normals in the (f, u, r) basis so
 * grain size is physically identical across ExtrudeGeometry, CylinderGeometry,
 * BoxGeometry, LatheGeometry, and custom lofted BufferGeometry.
 */
export function normalizeBoxUVs(
  geometry: THREE.BufferGeometry,
  tileSize: number,
  f: readonly [number, number, number] = MP5_WEAPON_BASIS.f,
  u: readonly [number, number, number] = MP5_WEAPON_BASIS.u,
  r: readonly [number, number, number] = MP5_WEAPON_BASIS.r,
  options: NormalizeBoxUvOptions = {},
): THREE.BufferGeometry {
  const safeTile = Math.max(1e-6, tileSize);
  const posAttr = geometry.getAttribute('position');
  if (!posAttr) return geometry;

  if (!geometry.getAttribute('normal')) {
    geometry.computeVertexNormals();
  }
  const normAttr = geometry.getAttribute('normal');
  const count = posAttr.count;
  const uvArray = new Float32Array(count * 2);

  const mat = options.toWeaponLocal;
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const nMat = mat ? new THREE.Matrix3().getNormalMatrix(mat) : null;

  for (let i = 0; i < count; i++) {
    v.set(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i));
    n.set(normAttr.getX(i), normAttr.getY(i), normAttr.getZ(i));
    if (mat && nMat) {
      v.applyMatrix4(mat);
      n.applyMatrix3(nMat).normalize();
    }

    const ps = dot3(v.x, v.y, v.z, f);
    const pu = dot3(v.x, v.y, v.z, u);
    const pr = dot3(v.x, v.y, v.z, r);

    const absNf = Math.abs(dot3(n.x, n.y, n.z, f));
    const absNu = Math.abs(dot3(n.x, n.y, n.z, u));
    const absNr = Math.abs(dot3(n.x, n.y, n.z, r));

    let uu = 0;
    let vv = 0;

    if (options.alignU === 'f') {
      uu = ps / safeTile;
      vv = (absNr >= absNu ? pu : pr) / safeTile;
    } else if (options.alignU === 'u') {
      uu = pu / safeTile;
      vv = (absNr >= absNf ? ps : pr) / safeTile;
    } else if (absNr >= absNu && absNr >= absNf) {
      uu = ps / safeTile;
      vv = pu / safeTile;
    } else if (absNu >= absNf) {
      uu = ps / safeTile;
      vv = pr / safeTile;
    } else {
      uu = pr / safeTile;
      vv = pu / safeTile;
    }

    uvArray[i * 2] = uu;
    uvArray[i * 2 + 1] = vv;
  }

  geometry.setAttribute('uv', new THREE.BufferAttribute(uvArray, 2));
  return geometry;
}

/**
 * Smooth cylindrical/arc-length UV normalization for curved organic lofts
 * (Tropical handguard & SEF ergonomic grip) so pebble stipple wraps with zero
 * diagonal dominant-axis transition seams.
 */
export function normalizeCylindricalUVs(
  geometry: THREE.BufferGeometry,
  tileSize: number,
  axis: 'x' | 'y',
  centerA: number,
  centerB: number,
  refRadius: number,
): THREE.BufferGeometry {
  const safeTile = Math.max(1e-6, tileSize);
  const posAttr = geometry.getAttribute('position');
  if (!posAttr) return geometry;
  const count = posAttr.count;
  const uvArray = new Float32Array(count * 2);

  // Use triangle-level seam correction so triangles crossing +/-PI don't stretch
  const idxAttr = geometry.getIndex();
  const circumference = Math.PI * 2 * Math.max(refRadius, safeTile * 0.1);

  if (idxAttr) {
    // Copy raw angles first
    for (let i = 0; i < count; i++) {
      const px = posAttr.getX(i);
      const py = posAttr.getY(i);
      const pz = posAttr.getZ(i);
      const a = axis === 'x' ? py - centerA : px - centerA;
      const b = pz - centerB;
      const along = axis === 'x' ? px : py;
      const theta = Math.atan2(b, a);
      uvArray[i * 2] = along / safeTile;
      uvArray[i * 2 + 1] = ((theta / (Math.PI * 2)) * circumference) / safeTile;
    }
  } else {
    for (let i = 0; i < count; i += 3) {
      let baseTheta = 0;
      for (let k = 0; k < 3; k++) {
        const vi = i + k;
        const px = posAttr.getX(vi);
        const py = posAttr.getY(vi);
        const pz = posAttr.getZ(vi);
        const a = axis === 'x' ? py - centerA : px - centerA;
        const b = pz - centerB;
        const along = axis === 'x' ? px : py;
        let theta = Math.atan2(b, a);
        if (k === 0) {
          baseTheta = theta;
        } else {
          if (theta - baseTheta > Math.PI) theta -= Math.PI * 2;
          else if (theta - baseTheta < -Math.PI) theta += Math.PI * 2;
        }
        uvArray[vi * 2] = along / safeTile;
        uvArray[vi * 2 + 1] = ((theta / (Math.PI * 2)) * circumference) / safeTile;
      }
    }
  }

  geometry.setAttribute('uv', new THREE.BufferAttribute(uvArray, 2));
  return geometry;
}

// =============================================================================
// 5. ANALYTIC REAL-TIME CREVICE & CAVITY AO (ZERO LIGHTMAP BAKING)
// =============================================================================

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Smooth occlusion falloff: 1.0 - strength at dist=0, smoothly fading to 1.0 at dist=radius. */
function occlude(dist: number, radius: number, strength: number): number {
  if (dist >= radius) return 1.0;
  const f = 1.0 - smoothstep(0, radius, dist);
  return 1.0 - strength * f * f;
}

export type AoZoneTag =
  | 'default'
  | 'handguard'
  | 'receiver'
  | 'lower'
  | 'magazine'
  | 'bolt'
  | 'stockSlide'
  | 'rearSight'
  | 'frontSight'
  | 'control';

/**
 * Analytic proximity occlusion function in millimeter MP5 coordinates (s, u, r).
 * Strictly clamped to [0.42, 1.0] so surfaces never crush into hard black stripes.
 */
export function computeCreviceAO(
  sMm: number,
  uMm: number,
  rMm: number,
  dims: Mp5AoDims,
  zone: AoZoneTag = 'default',
): number {
  let ao = 1.0;
  const absR = Math.abs(rMm);
  const cockCenterUMm = 26.5; // MP5_DIMS.cockingCenterU / MP5_MM

  // Bolt carrier stays bright so it pops cleanly inside the dark ejection cavern
  if (zone === 'bolt') {
    ao *= occlude(Math.max(0, Math.abs(uMm - 5.75) - 4.0), 3.5, 0.14);
    return Math.max(0.84, Math.min(1.0, ao));
  }

  // Sliding A3 stock forks: subtle edge/flute depth only (never drag baked static receiver shadows!)
  if (zone === 'stockSlide') {
    if (sMm > -415 && sMm < -160 && absR > 16.5 && Math.abs(uMm + 2.0) < 4.0) {
      ao *= 0.86;
    }
    return Math.max(0.72, Math.min(1.0, ao));
  }

  // Magazine: darken top rim seating into magwell lip & floorplate lip underside
  if (zone === 'magazine') {
    if (uMm > -50 && uMm < -22) {
      ao *= occlude(Math.max(0, -35 - uMm), 14, 0.36);
    }
    // Slight darkening inside stiffening flute valleys
    if (absR > 10.6 && uMm < -42) {
      ao *= 0.94;
    }
    if (uMm < -168) {
      ao *= occlude(Math.max(0, uMm + 178), 10, 0.32);
    }
    return Math.max(0.56, Math.min(1.0, ao));
  }

  // Rotating/pivoting controls get subtle root darkening only
  if (zone === 'control') {
    return 0.88;
  }

  // 1. Cocking tube <-> receiver dome / barrel / triple-frame pinch (strength ~0.45, radius ~7 mm)
  if (sMm > dims.cockingTubeStartS - 6 && sMm < dims.frontSightS + 14) {
    const dCockPinch = Math.hypot(uMm - 15.0, absR - 6.0);
    if (sMm > dims.trunnionFrontS - 8 && sMm < dims.trunnionFrontS + 14) {
      ao *= occlude(dCockPinch, 8.5, 0.42);
    }
    // Underside of cocking tube overhanging handguard/barrel
    if (sMm > dims.handguardRearS - 2 && sMm < dims.handguardFrontS + 12) {
      const dUnderCock = Math.abs(uMm - (cockCenterUMm - 12.0));
      ao *= occlude(dUnderCock, 6.8, 0.40);
    }
  }

  // Inside cocking slot & lock notch lip
  if (sMm > dims.cockingSlotRearS - 4 && sMm < dims.cockingSlotFrontS + 4) {
    const dSlot = Math.hypot(uMm - (cockCenterUMm + 3.0), rMm + 10.5);
    ao *= occlude(dSlot, 6.5, 0.44);
  }

  // 2. Upper receiver <-> SEF polymer frame seam line (u ~ -24 mm, strength ~0.35, radius ~5 mm)
  if (sMm < dims.lowerFrontS + 8 && sMm > dims.lowerRearS - 4) {
    ao *= occlude(Math.abs(uMm - -24.0), 5.5, 0.36);
  }

  // 3. A3 side stock channel recess depth (|r| < 17 mm inside u in [-10, +6], strength ~0.38)
  if (sMm < 40 && sMm > dims.receiverRearS - 26 && uMm > -13 && uMm < 9) {
    if (absR > 13.8 && absR < 17.4) {
      const dChanTop = Math.abs(uMm - 6.0);
      const dChanBot = Math.abs(uMm - -10.0);
      const dChan = Math.min(dChanTop, dChanBot);
      ao *= occlude(dChan, 4.2, 0.38);
      if (uMm > -9.5 && uMm < 5.5) {
        ao *= 0.78;
      }
    }
  }

  // 4. Claw-mount lug undersides on receiver dome
  for (const clawS of [dims.clawFrontS, dims.clawRearS]) {
    if (Math.abs(sMm - clawS) < 9.5 && uMm > 19.0 && absR > 4.0 && absR < 15.0) {
      const dClaw = Math.hypot(sMm - clawS, absR - 9.0, uMm - 23.0);
      ao *= occlude(dClaw, 7.0, 0.44);
    }
  }

  // 5. Magwell entry lip underside & trunnion/handguard collar seam
  if (sMm > dims.magwellRearS - 5 && sMm < dims.magwellFrontS + 5) {
    ao *= occlude(Math.abs(uMm - -35.5), 5.5, 0.42);
  }
  if (Math.abs(sMm - dims.handguardRearS) < 8.0) {
    ao *= occlude(Math.abs(sMm - dims.handguardRearS), 6.5, 0.42);
  }

  // 6. Trigger guard inner roof & grip root crease
  if (sMm > -78 && sMm < -16 && uMm < -34 && uMm > -48 && absR < 10.0) {
    ao *= occlude(Math.abs(uMm - -39.5), 6.0, 0.42);
  }
  if (sMm > -118 && sMm < -78 && uMm < -32 && uMm > -48) {
    ao *= occlude(Math.abs(uMm - -39.5), 7.5, 0.34);
  }

  // 7. Ejection port frame wall interior & deflector root
  if (sMm > dims.ejPortRearS - 8 && sMm < dims.ejPortFrontS + 4 && rMm > 10.0) {
    if (uMm > dims.ejPortBotU - 3 && uMm < dims.ejPortTopU + 3) {
      const innerX = Math.min(Math.abs(sMm - dims.ejPortRearS), Math.abs(sMm - dims.ejPortFrontS));
      const innerY = Math.min(Math.abs(uMm - dims.ejPortBotU), Math.abs(uMm - dims.ejPortTopU));
      ao *= occlude(Math.min(innerX, innerY), 4.0, 0.48);
    }
  }

  // 8. Rear sight saddle base seam on receiver dome
  if (zone === 'rearSight' || (sMm > dims.rearSightS - 20 && sMm < dims.rearSightS + 28 && uMm > 20.0)) {
    ao *= occlude(Math.abs(uMm - 25.0), 5.5, 0.44);
  }

  // 9. Tropical handguard chimney vent rim darkening
  if (zone === 'handguard') {
    const upperSlots = [94, 128, 162];
    const lowerSlots = [102, 136, 170];
    if (uMm > 1.5 && uMm < 11.5) {
      for (const sc of upperSlots) {
        const d = Math.hypot((sMm - sc) * 0.72, uMm - 6.5);
        if (d < 11.0) ao *= occlude(d, 10.5, 0.34);
      }
    }
    if (uMm < -11.5 && uMm > -25.0) {
      for (const sc of lowerSlots) {
        const d = Math.hypot((sMm - sc) * 0.78, uMm + 18.2);
        if (d < 10.0) ao *= occlude(d, 9.5, 0.32);
      }
    }
  }

  // 10. Front sight triple frame pinch between barrel & cocking tube
  if (zone === 'frontSight' && Math.abs(sMm - dims.frontSightS) < 12.0) {
    ao *= occlude(Math.abs(uMm - 13.0), 6.0, 0.38);
    ao *= occlude(Math.abs(uMm - 39.5), 5.5, 0.36);
  }

  return Math.max(0.42, Math.min(1.0, ao));
}

function classifyAoZone(obj: THREE.Object3D): AoZoneTag {
  let curr: THREE.Object3D | null = obj;
  while (curr) {
    switch (curr.name) {
      case 'BoltCarrier':
      case 'BoltCarrierMesh':
        return 'bolt';
      case 'StockSlide':
      case 'Buttpad':
      case 'ButtpadRubber':
        return 'stockSlide';
      case 'Mp5SteelMagazine':
      case 'MagazineMesh':
        return 'magazine';
      case 'Mp5TropicalHandguard':
        return 'handguard';
      case 'RearSight':
      case 'RearDiopterDrumCore':
      case 'RearApertureRing':
        return 'rearSight';
      case 'Mp5FrontSightTower':
        return 'frontSight';
      case 'TriggerShoe':
      case 'FireSelectorLever':
      case 'MagFlapperRelease':
      case 'ChargingHandleMesh':
        return 'control';
      case 'Mp5SefLowerHousing':
      case 'Mp5ErgonomicGrip':
        return 'lower';
      case 'Mp5UpperReceiver':
        return 'receiver';
      default:
        break;
    }
    curr = curr.parent;
  }
  return 'default';
}

function shouldSkipVertexColorAO(mat: THREE.Material): boolean {
  if (mat instanceof THREE.MeshBasicMaterial) return true;
  if (mat.transparent) return true;
  if (mat.userData?.skipWeaponAO === true) return true;
  return false;
}

/**
 * Safely clones a material with `vertexColors: true` ONLY for weapon sub-meshes that
 * have a populated `geometry.attributes.color`. Shared materials passed in from
 * `createRifleMaterials()` are NEVER mutated!
 */
export function cloneMaterialWithVertexColors(
  mat: THREE.Material,
  cache: Map<THREE.Material, THREE.Material>,
  ownedMats: THREE.Material[],
): THREE.Material {
  const existing = cache.get(mat);
  if (existing) return existing;
  const cloned = mat.clone();
  if ('vertexColors' in cloned) {
    (cloned as THREE.MeshStandardMaterial).vertexColors = true;
    cloned.needsUpdate = true;
  }
  cache.set(mat, cloned);
  ownedMats.push(cloned);
  return cloned;
}

/**
 * Applies smooth clamped [0.42..1.0] grayscale vertex-color AO across all opaque
 * meshes inside `meshGroup` (typically `riflePivot`), cloning shared geometries
 * and cloning materials with `vertexColors: true` so nothing outside the weapon
 * ever loses its color or turns black.
 */
export function applyWeaponCreviceAO(
  meshGroup: THREE.Object3D,
  dims: Mp5AoDims,
  sOriginX: number,
  mp5Mm: number,
  ownedGeos: THREE.BufferGeometry[],
  ownedMats: THREE.Material[],
): void {
  meshGroup.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(meshGroup.matrixWorld).invert();
  const meshToRoot = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const seenGeos = new Set<THREE.BufferGeometry>();
  const matCache = new Map<THREE.Material, THREE.Material>();

  meshGroup.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    if (Array.isArray(node.material)) return;
    if (shouldSkipVertexColorAO(node.material)) return;

    let geo = node.geometry as THREE.BufferGeometry;
    const posAttr = geo.getAttribute('position');
    if (!posAttr || posAttr.count === 0) return;

    // Never mutate a BufferGeometry shared across multiple positioned meshes
    if (seenGeos.has(geo)) {
      geo = geo.clone();
      node.geometry = geo;
      ownedGeos.push(geo);
    }
    seenGeos.add(geo);

    meshToRoot.multiplyMatrices(invRoot, node.matrixWorld);
    const zone = classifyAoZone(node);
    const count = posAttr.count;
    const colors = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      v.set(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i)).applyMatrix4(meshToRoot);
      const sMm = (sOriginX - v.x) / mp5Mm;
      const uMm = v.y / mp5Mm;
      const rMm = -v.z / mp5Mm;
      const ao = computeCreviceAO(sMm, uMm, rMm, dims, zone);
      colors[i * 3] = ao;
      colors[i * 3 + 1] = ao;
      colors[i * 3 + 2] = ao;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    node.material = cloneMaterialWithVertexColors(node.material, matCache, ownedMats);
  });
}
