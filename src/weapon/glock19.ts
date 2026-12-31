import * as THREE from 'three';
import type { RifleMaterials } from '../three/materials';
import type { Ptr9ctRig } from '../three/buildPtr9ct';
import { CH5_WEAPON_SCALE, type ArticulatedWeaponRig, type WeaponRigSockets } from './weaponRig';
import { normalizeBoxUVs, type WeaponBasis } from './weaponPbr';

// =============================================================================
// GLOCK 19 GEN 5 FS — ISOLATED MASTER DATUM & RIGHT-HANDED ORTHONORMAL BASIS
// =============================================================================
// Matches the exact weapon-local convention of weaponRig.ts / buildPtr9ct.ts:
//   f (forward, breech -> muzzle) = (-1,  0,  0)  [gsx(sMm) = -sMm * G19_MM]
//   u (up, grip -> sights)        = ( 0, +1,  0)  [y = uMm * G19_MM]
//   r (shooter's right = f x u)   = ( 0,  0, -1)  [z = -rMm * G19_MM]
//
// Invariant: r . (f x u) = +1.0 > 0.99
// Scale: CH5_WEAPON_SCALE = 0.098 m/unit => 1 * G19_MM * CH5_WEAPON_SCALE = 0.001 m exact.
// After root.rotation.y = -PI/2, local -X (muzzle) points straight along -Z downrange.

export const G19_MM = 1 / 98;
export const gsx = (sMm: number): number => -sMm * G19_MM;

export const G19_WEAPON_BASIS: WeaponBasis = {
  f: [-1, 0, 0],
  u: [0, 1, 0],
  r: [0, 0, -1],
};

/**
 * Official Glock 19 Gen 5 FS dimensional closure table (in millimeters).
 * Origin O = (0, 0, 0) lies on the bore centerline at the rear chamber breech face (s = 0).
 */
export const G19_DIMS = {
  // Master factory envelope [GLOCK]
  oalMm: 185.0,
  barrelLenMm: 102.0,
  slideLenMm: 174.0,
  slideWidthMm: 25.5,
  overallWidthMm: 34.0,
  overallHeightMm: 128.0,
  sightRadiusMm: 153.0,
  boreHeightMm: 20.0,
  triggerDistMm: 70.0,

  // Axial stations s (mm, +forward along f toward muzzle)
  breechS: 0.0,
  muzzleS: 102.0,
  slideFrontS: 101.2, // muzzle protrudes 0.8 mm proud
  slideBullnoseStartS: 92.8, // Gen 5 tapered front bullnose
  slideRearS: 101.2 - 174.0, // -72.8 mm
  triggerFaceS: 13.0,
  backstrapNeckS: 13.0 - 70.0, // -57.0 mm (70 mm trigger reach)
  gripHeelRearS: 102.0 - 185.0, // -83.0 mm (185 mm OAL)
  frontSightS: 92.5,
  rearSightS: 92.5 - 153.0, // -60.5 mm (153 mm sight radius)

  // Ejection port (wrapped across right flank +r AND top deck!)
  ejPortRearS: 0.0,
  ejPortFrontS: 32.0,
  ejPortBotU: -2.0,
  ejPortTopR: -6.0, // reaches 6.0 mm past centerline onto left side of top deck

  // Vertical stations u (mm, +up along u)
  sightTopU: 21.0,
  slideTopU: 14.5,
  slideBotU: -11.5,
  frameTopU: -12.0, // crisp 0.5 mm slide-to-frame rail gap
  gripWebU: -20.0, // 20.0 mm bore-axis height above web
  magBaseU: 21.0 - 128.0, // -107.0 mm (128 mm overall height)

  // Grip geometry (classic Glock 22° rearward rake, NO finger grooves)
  gripAngleDeg: 22.0,
  gripAngleRad: (22.0 * Math.PI) / 180,
  gripWidthMm: 29.8, // slim comfortable double-stack grip
  gripDepthMm: 38.6, // front-to-back chord excluding flare
  magwellFlareStartU: -92.5,
  magwellBottomU: -102.2,
  magwellFlareMm: 2.2,

  // Dust cover & single Universal accessory rail slot (NOT Picatinny!)
  dustCoverFrontS: 100.6,
  dustCoverRearS: 38.0,
  dustCoverBotU: -29.0,
  railSlotCenterS: 82.0,
  railSlotWidthMm: 5.0,
  railSlotDepthMm: 3.0,

  // Squared angular Glock trigger guard
  triggerGuardFrontS: 38.0,
  triggerGuardRearS: -4.0,
  triggerGuardBotU: -54.0,
  triggerGuardJoinU: -41.5,
  triggerGuardWidthMm: 14.0,

  // Barrel & squared chamber hood
  barrelOdMm: 14.0,
  boreIdMm: 9.0,
  chamberWidthMm: 16.0,
  chamberHeightMm: 20.0,

  // 15-rd double-stack magazine + Gen 5 extended front-toe floorplate
  magBodyWidthMm: 22.4,
  magBodyDepthMm: 30.5,
  magToeForwardLipMm: 4.0,
  magFloorplateThickMm: 5.0,
  // Chapter 2 — Browning short-recoil stroke & barrel tilt constants [NOM]
  slideMaxStrokeMm: 43.0,
  slideLockQ: 0.88,
  barrelStopMm: 5.0,
  barrelTiltMaxDeg: 3.8,
  barrelHoodDropMm: 3.6,
  barrelPivotSMm: 55.0,
} as const;

/** Strictly 2 cross-pins on Gen 5 Glocks (eliminated Gen 3/4 upper locking-block pin). */
export const G19_GEN5_CROSS_PINS = [
  { name: 'G19TriggerPin', sMm: 4.0, uMm: -22.0, diameterMm: 4.0 },
  { name: 'G19HousingPin', sMm: -50.0, uMm: -26.0, diameterMm: 3.0 },
] as const;

export interface ShortRecoilState {
  q: number;
  slideBackMm: number;
  barrelBackMm: number;
  hoodDropMm: number;
  barrelTiltDeg: number;
  barrelTiltRad: number;
}

/**
 * Pure C¹-smooth 3-phase Browning short-recoil kinematics for Glock 19 Gen 5 FS:
 *   Phase 1 (q ∈ [0.00, 0.12]): locked recoil (barrel tracks slide back up to 5.0 mm stop)
 *   Phase 2 (q ∈ [0.12, 0.30]): smoothstep unlock & tilt (hood drops 3.6 mm, muzzle tips +3.8° UP)
 *   Phase 3 (q ∈ [0.30, 1.00]): unlocked slide over-travel to 43.0 mm
 */
export function computeG19ShortRecoil(qRaw: number): ShortRecoilState {
  const q = Math.max(0, Math.min(1, Number.isFinite(qRaw) ? qRaw : 0));
  const slideBackMm = G19_DIMS.slideMaxStrokeMm * q;
  const barrelBackMm = Math.min(G19_DIMS.barrelStopMm, slideBackMm);
  let k = 0;
  if (q >= 0.30) {
    k = 1;
  } else if (q > 0.12) {
    const t = (q - 0.12) / (0.30 - 0.12);
    k = t * t * (3 - 2 * t);
  }
  const hoodDropMm = G19_DIMS.barrelHoodDropMm * k;
  const barrelTiltDeg = G19_DIMS.barrelTiltMaxDeg * k;
  return {
    q,
    slideBackMm,
    barrelBackMm,
    hoodDropMm,
    barrelTiltDeg,
    barrelTiltRad: (barrelTiltDeg * Math.PI) / 180,
  };
}

export interface Glock19Rig extends ArticulatedWeaponRig {
  weaponId: 'glock19';
  /** Exposed tilting barrel + squared chamber hood group for Chapter 2 kinematics. */
  barrelGroup: THREE.Group;
  /** Reciprocating Gen 5 FS slide group (also bound to boltCarrierMesh). */
  slideGroup: THREE.Group;
  /** Safety-orange Gen 5 magazine follower visible through open ejection port on empty. */
  orangeFollowerMesh: THREE.Mesh;
  /** Direct normalized Browning short-recoil driver q ∈ [0, 1]. */
  setG19SlideProgress: (q: number) => void;
  /** Current normalized slide progress q ∈ [0, 1]. */
  getSlideProgress: () => number;
  /** Optional slide-lock-on-empty state toggle for inspection/gameplay. */
  lockOpenWhenEmpty: boolean;
}

/** Pure helper returning weapon-local coordinates (x, y, z) from millimeter (s, u, r). */
export function g19LocalPoint(sMm: number, uMm: number, rMm: number): [number, number, number] {
  return [gsx(sMm), uMm * G19_MM, -rMm * G19_MM];
}

/** Pure verification helper: checks superellipse grip profile points in local (s, u, r). */
export interface GripLoftRingSpec {
  uMm: number;
  centerSMm: number;
  halfWidthMm: number;
  halfDepthMm: number;
  exponent: number;
  beavertailExtraSMm: number;
  frontFlatness: number;
}

/** Computes the grip centerline axial station `s` at height `u` for a strict 22° rearward rake. */
export function gripSpineSAtU(uMm: number): number {
  // Anchored so the mid-to-bottom grip fits cleanly inside G19_DIMS.gripHeelRearS = -83.0 mm
  const tanAngle = Math.tan(G19_DIMS.gripAngleRad);
  const bottomCenterS = -60.5;
  return bottomCenterS + (uMm - G19_DIMS.magwellBottomU) * tanAngle;
}

/** Builds smooth, closed-loop grip cross-section specs from high beavertail tang to Gen 5 flared magwell. */
export function computeG19GripRings(): GripLoftRingSpec[] {
  const uStations: number[] = [
    -15.0, // seats solidly inside monolithic upper frame chassis
    -19.5, // shooting web curve under beavertail
    -24.5, // thumb-web scallop neck
    -31.0, // upper grip transition joining trigger guard undercut
    -38.5,
    -46.5,
    -55.0,
    -64.0,
    -73.0, // mid-palm swell peak
    -81.5,
    -88.5,
    -93.0, // magwell flare start
    -98.0,
    -102.2, // Gen 5 flared magwell rim
  ];

  return uStations.map((u) => {
    const t = Math.max(0, Math.min(1, (-15.0 - u) / (-15.0 - G19_DIMS.magwellBottomU)));
    const flareT =
      u < G19_DIMS.magwellFlareStartU
        ? Math.max(0, Math.min(1, (G19_DIMS.magwellFlareStartU - u) / (G19_DIMS.magwellFlareStartU - G19_DIMS.magwellBottomU)))
        : 0;
    const smoothFlare = flareT * flareT * (3 - 2 * flareT);

    // Subtle palm swell peak around t = 0.56, gentle slimming at thumb-web without creating a gap under chassis
    const webSlim = Math.exp(-Math.pow((t - 0.14) / 0.16, 2)) * 2.1;
    const palmSwell = Math.exp(-Math.pow((t - 0.58) / 0.28, 2)) * 1.1;
    const halfW = G19_DIMS.gripWidthMm * 0.5 - webSlim + palmSwell + smoothFlare * G19_DIMS.magwellFlareMm;

    // Smooth flat frontstrap (NO finger grooves!), high rearward beavertail tang sweeping under slide tail
    const btT = Math.max(0, Math.min(1, (u - -34.0) / (-15.0 - -34.0)));
    const beavertailExtra = btT * btT * 13.5;
    // Slight front flare near top so grip seals solidly against rear of trigger guard undercut!
    const frontBridge = Math.exp(-Math.pow((t - 0.08) / 0.14, 2)) * 4.5;
    const halfD = G19_DIMS.gripDepthMm * 0.5 + frontBridge * 0.45 + smoothFlare * G19_DIMS.magwellFlareMm;

    return {
      uMm: u,
      centerSMm: gripSpineSAtU(u) - beavertailExtra * 0.34 + frontBridge * 0.32,
      halfWidthMm: halfW,
      halfDepthMm: halfD,
      exponent: u > -28 ? 2.8 : 3.3, // authentic slab-sided Glock superellipse
      beavertailExtraSMm: beavertailExtra,
      frontFlatness: t > 0.2 ? 1.0 : 0.78,
    };
  });
}

/**
 * Pure superellipse loft generator for the Glock 19 Gen 5 polymer grip.
 * Returns a watertight BufferGeometry with outward-verified vertex normals and millimeter UVs.
 */
export function buildGlockGripLoft(radialSegments = 32): THREE.BufferGeometry {
  const rings = computeG19GripRings();
  const ringCount = rings.length;
  const cols = radialSegments + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < ringCount; i++) {
    const spec = rings[i];
    const vCoord = i / (ringCount - 1);
    const invN = 2 / spec.exponent;

    // Gentle backstrap convex curve around mid-palm (authentic Gen 5 without backstrap swap hump)
    const midConvex = Math.exp(-Math.pow((spec.uMm - -68) / 22, 2)) * 1.4;

    for (let j = 0; j <= radialSegments; j++) {
      const theta = (j / radialSegments) * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      // Signed power for rounded rectangular superellipse
      const sxUnit = Math.sign(cosT) * Math.pow(Math.abs(cosT), invN);
      const rzUnit = Math.sign(sinT) * Math.pow(Math.abs(sinT), invN);

      let sOffset = sxUnit * spec.halfDepthMm;
      // Pull rear edge back for high beavertail tang & gentle palm swell
      if (cosT < 0) {
        sOffset -= (-cosT) * (spec.beavertailExtraSMm * 0.62 + midConvex);
      } else {
        // Keep frontstrap crisp and flat-faced with NO finger grooves
        sOffset *= 0.94 + 0.06 * spec.frontFlatness;
      }

      const rOffset = rzUnit * spec.halfWidthMm;
      const [lx, ly, lz] = g19LocalPoint(spec.centerSMm + sOffset, spec.uMm, rOffset);
      positions.push(lx, ly, lz);
      uvs.push(j / radialSegments, vCoord);
    }
  }

  for (let i = 0; i < ringCount - 1; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * cols + j;
      const b = a + 1;
      const c = (i + 1) * cols + j;
      const d = c + 1;
      // Verify winding later via signed normal check
      indices.push(a, c, b, b, c, d);
    }
  }

  // Cap top so no light leaks upward inside the receiver frame
  const topSpec = rings[0];
  const topCenterIdx = positions.length / 3;
  const [tcx, tcy, tcz] = g19LocalPoint(topSpec.centerSMm, topSpec.uMm, 0);
  positions.push(tcx, tcy, tcz);
  uvs.push(0.5, 0);
  for (let j = 0; j < radialSegments; j++) {
    indices.push(topCenterIdx, j + 1, j);
  }

  // Rim bottom inner bevel wall to frame dark hollow magwell opening cleanly
  const botSpec = rings[ringCount - 1];
  const innerRingStart = positions.length / 3;
  const wallT = 3.2;
  const innerInvN = 2 / 3.4;
  for (let j = 0; j <= radialSegments; j++) {
    const theta = (j / radialSegments) * Math.PI * 2;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const sOff = Math.sign(cosT) * Math.pow(Math.abs(cosT), innerInvN) * Math.max(8, botSpec.halfDepthMm - wallT - 1.2);
    const rOff = Math.sign(sinT) * Math.pow(Math.abs(sinT), innerInvN) * Math.max(6, botSpec.halfWidthMm - wallT - 1.2);
    const [lx, ly, lz] = g19LocalPoint(botSpec.centerSMm + sOff, botSpec.uMm + 4.0, rOff);
    positions.push(lx, ly, lz);
    uvs.push(j / radialSegments, 1.0);
  }
  const outerBotStart = (ringCount - 1) * cols;
  for (let j = 0; j < radialSegments; j++) {
    const o0 = outerBotStart + j;
    const o1 = o0 + 1;
    const i0 = innerRingStart + j;
    const i1 = i0 + 1;
    indices.push(o0, i0, o1, o1, i0, i1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  // Check outward orientation on side quads (middle ring) and flip entire index if inward
  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const normAttr = geo.attributes.normal as THREE.BufferAttribute;
  const midRing = Math.floor(ringCount / 2);
  const midCenter = g19LocalPoint(rings[midRing].centerSMm, rings[midRing].uMm, 0);
  let dotSum = 0;
  for (let j = 0; j < radialSegments; j++) {
    const idx = midRing * cols + j;
    const dx = posAttr.getX(idx) - midCenter[0];
    const dz = posAttr.getZ(idx) - midCenter[2];
    dotSum += dx * normAttr.getX(idx) + dz * normAttr.getZ(idx);
  }
  if (dotSum < 0) {
    const idxArr = geo.index!.array as Uint16Array | Uint32Array;
    for (let k = 0; k < idxArr.length; k += 3) {
      const tmp = idxArr[k + 1];
      idxArr[k + 1] = idxArr[k + 2];
      idxArr[k + 2] = tmp;
    }
    geo.index!.needsUpdate = true;
    geo.computeVertexNormals();
  }

  normalizeBoxUVs(geo, 18 * G19_MM);
  return geo;
}

/**
 * Pure helper creating the Glock 19 slide cross-section Shape in the (r, u) plane
 * with 45° chamfered upper shoulders, subtle corner breaks, and beveled lower rail lips.
 * Note: extruding along +Z and rotating Y by -PI/2 maps Shape X -> local Z (-r), Shape Y -> local Y (u), Extrude Z -> local -X (+s).
 */
export function makeGlockSlideShape(insetMm = 0, topDropMm = 0): THREE.Shape {
  const hw = G19_DIMS.slideWidthMm * 0.5 - insetMm;
  const top = G19_DIMS.slideTopU - topDropMm;
  const bot = G19_DIMS.slideBotU + insetMm * 0.25;
  const ch = Math.max(0.6, 3.2 - insetMm * 0.22); // crisp 45° upper shoulder chamfer
  const lch = Math.max(0.35, 0.85 - insetMm * 0.12); // lower rail corner break

  const sh = new THREE.Shape();
  sh.moveTo((-hw + lch) * G19_MM, bot * G19_MM);
  sh.lineTo((hw - lch) * G19_MM, bot * G19_MM);
  sh.lineTo(hw * G19_MM, (bot + lch) * G19_MM);
  sh.lineTo(hw * G19_MM, (top - ch) * G19_MM);
  sh.lineTo((hw - ch) * G19_MM, top * G19_MM);
  sh.lineTo((-hw + ch) * G19_MM, top * G19_MM);
  sh.lineTo(-hw * G19_MM, (top - ch) * G19_MM);
  sh.lineTo(-hw * G19_MM, (bot + lch) * G19_MM);
  sh.closePath();
  return sh;
}

/** Extrudes a slide cross-section strictly spanning axial stations [sRearMm, sFrontMm]. */
function extrudeSlideSpan(sRearMm: number, sFrontMm: number, shape: THREE.Shape): THREE.ExtrudeGeometry {
  const depth = (sFrontMm - sRearMm) * G19_MM;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.35 * G19_MM,
    bevelSize: 0.25 * G19_MM,
    bevelSegments: 2,
    curveSegments: 4,
  });
  // Map Extrude +Z (0..depth) onto weapon-local -X (+s: sRear -> sFront)
  geo.rotateY(-Math.PI * 0.5);
  geo.translate(gsx(sRearMm), 0, 0);
  normalizeBoxUVs(geo, 22 * G19_MM);
  return geo;
}

/**
 * Lofted Gen 5 tapered bullnose cap spanning [slideBullnoseStartS, slideFrontS].
 * Eliminates the flat boxy brick front seen on older block renders.
 */
export function buildGlockBullnose(
  sStartMm = G19_DIMS.slideBullnoseStartS,
  sEndMm = G19_DIMS.slideFrontS,
): THREE.BufferGeometry {
  const profileStations: Array<{ s: number; hw: number; top: number; bot: number; ch: number }> = [
    { s: sStartMm, hw: 12.75, top: 14.5, bot: -11.5, ch: 3.2 },
    { s: sStartMm + 3.2, hw: 12.55, top: 14.3, bot: -11.35, ch: 3.45 },
    { s: sStartMm + 6.0, hw: 11.75, top: 13.7, bot: -10.85, ch: 3.9 },
    { s: sEndMm - 0.65, hw: 10.65, top: 12.6, bot: -10.1, ch: 4.1 },
    { s: sEndMm, hw: 9.8, top: 11.8, bot: -9.5, ch: 4.0 },
  ];

  const ringPoints = (st: (typeof profileStations)[number]): Array<[number, number]> => {
    const { hw, top, bot, ch } = st;
    const lch = 1.1;
    // 10-point chamfered octagon-plus-crown loop in (r, u)
    return [
      [-hw + lch, bot],
      [hw - lch, bot],
      [hw, bot + lch],
      [hw, top - ch],
      [hw - ch, top],
      [0, top + 0.15],
      [-hw + ch, top],
      [-hw, top - ch],
      [-hw, bot + lch],
    ];
  };

  const ptsPerRing = 9;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < profileStations.length; i++) {
    const st = profileStations[i];
    const loop = ringPoints(st);
    const v = i / (profileStations.length - 1);
    for (let j = 0; j < ptsPerRing; j++) {
      const [rMm, uMm] = loop[j];
      const [lx, ly, lz] = g19LocalPoint(st.s, uMm, rMm);
      positions.push(lx, ly, lz);
      uvs.push(j / ptsPerRing, v);
    }
  }

  for (let i = 0; i < profileStations.length - 1; i++) {
    for (let j = 0; j < ptsPerRing; j++) {
      const jn = (j + 1) % ptsPerRing;
      const a = i * ptsPerRing + j;
      const b = i * ptsPerRing + jn;
      const c = (i + 1) * ptsPerRing + j;
      const d = (i + 1) * ptsPerRing + jn;
      indices.push(a, c, b, b, c, d);
    }
  }

  // Flat front face cap (muzzle & recoil spring nose sit proud / recessed on this plane)
  const frontStart = (profileStations.length - 1) * ptsPerRing;
  const centerIdx = positions.length / 3;
  const [fcx, fcy, fcz] = g19LocalPoint(sEndMm, 1.0, 0);
  positions.push(fcx, fcy, fcz);
  uvs.push(0.5, 0.5);
  for (let j = 0; j < ptsPerRing; j++) {
    const jn = (j + 1) % ptsPerRing;
    indices.push(centerIdx, frontStart + jn, frontStart + j);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  // Guarantee outward normals relative to muzzle-ward center
  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const normAttr = geo.attributes.normal as THREE.BufferAttribute;
  const testIdx = frontStart;
  const outVecDot =
    (posAttr.getX(testIdx) - fcx) * normAttr.getX(testIdx) +
    (posAttr.getY(testIdx) - fcy) * normAttr.getY(testIdx) +
    (posAttr.getZ(testIdx) - fcz) * normAttr.getZ(testIdx);
  if (outVecDot < 0) {
    const arr = geo.index!.array as Uint16Array | Uint32Array;
    for (let k = 0; k < arr.length; k += 3) {
      const tmp = arr[k + 1];
      arr[k + 1] = arr[k + 2];
      arr[k + 2] = tmp;
    }
    geo.index!.needsUpdate = true;
    geo.computeVertexNormals();
  }

  normalizeBoxUVs(geo, 22 * G19_MM);
  return geo;
}

/** Crisp laser-etched Gen 5 left-side slide rollmark texture (`-r` / `+Z` flank). */
function createGlockRollmarkTexture(isSoftwareGl: boolean): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Subtle recessed laser-etch silver-charcoal ink matching real Glock nDLC rollmarks
  ctx.fillStyle = 'rgba(205, 212, 218, 0.72)';
  ctx.strokeStyle = 'rgba(205, 212, 218, 0.72)';

  // Iconic minimal square "G" emblem box (left edge)
  ctx.lineWidth = 4;
  ctx.strokeRect(22, 30, 56, 66);
  ctx.font = 'bold 46px "Helvetica Neue", Arial, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText('G', 32, 65);

  // Model stamp "19" + "Gen5"
  ctx.font = 'bold 44px "Helvetica Neue", Arial, sans-serif';
  ctx.fillText('19', 94, 54);
  ctx.font = '600 22px "Helvetica Neue", Arial, sans-serif';
  ctx.fillText('Gen5', 152, 56);

  // Caliber + origin line
  ctx.font = '600 22px "Helvetica Neue", Arial, sans-serif';
  ctx.fillStyle = 'rgba(188, 196, 204, 0.62)';
  ctx.fillText('AUSTRIA   9x19', 94, 88);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = isSoftwareGl ? 1 : 4;
  tex.needsUpdate = true;
  return tex;
}

/** Creates a minimal empty `Ptr9ctRig`-compatible shim so existing callers stay 100% safe without MP5 geometry. */
function makeGlockBaseRigShim(root: THREE.Group, muzzleLight: THREE.PointLight, muzzleFlashGroup: THREE.Group, stockSlide: THREE.Group, buttpadGroup: THREE.Group, rearCapGroup: THREE.Group, disposeExtra: () => void): Ptr9ctRig {
  const emptyGroup = new THREE.Group();
  emptyGroup.visible = false;
  return {
    root,
    riflePivot: root,
    boltGroup: emptyGroup,
    chargingHandleGroup: emptyGroup,
    triggerGroup: emptyGroup,
    selectorGroup: emptyGroup,
    magGroup: emptyGroup,
    stockSlide,
    buttpadGroup,
    rearCapGroup,
    muzzleLight,
    muzzleFlashGroup,
    muzzleFlashMats: [],
    casings: [],
    smokeMeshes: [],
    setRearApertureWidth: () => {},
    dispose: disposeExtra,
  } as unknown as Ptr9ctRig;
}

/**
 * Builds the complete, watertight Glock 19 Gen 5 FS weapon rig implementing `ArticulatedWeaponRig`.
 * Reuses existing calibrated `RifleMaterials` with tuned clones for nDLC slide steel and matte polymer.
 */
export function buildGlock19Rig(
  mats: RifleMaterials,
  isSoftwareGl: boolean,
): Glock19Rig {
  const geos: THREE.BufferGeometry[] = [];
  const clonedMats: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    clonedMats.push(m);
    return m;
  };

  // --- Tuned Glock 19 Gen 5 PBR Material Clones (matched to HK MP5A3 studio brightness!) ---
  const slideMat = trackMat(mats.hkStockRailSteel.clone());
  slideMat.color.setHex(0x52575e); // authentic satin charcoal-black nDLC finish
  slideMat.metalness = 0.56;
  slideMat.roughness = 0.36;
  slideMat.normalScale.set(0.08, 0.08);
  slideMat.clearcoat = 0.14;
  slideMat.clearcoatRoughness = 0.36;

  // Bare chamfer/barrel steel (distinct satin gunmetal inside top+right ejection port)
  const barrelMat = trackMat(mats.hkStockRailSteel.clone());
  barrelMat.color.setHex(0x646a72);
  barrelMat.metalness = 0.68;
  barrelMat.roughness = 0.28;
  barrelMat.normalScale.set(0.05, 0.05);

  // Gen 5 matte glass-filled polymer frame (rich obsidian-charcoal matching MP5A3 SEF grip)
  const frameMat = trackMat(mats.hkPolymerPebble.clone());
  frameMat.color.setHex(0x4e5258);
  frameMat.metalness = 0.0;
  frameMat.roughness = 0.72;
  frameMat.normalScale.set(0.24, 0.24);

  // Slightly smoother polymer for dust cover flats, trigger guard, sights & mag baseplate
  const frameSmoothMat = trackMat(mats.hkPolymerSmooth.clone());
  frameSmoothMat.color.setHex(0x484c52);
  frameSmoothMat.metalness = 0.0;
  frameSmoothMat.roughness = 0.58;
  frameSmoothMat.normalScale.set(0.10, 0.10);

  // Matte steel/polymer controls (slide stop, extractor, magazine catch, trigger pin)
  const ctrlMat = trackMat(mats.hkStockRailSteel.clone());
  ctrlMat.color.setHex(0x5f656d);
  ctrlMat.metalness = 0.56;
  ctrlMat.roughness = 0.36;
  ctrlMat.normalScale.set(0.07, 0.07);

  // 15-rd polymer magazine tube
  const magMat = trackMat(mats.hkPolymerSmooth.clone());
  magMat.color.setHex(0x3a3e44);
  magMat.roughness = 0.54;
  magMat.normalScale.set(0.1, 0.1);

  const cavityMat = mats.hkCavityDark;
  const boreMat = mats.innerBoreDark;

  // High-visibility matte safety-orange Gen 5 magazine follower (#E85D1A)
  const orangeFollowerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe85d1a,
      metalness: 0.0,
      roughness: 0.62,
    }),
  );
  // Subtle bright machined steel for the 4 internal frame guide rail inserts & feed ramp polish
  const railSteelMat = trackMat(mats.hkBareEdgeSteel.clone());
  railSteelMat.color.setHex(0xb8bec6);
  railSteelMat.metalness = 0.88;
  railSteelMat.roughness = 0.28;

  const shadowCast = !isSoftwareGl;
  const addMesh = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    name: string,
    pos?: [number, number, number],
  ): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.name = name;
    m.castShadow = shadowCast;
    m.receiveShadow = shadowCast;
    if (pos) m.position.set(pos[0], pos[1], pos[2]);
    parent.add(m);
    return m;
  };

  // --- Root Assembly ---
  const root = new THREE.Group();
  root.name = 'Glock19Gen5Root';

  // Safe empty placeholders for MP5-only probes/lights
  const muzzleFlashGroup = new THREE.Group();
  muzzleFlashGroup.visible = false;
  root.add(muzzleFlashGroup);
  const muzzleLight = new THREE.PointLight(0xffbe6b, 0, 1, 2);
  muzzleLight.visible = false;
  root.add(muzzleLight);
  const stockSlide = new THREE.Group();
  stockSlide.name = 'G19UnusedStockSlide';
  root.add(stockSlide);
  const buttpadGroup = new THREE.Group();
  buttpadGroup.name = 'G19UnusedButtpad';
  buttpadGroup.visible = false;
  stockSlide.add(buttpadGroup);
  const rearCapGroup = new THREE.Group();
  rearCapGroup.name = 'G19RearBackplateProbeGroup';
  rearCapGroup.position.set(gsx(G19_DIMS.slideRearS), 0, 0);
  root.add(rearCapGroup);

  // ===========================================================================
  // 1. RECIPROCATING SLIDE GROUP (Gen 5 FS — true hollowed ejection port!)
  // ===========================================================================
  const slideGroup = new THREE.Group();
  slideGroup.name = 'G19SlideGroup';
  root.add(slideGroup);

  const fullSlideShape = makeGlockSlideShape(0, 0);

  // (a) Rear slide block: -72.8 .. 0.0 mm
  addMesh(slideGroup, trackGeo(extrudeSlideSpan(G19_DIMS.slideRearS, G19_DIMS.ejPortRearS, fullSlideShape)), slideMat, 'G19SlideRear');

  // (b) Front slide block: 32.0 .. 92.8 mm (before tapered Gen 5 bullnose)
  addMesh(slideGroup, trackGeo(extrudeSlideSpan(G19_DIMS.ejPortFrontS, G19_DIMS.slideBullnoseStartS, fullSlideShape)), slideMat, 'G19SlideFront');

  // (c) Gen 5 tapered bullnose cap: 92.8 .. 101.2 mm
  addMesh(slideGroup, trackGeo(buildGlockBullnose(G19_DIMS.slideBullnoseStartS, G19_DIMS.slideFrontS)), slideMat, 'G19SlideBullnose');

  // (d) Left bridge wall across ejection port (s = 0..32 mm, r = -12.75..-6.0 mm => shape x = -r = +6.0..+12.75)
  {
    const hw = G19_DIMS.slideWidthMm * 0.5;
    const portNegR = -G19_DIMS.ejPortTopR; // +6.0 mm (shape x -> local +Z = -r left side)
    const top = G19_DIMS.slideTopU;
    const bot = G19_DIMS.slideBotU;
    const ch = 3.2;
    const sh = new THREE.Shape();
    sh.moveTo(portNegR * G19_MM, (bot + 0.85) * G19_MM);
    sh.lineTo(hw * G19_MM, (bot + 0.85) * G19_MM);
    sh.lineTo(hw * G19_MM, (top - ch) * G19_MM);
    sh.lineTo((hw - ch) * G19_MM, top * G19_MM);
    sh.lineTo(portNegR * G19_MM, top * G19_MM);
    sh.closePath();
    addMesh(slideGroup, trackGeo(extrudeSlideSpan(G19_DIMS.ejPortRearS, G19_DIMS.ejPortFrontS, sh)), slideMat, 'G19SlidePortLeftWall');
  }

  // (e) Right lower rail strip below ejection port — TRUE thin 2.15 mm outer wall (r = +10.6..+12.75 mm => shape x = -12.75..-10.6)
  // so opening the slide exposes the ENTIRE hollow ejection port, orange follower, feed ramp & steel rails!
  {
    const hw = G19_DIMS.slideWidthMm * 0.5;
    const innerR = hw - 2.15;
    const sh = new THREE.Shape();
    sh.moveTo(-hw * G19_MM, (G19_DIMS.slideBotU + 0.8) * G19_MM);
    sh.lineTo((-hw + 0.8) * G19_MM, G19_DIMS.slideBotU * G19_MM);
    sh.lineTo(-innerR * G19_MM, G19_DIMS.slideBotU * G19_MM);
    sh.lineTo(-innerR * G19_MM, G19_DIMS.ejPortBotU * G19_MM);
    sh.lineTo(-hw * G19_MM, G19_DIMS.ejPortBotU * G19_MM);
    sh.closePath();
    addMesh(slideGroup, trackGeo(extrudeSlideSpan(G19_DIMS.ejPortRearS, G19_DIMS.ejPortFrontS, sh)), slideMat, 'G19SlidePortRightRail');
  }

  // Slim rear breech face wall inside slide (NO full-length cavity floor blocking the open port window!)
  addMesh(
    slideGroup,
    trackGeo(new THREE.BoxGeometry(2.4 * G19_MM, 16.5 * G19_MM, 14.2 * G19_MM)),
    cavityMat,
    'G19BreechFaceWall',
    g19LocalPoint(-1.4, 2.2, 0.0),
  );
  // Subtle left-side inner slide guide rib so background never leaks straight through the left cheek seam
  addMesh(
    slideGroup,
    trackGeo(new THREE.BoxGeometry(30.0 * G19_MM, 6.5 * G19_MM, 1.8 * G19_MM)),
    cavityMat,
    'G19PortInnerLeftWall',
    g19LocalPoint(16.0, 9.8, -10.8),
  );

  // Machined Front & Rear Gen 5 FS Serration Grooves (both left -r and right +r flanks)
  const serrationHeight = 19.6 * G19_MM;
  const serrationGeo = trackGeo(new THREE.BoxGeometry(1.15 * G19_MM, serrationHeight, 0.9 * G19_MM));
  const addSerrationBank = (startS: number, count: number, pitchMm: number, prefix: string) => {
    for (let i = 0; i < count; i++) {
      const s = startS + i * pitchMm;
      addMesh(slideGroup, serrationGeo, cavityMat, `${prefix}_L_${i}`, g19LocalPoint(s, 0.6, -12.88));
      addMesh(slideGroup, serrationGeo, cavityMat, `${prefix}_R_${i}`, g19LocalPoint(s, 0.6, 12.88));
    }
  };
  addSerrationBank(-66.5, 9, 2.75, 'G19RearSer');
  addSerrationBank(67.5, 6, 2.85, 'G19FrontSer');

  // External Loaded Chamber Indicator (LCI) Extractor on right flank aft of port (s = -29..0 mm)
  const extractorMat = trackMat(mats.hkBareEdgeSteel.clone());
  extractorMat.color.setHex(0x6e757f);
  extractorMat.metalness = 0.72;
  extractorMat.roughness = 0.34;
  addMesh(
    slideGroup,
    trackGeo(new THREE.BoxGeometry(29.0 * G19_MM, 7.6 * G19_MM, 0.85 * G19_MM)),
    cavityMat,
    'G19ExtractorRecess',
    g19LocalPoint(-14.5, 2.2, 12.38),
  );
  addMesh(
    slideGroup,
    trackGeo(new THREE.BoxGeometry(27.4 * G19_MM, 6.0 * G19_MM, 1.65 * G19_MM)),
    extractorMat,
    'G19ExtractorBar',
    g19LocalPoint(-14.4, 2.2, 12.66),
  );
  // Proud ~0.95 mm rear-stepped LCI ridge + vertical spring-loaded bearing recess behind it
  addMesh(
    slideGroup,
    trackGeo(new THREE.BoxGeometry(6.2 * G19_MM, 5.8 * G19_MM, 1.05 * G19_MM)),
    railSteelMat,
    'G19ExtractorLciRidge',
    g19LocalPoint(-24.6, 2.2, 13.42),
  );
  addMesh(
    slideGroup,
    trackGeo(new THREE.BoxGeometry(2.6 * G19_MM, 6.8 * G19_MM, 1.15 * G19_MM)),
    cavityMat,
    'G19ExtractorPlungerSlot',
    g19LocalPoint(-30.5, 2.2, 12.46),
  );

  // Lower-edge semicircular slide-lock notches carved cleanly along bottom slide cheeks (align over levers at q ≈ 0.88!)
  const notchGeo = trackGeo(new THREE.BoxGeometry(5.8 * G19_MM, 2.8 * G19_MM, 1.35 * G19_MM));
  addMesh(slideGroup, notchGeo, cavityMat, 'G19SlideLockNotchL', g19LocalPoint(36.0, -10.35, -12.48));
  addMesh(slideGroup, notchGeo, cavityMat, 'G19SlideLockNotchR', g19LocalPoint(36.0, -10.35, 12.48));

  // Rear Striker Cover Backplate (flush at s = -72.8 mm)
  addMesh(
    slideGroup,
    trackGeo(new THREE.BoxGeometry(1.6 * G19_MM, 21.6 * G19_MM, 19.2 * G19_MM)),
    frameSmoothMat,
    'G19Backplate',
    g19LocalPoint(G19_DIMS.slideRearS - 0.1, 1.4, 0),
  );
  // Subtle lower backplate latch lip
  addMesh(
    slideGroup,
    trackGeo(new THREE.BoxGeometry(1.4 * G19_MM, 6.0 * G19_MM, 8.2 * G19_MM)),
    cavityMat,
    'G19BackplateNotch',
    g19LocalPoint(G19_DIMS.slideRearS - 0.35, -7.2, 0),
  );

  // Lower circular recoil-rod bushing hole (clean bridge below 12.6 mm OD barrel — zero overlap!)
  const guideRodU = -9.4;
  const guideOuterGeo = trackGeo(new THREE.CylinderGeometry(2.95 * G19_MM, 2.95 * G19_MM, 2.2 * G19_MM, 20));
  guideOuterGeo.rotateZ(Math.PI * 0.5);
  addMesh(slideGroup, guideOuterGeo, boreMat, 'G19GuideRodHole', g19LocalPoint(G19_DIMS.slideFrontS - 0.55, guideRodU, 0));
  const guideBushingRing = trackGeo(new THREE.RingGeometry(2.65 * G19_MM, 3.25 * G19_MM, 20));
  guideBushingRing.rotateY(-Math.PI * 0.5);
  addMesh(slideGroup, guideBushingRing, ctrlMat, 'G19GuideRodBushingRing', g19LocalPoint(G19_DIMS.slideFrontS + 0.08, guideRodU, 0));

  // Crisp Factory Glock Iron Sights (non-MOS classic U-notch rear + dot front, top strictly u = 21.0 mm)
  const rearSightBaseH = 6.5 * G19_MM;
  const rearSightW = 18.2 * G19_MM;
  const rearSightLen = 10.6 * G19_MM;
  const rearSightGrp = new THREE.Group();
  rearSightGrp.name = 'G19RearSight';
  rearSightGrp.position.set(...g19LocalPoint(G19_DIMS.rearSightS, G19_DIMS.slideTopU, 0));
  slideGroup.add(rearSightGrp);
  // Left & right sight ears framing crisp 3.8 mm U-notch
  const earW = (rearSightW - 3.8 * G19_MM) * 0.5;
  addMesh(rearSightGrp, trackGeo(new THREE.BoxGeometry(rearSightLen, rearSightBaseH, earW)), frameSmoothMat, 'G19RearSightEarL', [0, rearSightBaseH * 0.5, earW * 0.5 + 1.9 * G19_MM]);
  addMesh(rearSightGrp, trackGeo(new THREE.BoxGeometry(rearSightLen, rearSightBaseH, earW)), frameSmoothMat, 'G19RearSightEarR', [0, rearSightBaseH * 0.5, -(earW * 0.5 + 1.9 * G19_MM)]);
  addMesh(rearSightGrp, trackGeo(new THREE.BoxGeometry(rearSightLen, 2.4 * G19_MM, rearSightW)), frameSmoothMat, 'G19RearSightBridge', [0, 1.2 * G19_MM, 0]);
  // Classic Glock white U-bucket outline on rear face
  addMesh(rearSightGrp, trackGeo(new THREE.BoxGeometry(0.45 * G19_MM, 3.6 * G19_MM, 0.85 * G19_MM)), mats.paintWhite, 'G19RearULeft', [rearSightLen * 0.5 + 0.1 * G19_MM, 4.1 * G19_MM, 2.55 * G19_MM]);
  addMesh(rearSightGrp, trackGeo(new THREE.BoxGeometry(0.45 * G19_MM, 3.6 * G19_MM, 0.85 * G19_MM)), mats.paintWhite, 'G19RearURight', [rearSightLen * 0.5 + 0.1 * G19_MM, 4.1 * G19_MM, -2.55 * G19_MM]);
  addMesh(rearSightGrp, trackGeo(new THREE.BoxGeometry(0.45 * G19_MM, 0.9 * G19_MM, 5.95 * G19_MM)), mats.paintWhite, 'G19RearUBase', [rearSightLen * 0.5 + 0.1 * G19_MM, 2.1 * G19_MM, 0]);

  // Front post sight (top strictly at u = 21.0 mm)
  const frontPostH = 6.5 * G19_MM;
  const frontPostGrp = new THREE.Group();
  frontPostGrp.name = 'G19FrontSight';
  frontPostGrp.position.set(...g19LocalPoint(G19_DIMS.frontSightS, G19_DIMS.slideTopU, 0));
  slideGroup.add(frontPostGrp);
  addMesh(frontPostGrp, trackGeo(new THREE.BoxGeometry(6.8 * G19_MM, frontPostH, 4.1 * G19_MM)), frameSmoothMat, 'G19FrontSightPost', [0, frontPostH * 0.5, 0]);
  const dotGeo = trackGeo(new THREE.CylinderGeometry(1.15 * G19_MM, 1.15 * G19_MM, 0.4 * G19_MM, 14));
  dotGeo.rotateZ(Math.PI * 0.5);
  addMesh(frontPostGrp, dotGeo, mats.paintWhite, 'G19FrontSightDot', [3.5 * G19_MM, frontPostH * 0.62, 0]);

  // Left-side laser-etched Gen 5 rollmark decal (`-r` / `+Z` flank!)
  const rollTex = createGlockRollmarkTexture(isSoftwareGl);
  if (rollTex) {
    textures.push(rollTex);
    const rollMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: rollTex,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
    );
    const rollGeo = trackGeo(new THREE.PlaneGeometry(54 * G19_MM, 13.5 * G19_MM));
    const rollMesh = new THREE.Mesh(rollGeo, rollMat);
    rollMesh.name = 'G19LeftRollmark';
    rollMesh.position.set(...g19LocalPoint(22.0, 2.0, -13.06));
    // Face outward along +Z (left flank, -r)
    slideGroup.add(rollMesh);
  }

  // ===========================================================================
  // 2. BROWNING SHORT-RECOIL TILTING BARREL GROUP (pivot at s = +55 mm!)
  // ===========================================================================
  const barrelPivotX = gsx(G19_DIMS.barrelPivotSMm);
  const barrelGroup = new THREE.Group();
  barrelGroup.name = 'G19BarrelGroup';
  barrelGroup.position.set(barrelPivotX, 0, 0);
  root.add(barrelGroup);

  // Child container counter-shifted so geometry coordinates remain in master (s, u, r) frame
  const barrelBody = new THREE.Group();
  barrelBody.name = 'G19BarrelBodyOffset';
  barrelBody.position.set(-barrelPivotX, 0, 0);
  barrelGroup.add(barrelBody);

  // Squared chamfered chamber hood (16 x 20 mm) locking flush inside top+right ejection port
  {
    const hw = (G19_DIMS.chamberWidthMm + 3.0) * 0.5;
    const chTop = G19_DIMS.slideTopU - 0.15;
    const chBot = chTop - G19_DIMS.chamberHeightMm;
    const bevel = 1.6;
    const hoodSh = new THREE.Shape();
    hoodSh.moveTo((-hw + bevel) * G19_MM, chBot * G19_MM);
    hoodSh.lineTo((hw - bevel) * G19_MM, chBot * G19_MM);
    hoodSh.lineTo(hw * G19_MM, (chBot + bevel) * G19_MM);
    hoodSh.lineTo(hw * G19_MM, (chTop - bevel) * G19_MM);
    hoodSh.lineTo((hw - bevel) * G19_MM, chTop * G19_MM);
    hoodSh.lineTo((-hw + bevel) * G19_MM, chTop * G19_MM);
    hoodSh.lineTo(-hw * G19_MM, (chTop - bevel) * G19_MM);
    hoodSh.lineTo(-hw * G19_MM, (chBot + bevel) * G19_MM);
    hoodSh.closePath();

    const hoodLen = (G19_DIMS.ejPortFrontS - G19_DIMS.ejPortRearS - 0.2) * G19_MM;
    const hoodGeo = trackGeo(
      new THREE.ExtrudeGeometry(hoodSh, {
        depth: hoodLen,
        bevelEnabled: true,
        bevelThickness: 0.35 * G19_MM,
        bevelSize: 0.28 * G19_MM,
        bevelSegments: 2,
      }),
    );
    hoodGeo.rotateY(-Math.PI * 0.5);
    hoodGeo.translate(gsx(G19_DIMS.ejPortRearS + 0.1), 0, 0);
    normalizeBoxUVs(hoodGeo, 20 * G19_MM);
    addMesh(barrelBody, hoodGeo, barrelMat, 'G19ChamberHood', [0, 0, -3.0 * G19_MM]);
  }

  // Polished 30° angled breech feed ramp sloping down-rearward (s = 0 -> -9.5 mm) into magwell!
  {
    const rampSh = new THREE.Shape();
    rampSh.moveTo(gsx(1.0), -1.5 * G19_MM);
    rampSh.lineTo(gsx(-9.5), -11.2 * G19_MM);
    rampSh.lineTo(gsx(-9.5), -14.2 * G19_MM);
    rampSh.lineTo(gsx(1.0), -8.8 * G19_MM);
    rampSh.closePath();
    const rampW = 10.6 * G19_MM;
    const rampGeo = trackGeo(
      new THREE.ExtrudeGeometry(rampSh, {
        depth: rampW,
        bevelEnabled: true,
        bevelThickness: 0.3 * G19_MM,
        bevelSize: 0.25 * G19_MM,
        bevelSegments: 1,
      }),
    );
    rampGeo.translate(0, 0, -rampW * 0.5);
    addMesh(barrelBody, rampGeo, railSteelMat, 'G19FeedRamp');
  }

  // Barrel tube (12.6 mm OD leaves a clean steel bridge above the lower recoil-rod bushing hole!)
  const barrelTubeR = 6.3;
  const tubeLen = (G19_DIMS.muzzleS - G19_DIMS.ejPortFrontS + 8.0) * G19_MM;
  const barrelTubeGeo = trackGeo(new THREE.CylinderGeometry(barrelTubeR * G19_MM, barrelTubeR * G19_MM, tubeLen, 24));
  barrelTubeGeo.rotateZ(Math.PI * 0.5);
  addMesh(barrelBody, barrelTubeGeo, barrelMat, 'G19BarrelTube', g19LocalPoint(G19_DIMS.muzzleS - (G19_DIMS.muzzleS - G19_DIMS.ejPortFrontS + 8.0) * 0.5, 0, 0));

  // Subtle crowned muzzle face chamfer ring + dark 9.0 mm bore recess
  const crownGeo = trackGeo(new THREE.RingGeometry(G19_DIMS.boreIdMm * 0.5 * G19_MM, (barrelTubeR - 0.15) * G19_MM, 24));
  crownGeo.rotateY(-Math.PI * 0.5);
  addMesh(barrelBody, crownGeo, ctrlMat, 'G19MuzzleCrown', g19LocalPoint(G19_DIMS.muzzleS + 0.08, 0, 0));

  const boreGeo = trackGeo(new THREE.CylinderGeometry(G19_DIMS.boreIdMm * 0.5 * G19_MM, G19_DIMS.boreIdMm * 0.5 * G19_MM, 18 * G19_MM, 20));
  boreGeo.rotateZ(Math.PI * 0.5);
  addMesh(barrelBody, boreGeo, boreMat, 'G19BoreDark', g19LocalPoint(G19_DIMS.muzzleS - 8.9, 0, 0));

  // ===========================================================================
  // 3. UNIFIED MONOLITHIC POLYMER FRAME, DUST COVER, SINGLE RAIL SLOT & TRIGGER GUARD
  // ===========================================================================
  const frameGroup = new THREE.Group();
  frameGroup.name = 'G19FrameGroup';
  root.add(frameGroup);

  // Dark inner rail core creating the crisp 0.5 mm horizontal shadow gap between slide & frame
  addMesh(
    frameGroup,
    trackGeo(new THREE.BoxGeometry(166 * G19_MM, 1.4 * G19_MM, 21.8 * G19_MM)),
    cavityMat,
    'G19SlideFrameGapCore',
    g19LocalPoint(16.0, G19_DIMS.frameTopU - 0.35, 0),
  );

  // Sculpted continuous upper frame side profile (beavertail tang -> chassis -> tapered dust cover)
  // Built as ONE continuous extruded silhouette with zero blocky step seams!
  {
    const frameProf = new THREE.Shape();
    // Top rail edge from rear beavertail tip (-70 mm) to dust cover front (100.6 mm)
    frameProf.moveTo(gsx(-70.2), -14.8 * G19_MM);
    frameProf.lineTo(gsx(-68.0), G19_DIMS.frameTopU * G19_MM);
    frameProf.lineTo(gsx(98.5), G19_DIMS.frameTopU * G19_MM);
    // Tapered Gen 5 front dust-cover bevel matching bullnose slide
    frameProf.lineTo(gsx(99.6), -14.2 * G19_MM);
    frameProf.lineTo(gsx(99.0), -23.6 * G19_MM);
    frameProf.lineTo(gsx(95.5), -24.8 * G19_MM);
    // Underside dust cover rail ledge running cleanly back to trigger guard front
    frameProf.lineTo(gsx(38.0), -24.8 * G19_MM);
    // Flows smoothly down along trigger guard roof -> grip frontstrap saddle -> rear web
    frameProf.lineTo(gsx(-5.5), -24.8 * G19_MM);
    frameProf.lineTo(gsx(-13.5), -38.0 * G19_MM);
    // Bridges solidly across the top of the grip loft (completely eliminates air gap!)
    frameProf.lineTo(gsx(-46.0), -34.0 * G19_MM);
    frameProf.lineTo(gsx(-58.5), -26.0 * G19_MM);
    // Sweeping concave Glock beavertail curve tucking smoothly beneath slide tail!
    frameProf.quadraticCurveTo(gsx(-65.5), -22.2 * G19_MM, gsx(-71.2), -18.8 * G19_MM);
    frameProf.quadraticCurveTo(gsx(-72.0), -16.2 * G19_MM, gsx(-70.2), -14.8 * G19_MM);
    frameProf.closePath();

    // Tucked slightly narrower than the 25.5 mm slide for authentic Glock proportions
    const frameW = 22.8 * G19_MM;
    const frameBodyGeo = trackGeo(
      new THREE.ExtrudeGeometry(frameProf, {
        depth: frameW,
        bevelEnabled: true,
        bevelThickness: 0.7 * G19_MM,
        bevelSize: 0.55 * G19_MM,
        bevelSegments: 2,
      }),
    );
    frameBodyGeo.translate(0, 0, -frameW * 0.5);
    normalizeBoxUVs(frameBodyGeo, 20 * G19_MM);
    addMesh(frameGroup, frameBodyGeo, frameSmoothMat, 'G19UnifiedFrameChassis');

    // Subtle horizontal accessory rail clamping grooves on left/right dust cover cheeks
    const grooveGeo = trackGeo(new THREE.BoxGeometry(58 * G19_MM, 1.5 * G19_MM, 0.9 * G19_MM));
    addMesh(frameGroup, grooveGeo, cavityMat, 'G19DustGrooveL', g19LocalPoint(67.5, -21.8, -11.9));
    addMesh(frameGroup, grooveGeo, cavityMat, 'G19DustGrooveR', g19LocalPoint(67.5, -21.8, 11.9));

    // Underside accessory rail bar split strictly around the ONE Universal slot [79.5 .. 84.5 mm]
    const slotRear = G19_DIMS.railSlotCenterS - G19_DIMS.railSlotWidthMm * 0.5; // 79.5
    const slotFront = G19_DIMS.railSlotCenterS + G19_DIMS.railSlotWidthMm * 0.5; // 84.5
    const railH = 4.2 * G19_MM; // u = -29.0 .. -24.8 mm
    const railW = 19.8 * G19_MM;

    const rearSegLen = (slotRear - G19_DIMS.dustCoverRearS) * G19_MM;
    addMesh(
      frameGroup,
      trackGeo(new THREE.BoxGeometry(rearSegLen, railH, railW)),
      frameSmoothMat,
      'G19RailSegRear',
      g19LocalPoint((G19_DIMS.dustCoverRearS + slotRear) * 0.5, -26.8, 0),
    );
    const frontSegLen = (G19_DIMS.dustCoverFrontS - 2.6 - slotFront) * G19_MM;
    addMesh(
      frameGroup,
      trackGeo(new THREE.BoxGeometry(frontSegLen, railH, 18.6 * G19_MM)),
      frameSmoothMat,
      'G19RailSegFront',
      g19LocalPoint((slotFront + G19_DIMS.dustCoverFrontS - 2.6) * 0.5, -26.8, 0),
    );
    // Dark recessed interior floor of the single Universal cross-slot
    addMesh(
      frameGroup,
      trackGeo(new THREE.BoxGeometry(G19_DIMS.railSlotWidthMm * G19_MM, (G19_DIMS.railSlotDepthMm + 1.0) * G19_MM, railW + 0.3 * G19_MM)),
      cavityMat,
      'G19SingleRailCrossSlotFloor',
      g19LocalPoint(G19_DIMS.railSlotCenterS, G19_DIMS.dustCoverBotU + G19_DIMS.railSlotDepthMm + 0.4, 0),
    );
  }

  // Iconic angular flat-front squared Glock Trigger Guard — cleanly fused directly INTO the grip frontstrap!
  {
    const tgSh = new THREE.Shape();
    // Outer boundary: straight down front face -> crisp rounded bottom corner -> flat bottom bar -> merges deep into frontstrap!
    tgSh.moveTo(gsx(41.5), -23.5 * G19_MM);
    tgSh.lineTo(gsx(37.4), -53.2 * G19_MM); // flat near-vertical front Glock guard wall
    tgSh.quadraticCurveTo(gsx(36.4), -55.4 * G19_MM, gsx(33.2), -55.4 * G19_MM);
    tgSh.lineTo(gsx(-6.5), -54.0 * G19_MM);
    // Deep undercut flowing solidly into grip frontstrap (ZERO air gap!)
    tgSh.quadraticCurveTo(gsx(-12.5), -54.0 * G19_MM, gsx(-17.5), -51.8 * G19_MM);
    tgSh.lineTo(gsx(-29.5), -54.0 * G19_MM);
    tgSh.lineTo(gsx(-29.5), -28.0 * G19_MM);
    // Inner trigger opening loop (top roof -> curved rear inside web -> flat inner floor -> flat inner front)
    tgSh.lineTo(gsx(-6.0), -28.0 * G19_MM);
    tgSh.quadraticCurveTo(gsx(-7.5), -45.6 * G19_MM, gsx(3.0), -46.8 * G19_MM);
    tgSh.lineTo(gsx(30.4), -47.4 * G19_MM);
    tgSh.lineTo(gsx(33.0), -25.0 * G19_MM);
    tgSh.closePath();

    const tgW = G19_DIMS.triggerGuardWidthMm * G19_MM;
    const tgGeo = trackGeo(
      new THREE.ExtrudeGeometry(tgSh, {
        depth: tgW,
        bevelEnabled: true,
        bevelThickness: 0.9 * G19_MM,
        bevelSize: 0.6 * G19_MM,
        bevelSegments: 2,
      }),
    );
    tgGeo.translate(0, 0, -tgW * 0.5);
    normalizeBoxUVs(tgGeo, 18 * G19_MM);
    addMesh(frameGroup, tgGeo, frameSmoothMat, 'G19TriggerGuard');

    // Subtle front-face horizontal trigger guard grip serrations (classic Glock feature)
    const tgSerGeo = trackGeo(new THREE.BoxGeometry(0.95 * G19_MM, 1.25 * G19_MM, 12.6 * G19_MM));
    for (let k = 0; k < 4; k++) {
      addMesh(frameGroup, tgSerGeo, cavityMat, `G19TgFrontSer_${k}`, g19LocalPoint(38.9 - k * 0.45, -36.5 - k * 3.6, 0));
    }
  }

  // Lofted 22° rearward Glock Gen 5 polymer grip (NO finger grooves, flared magwell!)
  const gripGeo = trackGeo(buildGlockGripLoft(32));
  addMesh(frameGroup, gripGeo, frameMat, 'G19PolymerGrip');

  // Dark inner magwell cavity liner visible from underside angle
  const mwGeo = trackGeo(new THREE.CylinderGeometry(14.5 * G19_MM, 13.0 * G19_MM, 18 * G19_MM, 16));
  const mwMesh = addMesh(frameGroup, mwGeo, cavityMat, 'G19MagwellCavity', g19LocalPoint(-57.5, -94.0, 0));
  mwMesh.rotation.z = G19_DIMS.gripAngleRad;

  // Captured Dual Recoil Spring Assembly (exposed cleanly under tilted barrel when slide retracts!)
  {
    const springGrp = new THREE.Group();
    springGrp.name = 'G19DualRecoilSpringGroup';
    frameGroup.add(springGrp);

    const rodLen = 65.5 * G19_MM; // s = 34.0 .. 99.5 mm
    const rodGeo = trackGeo(new THREE.CylinderGeometry(1.95 * G19_MM, 1.95 * G19_MM, rodLen, 16));
    rodGeo.rotateZ(Math.PI * 0.5);
    addMesh(springGrp, rodGeo, ctrlMat, 'G19RecoilGuideRodCore', g19LocalPoint(66.75, guideRodU, 0));

    // Ribbed concentric flat-wire spring coils hinting captured dual recoil spring silhouette
    const coilGeo = trackGeo(new THREE.CylinderGeometry(2.65 * G19_MM, 2.65 * G19_MM, 2.1 * G19_MM, 16));
    coilGeo.rotateZ(Math.PI * 0.5);
    for (let i = 0; i < 11; i++) {
      addMesh(springGrp, coilGeo, i % 2 === 0 ? railSteelMat : cavityMat, `G19RecoilCoil_${i}`, g19LocalPoint(40.0 + i * 5.2, guideRodU, 0));
    }

    // Stepped front guide-rod retaining cap visible cleanly inside bullnose lower hole
    const capGeo = trackGeo(new THREE.CylinderGeometry(2.75 * G19_MM, 2.75 * G19_MM, 2.6 * G19_MM, 18));
    capGeo.rotateZ(Math.PI * 0.5);
    addMesh(springGrp, capGeo, railSteelMat, 'G19RecoilGuideCap', g19LocalPoint(99.5, guideRodU, 0));
  }

  // 4 Bright Steel Frame Guide Rail Inserts (clearly visible along frame top when slide locks open!)
  {
    const frontRailGeo = trackGeo(new THREE.BoxGeometry(15.0 * G19_MM, 2.0 * G19_MM, 2.8 * G19_MM));
    const rearRailGeo = trackGeo(new THREE.BoxGeometry(14.0 * G19_MM, 2.2 * G19_MM, 2.6 * G19_MM));
    addMesh(frameGroup, frontRailGeo, railSteelMat, 'G19FrameRailFrontL', g19LocalPoint(38.0, -10.7, -9.8));
    addMesh(frameGroup, frontRailGeo, railSteelMat, 'G19FrameRailFrontR', g19LocalPoint(38.0, -10.7, 9.8));
    addMesh(frameGroup, rearRailGeo, railSteelMat, 'G19FrameRailRearL', g19LocalPoint(-28.0, -10.5, -9.8));
    addMesh(frameGroup, rearRailGeo, railSteelMat, 'G19FrameRailRearR', g19LocalPoint(-28.0, -10.5, 9.8));
  }

  // Ambidextrous Gen 5 Slide Stop Levers (BOTH sides! Expands overall width to 34.0 mm [GLOCK])
  {
    const shelfGeo = trackGeo(new THREE.BoxGeometry(28.0 * G19_MM, 5.2 * G19_MM, 1.4 * G19_MM));
    addMesh(frameGroup, shelfGeo, frameSmoothMat, 'G19SlideStopShelfL', g19LocalPoint(-8.0, -14.8, -11.9));
    addMesh(frameGroup, shelfGeo, frameSmoothMat, 'G19SlideStopShelfR', g19LocalPoint(-8.0, -14.8, 11.9));

    const leverBodyGeo = trackGeo(new THREE.BoxGeometry(22.0 * G19_MM, 3.0 * G19_MM, 2.0 * G19_MM));
    const leverTabGeo = trackGeo(new THREE.BoxGeometry(7.2 * G19_MM, 4.4 * G19_MM, 2.4 * G19_MM));
    // Left lever (-r / +Z) and symmetric Right lever (+r / -Z) -> outer span = ~34.0 mm exact
    addMesh(frameGroup, leverBodyGeo, ctrlMat, 'G19SlideStopL', g19LocalPoint(-6.5, -14.0, -14.8));
    addMesh(frameGroup, leverTabGeo, railSteelMat, 'G19SlideStopTabL', g19LocalPoint(-15.5, -14.6, -15.6));
    addMesh(frameGroup, leverBodyGeo, ctrlMat, 'G19SlideStopR', g19LocalPoint(-6.5, -14.0, 14.8));
    addMesh(frameGroup, leverTabGeo, railSteelMat, 'G19SlideStopTabR', g19LocalPoint(-15.5, -14.6, 15.6));
  }

  // Flush Takedown Slide-Lock Bars (BOTH flanks above front of trigger guard, s ≈ +30 mm)
  {
    const tdPocketGeo = trackGeo(new THREE.BoxGeometry(7.4 * G19_MM, 3.6 * G19_MM, 0.9 * G19_MM));
    const tdBarGeo = trackGeo(new THREE.BoxGeometry(5.5 * G19_MM, 2.0 * G19_MM, 25.8 * G19_MM));
    addMesh(frameGroup, tdPocketGeo, cavityMat, 'G19TakedownPocketL', g19LocalPoint(30.0, -17.5, -11.9));
    addMesh(frameGroup, tdPocketGeo, cavityMat, 'G19TakedownPocketR', g19LocalPoint(30.0, -17.5, 11.9));
    addMesh(frameGroup, tdBarGeo, railSteelMat, 'G19TakedownLockTabs', g19LocalPoint(30.0, -17.5, 0));
  }

  // Gen 5 Enlarged Rectangular Ridged Magazine Catch (LEFT -r) + subtle empty reverse flip-slot recess (RIGHT +r)
  {
    addMesh(frameGroup, trackGeo(new THREE.BoxGeometry(9.2 * G19_MM, 12.2 * G19_MM, 0.9 * G19_MM)), cavityMat, 'G19MagCatchPocketL', g19LocalPoint(-11.0, -45.5, -11.8));
    addMesh(frameGroup, trackGeo(new THREE.BoxGeometry(7.5 * G19_MM, 11.0 * G19_MM, 2.6 * G19_MM)), frameSmoothMat, 'G19MagCatchButtonL', g19LocalPoint(-11.0, -45.5, -13.1));
    // 4 crisp horizontal grip ridges on left button face
    const ridgeGeo = trackGeo(new THREE.BoxGeometry(6.8 * G19_MM, 0.9 * G19_MM, 0.6 * G19_MM));
    for (let rIdx = 0; rIdx < 4; rIdx++) {
      addMesh(frameGroup, ridgeGeo, ctrlMat, `G19MagCatchRidge_${rIdx}`, g19LocalPoint(-11.0, -41.9 - rIdx * 2.4, -14.5));
    }
    // Right side: subtle shallow empty reversible flip-slot molding pocket (NOT a black hole!)
    const slotRecessMat = trackMat(frameSmoothMat.clone());
    slotRecessMat.color.setHex(0x2e3238);
    addMesh(frameGroup, trackGeo(new THREE.BoxGeometry(8.2 * G19_MM, 11.2 * G19_MM, 0.55 * G19_MM)), slotRecessMat, 'G19MagCatchReverseSlotR', g19LocalPoint(-11.0, -45.5, 11.75));
  }

  // STRICTLY TWO Gen 5 Steel Cross-Pins (NO 3rd upper locking-block pin!)
  for (const pin of G19_GEN5_CROSS_PINS) {
    const rad = pin.diameterMm * 0.5 * G19_MM;
    const collarGeo = trackGeo(new THREE.CylinderGeometry((pin.diameterMm * 0.5 + 0.55) * G19_MM, (pin.diameterMm * 0.5 + 0.55) * G19_MM, 24.4 * G19_MM, 14));
    collarGeo.rotateX(Math.PI * 0.5);
    addMesh(frameGroup, collarGeo, cavityMat, `${pin.name}Collar`, g19LocalPoint(pin.sMm, pin.uMm, 0));

    const pinBodyGeo = trackGeo(new THREE.CylinderGeometry(rad, rad, 25.0 * G19_MM, 14));
    pinBodyGeo.rotateX(Math.PI * 0.5);
    addMesh(frameGroup, pinBodyGeo, railSteelMat, pin.name, g19LocalPoint(pin.sMm, pin.uMm, 0));
  }

  // ===========================================================================
  // 4. HINGED SAFE ACTION® TRIGGER GROUP (Split shoe + proud center safety blade!)
  // ===========================================================================
  const triggerMesh = new THREE.Group();
  triggerMesh.name = 'G19TriggerPivot';
  triggerMesh.position.set(...g19LocalPoint(9.0, -24.0, 0));
  root.add(triggerMesh);

  // Split curved matte polymer trigger shoe (two 3.0 mm cheeks framing a 2.5 mm center channel!)
  const cheekGeo = trackGeo(new THREE.BoxGeometry(6.8 * G19_MM, 24.5 * G19_MM, 3.0 * G19_MM));
  const cheekL = addMesh(triggerMesh, cheekGeo, frameSmoothMat, 'G19TriggerCheekL', [-3.4 * G19_MM, -12.6 * G19_MM, 2.75 * G19_MM]);
  cheekL.rotation.z = 0.24;
  const cheekR = addMesh(triggerMesh, cheekGeo, frameSmoothMat, 'G19TriggerCheekR', [-3.4 * G19_MM, -12.6 * G19_MM, -2.75 * G19_MM]);
  cheekR.rotation.z = 0.24;
  // Inner rear shoe bridge closing the back edge
  const bridgeGeo = trackGeo(new THREE.BoxGeometry(3.2 * G19_MM, 23.0 * G19_MM, 8.2 * G19_MM));
  const bridge = addMesh(triggerMesh, bridgeGeo, frameSmoothMat, 'G19TriggerRearBridge', [-1.2 * G19_MM, -12.2 * G19_MM, 0]);
  bridge.rotation.z = 0.24;

  // Pivoting center Safe-Action® safety tongue standing proud ~2.5 mm forward at rest!
  const safetyBladePivot = new THREE.Group();
  safetyBladePivot.name = 'G19SafetyBladePivot';
  safetyBladePivot.position.set(-2.2 * G19_MM, -2.5 * G19_MM, 0);
  triggerMesh.add(safetyBladePivot);
  const blade = addMesh(
    safetyBladePivot,
    trackGeo(new THREE.BoxGeometry(3.8 * G19_MM, 18.2 * G19_MM, 2.3 * G19_MM)),
    ctrlMat,
    'G19TriggerSafetyBlade',
    [-3.6 * G19_MM, -11.0 * G19_MM, 0],
  );
  blade.rotation.z = 0.36;

  // ===========================================================================
  // 5. 15-ROUND MAGAZINE (slides strictly along 22° grip spine axis!)
  // ===========================================================================
  const magazineMesh = new THREE.Group();
  magazineMesh.name = 'G19MagazineGroup';
  const magRestPos = new THREE.Vector3(...g19LocalPoint(-60.5, -102.2, 0));
  magazineMesh.position.copy(magRestPos);
  root.add(magazineMesh);

  // Align mag body strictly parallel to the 22° grip spine (+Y tilts toward -X / +s muzzle)
  const magBodyPivot = new THREE.Group();
  magBodyPivot.name = 'G19MagBodyAligned';
  magBodyPivot.rotation.z = G19_DIMS.gripAngleRad;
  magazineMesh.add(magBodyPivot);

  // Extend magazine body inside closed grip up to ejection-port floor so orange Gen 5 follower peeks cleanly!
  const magBodyH = 98.0 * G19_MM;
  addMesh(
    magBodyPivot,
    trackGeo(new THREE.BoxGeometry(G19_DIMS.magBodyDepthMm * G19_MM, magBodyH, G19_DIMS.magBodyWidthMm * G19_MM)),
    magMat,
    'G19MagTube',
    [0, magBodyH * 0.5 + 1.0 * G19_MM, 0],
  );

  // High-visibility safety-orange Gen 5 sloped follower (#E85D1A) clearly visible through open ejection port on empty!
  const followerGeo = trackGeo(new THREE.BoxGeometry(27.0 * G19_MM, 7.6 * G19_MM, 17.6 * G19_MM));
  const orangeFollowerMesh = addMesh(
    magBodyPivot,
    followerGeo,
    orangeFollowerMat,
    'G19OrangeFollower',
    [-1.4 * G19_MM, magBodyH + 4.4 * G19_MM, 0],
  );
  orangeFollowerMesh.rotation.z = -0.18;

  // Enlarged forward-toe Gen 5 floorplate (+4.0 mm forward lip!) landing strictly at u = -107.0 mm
  const fpThick = G19_DIMS.magFloorplateThickMm * G19_MM; // 5.0 mm
  const fpDepth = (G19_DIMS.magBodyDepthMm + 5.8 + G19_DIMS.magToeForwardLipMm) * G19_MM; // generous front lip
  const fpWidth = (G19_DIMS.magBodyWidthMm + 5.2) * G19_MM;
  const fpSh = new THREE.Shape();
  const fhw = fpWidth * 0.5;
  const fhd = fpDepth * 0.5;
  const fr = 3.2 * G19_MM;
  fpSh.moveTo(-fhd + fr, -fhw);
  fpSh.lineTo(fhd - fr, -fhw);
  fpSh.quadraticCurveTo(fhd, -fhw, fhd, -fhw + fr);
  fpSh.lineTo(fhd, fhw - fr);
  fpSh.quadraticCurveTo(fhd, fhw, fhd - fr, fhw);
  fpSh.lineTo(-fhd + fr, fhw);
  fpSh.quadraticCurveTo(-fhd, fhw, -fhd, fhw - fr);
  fpSh.lineTo(-fhd, -fhw + fr);
  fpSh.quadraticCurveTo(-fhd, -fhw, -fhd + fr, -fhw);
  fpSh.closePath();

  const fpGeo = trackGeo(
    new THREE.ExtrudeGeometry(fpSh, {
      depth: fpThick,
      bevelEnabled: true,
      bevelThickness: 0.55 * G19_MM,
      bevelSize: 0.45 * G19_MM,
      bevelSegments: 2,
    }),
  );
  fpGeo.rotateX(Math.PI * 0.5);
  // Shift forward along -X (+s) by half of magToeForwardLipMm; bottom sits flush at u = -107.0 mm!
  const fpCenterOffsetY = -((G19_DIMS.magwellBottomU - G19_DIMS.magBaseU) - G19_DIMS.magFloorplateThickMm) * G19_MM;
  addMesh(
    magazineMesh,
    fpGeo,
    frameSmoothMat,
    'G19Gen5Floorplate',
    [-G19_DIMS.magToeForwardLipMm * 0.5 * G19_MM, fpCenterOffsetY + 0.55 * G19_MM, 0],
  );

  // Brass 9x19mm top round sitting hidden inside top of mag (shown during reload / press-check)
  const roundGeo = trackGeo(new THREE.CylinderGeometry(4.8 * G19_MM, 4.95 * G19_MM, 18.5 * G19_MM, 12));
  roundGeo.rotateZ(Math.PI * 0.5);
  const magTopRoundMesh = addMesh(magBodyPivot, roundGeo, mats.brassC260, 'G19MagTopRound', [0, magBodyH - 2.0 * G19_MM, 0]);
  magTopRoundMesh.visible = false;

  const chamberRoundMesh = addMesh(root, roundGeo, mats.brassC260, 'G19ChamberRound', g19LocalPoint(8.0, 0.0, 0.0));
  chamberRoundMesh.visible = false;

  // Unused dummy groups required by ArticulatedWeaponRig contract
  const chargingHandleMesh = new THREE.Group();
  chargingHandleMesh.name = 'G19UnusedChargingHandle';
  root.add(chargingHandleMesh);
  const fireSelectorMesh = new THREE.Group();
  fireSelectorMesh.name = 'G19UnusedSelector';
  root.add(fireSelectorMesh);

  // ===========================================================================
  // 6. STANDARDIZED TRANSFORM SOCKETS (Exact parity with weaponRig.ts)
  // ===========================================================================
  const makeSocket = (name: string, sMm: number, uMm: number, rMm: number, parent: THREE.Object3D = root) => {
    const s = new THREE.Object3D();
    s.name = name;
    s.position.set(...g19LocalPoint(sMm, uMm, rMm));
    parent.add(s);
    return s;
  };

  const sockets: WeaponRigSockets = {
    muzzle: makeSocket('MuzzleSocket', G19_DIMS.muzzleS, 0.0, 0.0),
    ejectionPort: makeSocket('EjectionPortSocket', 14.0, 8.0, 13.5),
    sightLine: makeSocket('SightLineSocket', G19_DIMS.rearSightS, G19_DIMS.sightTopU - 2.2, 0.0),
    rightGrip: makeSocket('RightGripSocket', -48.0, -56.0, 2.0),
    leftHandguard: makeSocket('LeftHandguardSocket', -36.0, -64.0, -14.0),
    leftMag: makeSocket('LeftMagSocket', -58.0, -90.0, -8.0, magazineMesh),
    chargingHandle: makeSocket('ChargingHandleSocket', -54.0, 2.0, -14.0, slideGroup),
    shoulderButt: makeSocket('ShoulderButtSocket', -180.0, -32.0, 0.0),
  };

  // Orient local -Z strictly forward along weapon-local -X (barrel axis)
  const sightHeightMeters = (G19_DIMS.sightTopU - 2.2) * G19_MM * CH5_WEAPON_SCALE;
  const sightZOffsetMeters = gsx(G19_DIMS.rearSightS) * CH5_WEAPON_SCALE;
  const combatZeroAngleRad = Math.atan2(sightHeightMeters, 20.0);
  sockets.muzzle.rotation.order = 'YXZ';
  sockets.muzzle.rotation.set(combatZeroAngleRad, Math.PI * 0.5, 0);
  sockets.sightLine.rotation.order = 'YXZ';
  sockets.sightLine.rotation.y = Math.PI * 0.5;

  const rearCapProbe = makeSocket('RearCapProbe', G19_DIMS.slideRearS, 2.0, 0.0, slideGroup);
  const buttpadFrontProbe = makeSocket('ButtpadFrontProbe', G19_DIMS.slideRearS - 40, -10.0, 0.0, root);
  const buttpadBackProbe = makeSocket('ButtpadBackProbe', G19_DIMS.slideRearS - 50, -10.0, 0.0, root);

  const rearCapDistBehindSight = Math.max(0.015, (G19_DIMS.rearSightS - G19_DIMS.slideRearS) * G19_MM * CH5_WEAPON_SCALE);

  // Exact match to MP5A3 scale & orientation convention
  root.scale.setScalar(CH5_WEAPON_SCALE);
  root.rotation.y = -Math.PI * 0.5;

  const magAxisSin = Math.sin(G19_DIMS.gripAngleRad);
  const magAxisCos = Math.cos(G19_DIMS.gripAngleRad);

  const dropMagGeo = trackGeo(
    new THREE.BoxGeometry(
      G19_DIMS.magBodyWidthMm * G19_MM * CH5_WEAPON_SCALE,
      74.0 * G19_MM * CH5_WEAPON_SCALE,
      G19_DIMS.magBodyDepthMm * G19_MM * CH5_WEAPON_SCALE,
    ),
  );
  const dropPlateGeo = trackGeo(
    new THREE.BoxGeometry(
      (G19_DIMS.magBodyWidthMm + 5.2) * G19_MM * CH5_WEAPON_SCALE,
      5.0 * G19_MM * CH5_WEAPON_SCALE,
      (G19_DIMS.magBodyDepthMm + 9.8) * G19_MM * CH5_WEAPON_SCALE,
    ),
  );

  const createDroppedMagVisual = (): THREE.Group => {
    const grp = new THREE.Group();
    grp.name = 'DroppedG19MagVisual';
    const body = new THREE.Mesh(dropMagGeo, magMat);
    body.castShadow = shadowCast;
    body.receiveShadow = shadowCast;
    grp.add(body);
    const plate = new THREE.Mesh(dropPlateGeo, frameSmoothMat);
    plate.position.set(0, -37.0 * G19_MM * CH5_WEAPON_SCALE, -2.0 * G19_MM * CH5_WEAPON_SCALE);
    grp.add(plate);
    return grp;
  };

  const dispose = () => {
    geos.forEach((g) => g.dispose());
    clonedMats.forEach((m) => m.dispose());
    textures.forEach((t) => t.dispose());
  };

  const baseRig = makeGlockBaseRigShim(root, muzzleLight, muzzleFlashGroup, stockSlide, buttpadGroup, rearCapGroup, dispose);

  let currentSlideQ = 0;
  let lockOpenWhenEmpty = true;

  const setG19SlideProgress = (qRaw: number) => {
    const sr = computeG19ShortRecoil(qRaw);
    currentSlideQ = sr.q;
    // Slide moves strictly rearward along -f (+X local)
    slideGroup.position.x = sr.slideBackMm * G19_MM;
    // Barrel moves back up to 5.0 mm stop, hood drops downward, muzzle tips UP (+3.8° => rotZ < 0!)
    barrelGroup.position.x = barrelPivotX + sr.barrelBackMm * G19_MM;
    barrelGroup.position.y = -sr.hoodDropMm * 0.18 * G19_MM; // pivot at s=+55 already drops hood ~3.64 mm!
    barrelGroup.rotation.z = -sr.barrelTiltRad;
  };

  return {
    weaponId: 'glock19',
    root,
    baseRig,
    barrelGroup,
    slideGroup,
    orangeFollowerMesh,
    setG19SlideProgress,
    getSlideProgress: () => currentSlideQ,
    lockOpenWhenEmpty,
    magazineMesh,
    magTopRoundMesh,
    boltCarrierMesh: slideGroup,
    chamberRoundMesh,
    chargingHandleMesh,
    triggerMesh,
    fireSelectorMesh,
    buttpadGroup,
    rearCapProbe,
    buttpadFrontProbe,
    buttpadBackProbe,
    sockets,
    magRestPos,
    magVisualCenterLocal: new THREE.Vector3(0, 32 * G19_MM, 0),
    boltBaseX: 0,
    chargingHandleBaseX: 0,
    chargingHandleBaseRotX: 0,
    sightHeightMeters,
    sightZOffsetMeters,
    rearCapDistBehindSight,
    combatZeroAngleRad,
    setStockCollapse: () => {},
    setRearApertureWidth: () => {},
    createDroppedMagVisual,
    applyMechanicalState: (s) => {
      // Drive Browning short-recoil slide + tilting barrel via unified q ∈ [0, 1]
      setG19SlideProgress(s.boltStroke);
      // Safe-Action® trigger pull: safety tongue depresses flush first, then trigger pivots back!
      const pull = Math.max(0, Math.min(1, s.triggerPull));
      const bladeFlush = Math.min(1, pull * 2.8);
      safetyBladePivot.rotation.z = bladeFlush * -0.32;
      triggerMesh.rotation.z = Math.max(0, pull - 0.12) * 0.36;
      magazineMesh.visible = s.magVisible;
      // Slide magazine smoothly along its 22° grip spine axis when magOffsetY drops!
      const dropDist = Math.abs(s.magOffsetY);
      const slideBack = dropDist * magAxisSin * (s.magOffsetY < 0 ? 1 : -1);
      magazineMesh.position.set(
        magRestPos.x + s.magOffsetX + slideBack,
        magRestPos.y + s.magOffsetY * magAxisCos,
        magRestPos.z + s.magOffsetZ,
      );
      magTopRoundMesh.visible = s.magVisible && s.magHasTopRound;
      // Reveal safety-orange Gen 5 follower whenever mag is inserted & empty (or slide open with no top round)
      orangeFollowerMesh.visible = s.magVisible && !s.magHasTopRound;
      chamberRoundMesh.visible = s.chamberRoundVisible;
      void s.chargingHandlePull;
      void s.chargingHandleLockUp;
      void s.selectorAngleZ;
      void s.magWitnessLevel;
    },
    dispose,
  };
}
