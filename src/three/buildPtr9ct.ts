import * as THREE from 'three';
import type { RifleMaterials } from './materials';
import { MAX_CASINGS, MAX_SMOKE, MUZZLE_ORIGIN } from './firingPhysics';
import {
  MP5_TILE_MM,
  MP5_WEAPON_BASIS,
  applyWeaponCreviceAO,
  normalizeBoxUVs,
  normalizeCylindricalUVs,
} from '../weapon/weaponPbr';
import { applyWeaponEntropy } from '../weapon/weaponEntropy';

// =============================================================================
// CHAPTER 1 & 2 — HK MP5A3 MASTER DATUM & COORDINATE BASIS
// =============================================================================
// Weapon-local right-handed orthonormal triad (before root.rotation.y = -PI/2):
//   f (forward, bore -> muzzle) = (-1,  0,  0)
//   u (up, mag -> sights)       = ( 0, +1,  0)
//   r (shooter's right)         = f x u = (0, 0, -1)  [r . (f x u) = +1.0]
//   Left side (charging handle, SEF lever, sling loop) = -r = (0, 0, +1)
//   Right side (ejection port, deflector, push button) = +r = (0, 0, -1)
//
// Scale: CH5_WEAPON_SCALE = 0.098 m/unit => 1 mm = (1 / 98) local units EXACT.
// Axial origin s = 0 (chamber/trunnion datum) locks muzzle crown s = +255 mm
// onto MUZZLE_ORIGIN[0] = -3.340.
export const MP5_MM = 1 / 98;
export const MP5_S_ORIGIN_X = MUZZLE_ORIGIN[0] + 255 * MP5_MM;

/** Convert axial station s (mm, +forward toward muzzle) to local X coordinate. */
export const sx = (sMm: number): number => MP5_S_ORIGIN_X - sMm * MP5_MM;

const FRONT_SIGHT_S_MM = 225; // [HK/CIP]
const REAR_SIGHT_S_MM = FRONT_SIGHT_S_MM - 340; // -115 mm => exact 340 mm sight radius [HK/CIP]
const MUZZLE_S_MM = 255; // [NOM]
const EXTENDED_STOCK_TRAVEL_MM = 150; // [NOM] => 550 mm collapsed / 700 mm extended [HK/CIP]
const BUTTPAD_REAR_EXTENDED_S_MM = MUZZLE_S_MM - 700; // -445 mm
const BUTTPAD_REAR_COLLAPSED_S_MM = BUTTPAD_REAR_EXTENDED_S_MM + EXTENDED_STOCK_TRAVEL_MM; // -295 mm

export const MP5_DIMS = {
  // Master envelope [HK/CIP] / [NOM]
  oalCollapsed: 550 * MP5_MM,
  oalExtended: 700 * MP5_MM,
  barrelLength: 225 * MP5_MM,
  muzzleOd: 15.0 * MP5_MM,
  boreId: 9.0 * MP5_MM,
  sightRadius: 340 * MP5_MM,
  hob: 54.0 * MP5_MM,
  overallHeight: 260 * MP5_MM,
  maxWidth: 50.0 * MP5_MM,
  receiverWallT: 1.3 * MP5_MM,
  receiverOuterW: 32.0 * MP5_MM,
  stockChannelOuterW: 43.0 * MP5_MM,
  domeRadius: 14.5 * MP5_MM,
  domeCenterU: 11.5 * MP5_MM, // crest at +26.0 mm
  receiverBottomU: -24.0 * MP5_MM,

  // Axial stations (mm)
  muzzleS: MUZZLE_S_MM,
  barrelTipStartS: 232,
  frontSightS: FRONT_SIGHT_S_MM,
  cockingCapEndS: 232,
  cockingTubeStartS: 48,
  cockingSlotRearS: 126,
  cockingNotchFrontS: 140,
  cockingSlotFrontS: 198,
  chargingHandleRestS: 194,
  chargingHandleLockS: 133,
  handguardFrontS: 210,
  handguardRearS: 50,
  trunnionFrontS: 48,
  magwellCenterS: 22,
  magwellFrontS: 48,
  magwellRearS: -2,
  ejPortFrontS: -18,
  ejPortRearS: -82,
  ejPortBotU: -1.5,
  ejPortTopU: 13.0,
  deflectorRearS: -86.5,
  deflectorFrontS: -79.5,
  rearSightS: REAR_SIGHT_S_MM,
  clawFrontS: 14,
  clawRearS: -68,
  receiverRearS: -170,
  endcapRearS: -198,
  buttpadRearCollapsedS: BUTTPAD_REAR_COLLAPSED_S_MM,
  buttpadRearExtendedS: BUTTPAD_REAR_EXTENDED_S_MM,
  stockTravel: EXTENDED_STOCK_TRAVEL_MM * MP5_MM,

  // Vertical stations (local Y = u)
  cockingCenterU: 26.5 * MP5_MM,
  cockingOd: 23.0 * MP5_MM,
  cockingId: 20.0 * MP5_MM,
  barrelInnerOd: 16.0 * MP5_MM,
  magwellExitU: -36.0 * MP5_MM,
  magTopU: 6.0 * MP5_MM,
  magCurveRadius: 308.0 * MP5_MM,
  magCurveAngleRad: (24 * Math.PI) / 180,
  magWidth: 22.0 * MP5_MM,
  magDepth: 44.0 * MP5_MM,
  magCornerR: 2.8 * MP5_MM,

  // SEF lower housing & controls
  lowerFrontS: -6,
  lowerRearS: -170,
  lowerWidth: 32.8 * MP5_MM,
  lowerBottomU: -40.0 * MP5_MM,
  gripRootS: -102,
  gripRootU: -36,
  gripLength: 104,
  gripRakeRad: (19 * Math.PI) / 180,
  triggerPivotS: -42,
  triggerPivotU: -34,
  selectorPivotS: -86,
  selectorPivotU: -28,
} as const;

// Exported anchor constants consumed by weaponRig.ts (single source of truth)
export const PTR_REAR_SIGHT_X = sx(MP5_DIMS.rearSightS);
export const PTR_FRONT_SIGHT_X = sx(MP5_DIMS.frontSightS);
export const PTR_SIGHT_LINE_Y = MP5_DIMS.hob;
export const PTR_REAR_APERTURE_BASE_INNER_R = 0.068;
export const PTR_REAR_APERTURE_WALL = 0.030;
export const PTR_REAR_ENDCAP_MAX_X = sx(MP5_DIMS.endcapRearS);
export const PTR_STOCK_COLLAPSE_TRAVEL = MP5_DIMS.stockTravel;

export interface Ptr9ctRig {
  root: THREE.Group;
  riflePivot: THREE.Group;
  boltCarrier: THREE.Group;
  triggerShoe: THREE.Group;
  selectorLever: THREE.Group;
  magGroup: THREE.Group;
  stockSlide: THREE.Group;
  buttpadGroup: THREE.Group;
  rearCapGroup: THREE.Group;
  rearApertureGroup: THREE.Group;
  muzzleFlashGroup: THREE.Group;
  muzzleFlashMats: THREE.MeshBasicMaterial[];
  muzzleLight: THREE.PointLight;
  casings: THREE.Mesh[];
  smokeMeshes: THREE.Mesh[];
  smokeMats: THREE.MeshBasicMaterial[];
  setRearApertureWidth: (widthScale: number) => void;
  dispose: () => void;
}

// =============================================================================
// PARAMETRIC GEOMETRY HELPERS
// =============================================================================

function buildLoftedGeometry(
  rings: THREE.Vector3[][],
  options: { closeStart?: boolean; closeEnd?: boolean; flipWinding?: boolean } = {},
): THREE.BufferGeometry {
  const { closeStart = false, closeEnd = false, flipWinding = false } = options;
  const ringCount = rings.length;
  const segCount = rings[0].length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < ringCount; i++) {
    const v = ringCount > 1 ? i / (ringCount - 1) : 0;
    for (let j = 0; j <= segCount; j++) {
      const p = rings[i][j % segCount];
      positions.push(p.x, p.y, p.z);
      uvs.push(j / segCount, v);
    }
  }

  const stride = segCount + 1;
  for (let i = 0; i < ringCount - 1; i++) {
    for (let j = 0; j < segCount; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      if (flipWinding) indices.push(a, c, b, a, d, c);
      else indices.push(a, b, c, a, c, d);
    }
  }

  const addCap = (ring: THREE.Vector3[], uvV: number, invert: boolean) => {
    const center = new THREE.Vector3();
    for (let j = 0; j < segCount; j++) center.add(ring[j]);
    center.divideScalar(segCount);
    const ci = positions.length / 3;
    positions.push(center.x, center.y, center.z);
    uvs.push(0.5, 0.5);
    const capBase = positions.length / 3;
    for (let j = 0; j < segCount; j++) {
      positions.push(ring[j].x, ring[j].y, ring[j].z);
      uvs.push(j / segCount, uvV);
    }
    for (let j = 0; j < segCount; j++) {
      const a = capBase + j;
      const b = capBase + ((j + 1) % segCount);
      if (invert) indices.push(ci, b, a);
      else indices.push(ci, a, b);
    }
  };

  if (closeStart) addCap(rings[0], 0, flipWinding);
  if (closeEnd) addCap(rings[ringCount - 1], 1, !flipWinding);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function sampleRoundedRect(
  halfDepth: number,
  halfWidth: number,
  cornerR: number,
  cornerSegs = 5,
): Array<{ d: number; r: number }> {
  const rad = Math.min(cornerR, halfDepth * 0.48, halfWidth * 0.48);
  const pts: Array<{ d: number; r: number }> = [];
  const corners = [
    { cd: halfDepth - rad, cr: halfWidth - rad, a0: 0, a1: Math.PI * 0.5 },
    { cd: -halfDepth + rad, cr: halfWidth - rad, a0: Math.PI * 0.5, a1: Math.PI },
    { cd: -halfDepth + rad, cr: -halfWidth + rad, a0: Math.PI, a1: Math.PI * 1.5 },
    { cd: halfDepth - rad, cr: -halfWidth + rad, a0: Math.PI * 1.5, a1: Math.PI * 2 },
  ];
  for (const c of corners) {
    for (let k = 0; k < cornerSegs; k++) {
      const a = c.a0 + ((c.a1 - c.a0) * k) / cornerSegs;
      pts.push({ d: c.cd + Math.cos(a) * rad, r: c.cr + Math.sin(a) * rad });
    }
  }
  return pts;
}

function mergeBufferGeometriesSimple(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIdx = 0;
  for (const g of geos) {
    totalVerts += g.attributes.position.count;
    totalIdx += g.index ? g.index.count : g.attributes.position.count;
  }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const indices = new Uint32Array(totalIdx);
  let vOffset = 0;
  let iOffset = 0;
  for (const g of geos) {
    positions.set(g.attributes.position.array as Float32Array, vOffset * 3);
    normals.set(g.attributes.normal.array as Float32Array, vOffset * 3);
    if (g.index) {
      const idx = g.index.array;
      for (let i = 0; i < idx.length; i++) indices[iOffset + i] = idx[i] + vOffset;
      iOffset += idx.length;
    } else {
      for (let i = 0; i < g.attributes.position.count; i++) indices[iOffset + i] = i + vOffset;
      iOffset += g.attributes.position.count;
    }
    vOffset += g.attributes.position.count;
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

/**
 * Stamped-steel keyhole/domed upper receiver cross-section in (r, u) plane.
 * When `withRightPort` is true, cleanly cuts out the right-side (+r) ejection
 * port opening (u in [-1.5, +13.0] mm) with real wall thickness folding inward
 * to an internal backing wall (r = +1.5 mm) — zero sky pass-through!
 */
function buildMp5ReceiverShape(withRightPort = false): THREE.Shape {
  const shape = new THREE.Shape();
  const rDome = 14.5 * MP5_MM;
  const uDome = 11.5 * MP5_MM;
  const leftSide = (): Array<[number, number]> => [
    [-13.8 * MP5_MM, -24.0 * MP5_MM],
    [-15.8 * MP5_MM, -21.8 * MP5_MM],
    [-15.8 * MP5_MM, -14.8 * MP5_MM],
    [-16.8 * MP5_MM, -13.0 * MP5_MM],
    [-16.8 * MP5_MM, -11.2 * MP5_MM],
    [-15.0 * MP5_MM, -9.2 * MP5_MM],
    [-15.0 * MP5_MM, 5.2 * MP5_MM],
    [-16.8 * MP5_MM, 7.2 * MP5_MM],
    [-16.8 * MP5_MM, 9.0 * MP5_MM],
    [-15.8 * MP5_MM, 10.6 * MP5_MM],
    [-15.8 * MP5_MM, 13.2 * MP5_MM],
  ];

  shape.moveTo(0, -24.0 * MP5_MM);
  shape.lineTo(13.8 * MP5_MM, -24.0 * MP5_MM);
  shape.lineTo(15.8 * MP5_MM, -21.8 * MP5_MM);
  shape.lineTo(15.8 * MP5_MM, -14.8 * MP5_MM);
  // Smooth rounded stamped sheet-steel lower channel shoulder
  shape.quadraticCurveTo(17.1 * MP5_MM, -13.4 * MP5_MM, 16.9 * MP5_MM, -11.8 * MP5_MM);
  shape.quadraticCurveTo(16.6 * MP5_MM, -10.2 * MP5_MM, 15.0 * MP5_MM, -9.2 * MP5_MM);

  if (withRightPort) {
    // Carve right-side ejection port opening u in [-1.5, +13.0] mm, folding inward >= 14 mm
    shape.lineTo(15.0 * MP5_MM, MP5_DIMS.ejPortBotU * MP5_MM);
    shape.lineTo(1.5 * MP5_MM, MP5_DIMS.ejPortBotU * MP5_MM);
    shape.lineTo(1.5 * MP5_MM, MP5_DIMS.ejPortTopU * MP5_MM);
    shape.lineTo(15.8 * MP5_MM, MP5_DIMS.ejPortTopU * MP5_MM);
    shape.lineTo(15.8 * MP5_MM, 13.2 * MP5_MM);
  } else {
    shape.lineTo(15.0 * MP5_MM, 5.2 * MP5_MM);
    // Smooth rounded stamped sheet-steel upper channel shoulder descending into stock guide
    shape.quadraticCurveTo(16.6 * MP5_MM, 6.2 * MP5_MM, 16.9 * MP5_MM, 7.8 * MP5_MM);
    shape.quadraticCurveTo(17.1 * MP5_MM, 9.4 * MP5_MM, 15.8 * MP5_MM, 10.6 * MP5_MM);
    shape.lineTo(15.8 * MP5_MM, 13.2 * MP5_MM);
  }

  const phiStart = (20 * Math.PI) / 180;
  const phiEnd = (160 * Math.PI) / 180;
  const rEdge = rDome * Math.cos(phiStart);
  const uEdge = uDome + rDome * Math.sin(phiStart);
  shape.bezierCurveTo(15.8 * MP5_MM, 14.8 * MP5_MM, rEdge + 1.1 * MP5_MM, uEdge - 0.7 * MP5_MM, rEdge, uEdge);

  const domeSamples = 56;
  for (let i = 1; i <= domeSamples; i++) {
    const phi = phiStart + ((phiEnd - phiStart) * i) / domeSamples;
    shape.lineTo(rDome * Math.cos(phi), uDome + rDome * Math.sin(phi));
  }

  shape.bezierCurveTo(-rEdge - 1.1 * MP5_MM, uEdge - 0.7 * MP5_MM, -15.8 * MP5_MM, 14.8 * MP5_MM, -15.8 * MP5_MM, 13.2 * MP5_MM);
  // Mirror smooth rounded stamped sheet-steel left shoulders
  shape.quadraticCurveTo(-17.1 * MP5_MM, 9.4 * MP5_MM, -16.9 * MP5_MM, 7.8 * MP5_MM);
  shape.quadraticCurveTo(-16.6 * MP5_MM, 6.2 * MP5_MM, -15.0 * MP5_MM, 5.2 * MP5_MM);
  shape.lineTo(-15.0 * MP5_MM, -9.2 * MP5_MM);
  shape.quadraticCurveTo(-16.6 * MP5_MM, -10.2 * MP5_MM, -16.9 * MP5_MM, -11.8 * MP5_MM);
  shape.quadraticCurveTo(-17.1 * MP5_MM, -13.4 * MP5_MM, -15.8 * MP5_MM, -14.8 * MP5_MM);
  const lPts = leftSide();
  shape.lineTo(lPts[1][0], lPts[1][1]);
  shape.lineTo(lPts[0][0], lPts[0][1]);
  shape.closePath();
  return shape;
}

/** Thick-walled open-arc extruded cylindrical shell for the slotted cocking tube.
 *  Gap angles are measured in the (r, u) plane upward from LEFT (-r = +Z). */
function buildCockingArcShellGeometry(
  outerR: number,
  innerR: number,
  length: number,
  gapLowDeg: number,
  gapHighDeg: number,
  radialSegs = 36,
): THREE.BufferGeometry {
  // In shape (X_s = r, Y_s = u), LEFT (-r) is theta = 180 deg, UP (+u) is 90 deg.
  // Moving UP from LEFT decreases shape angle from 180 deg toward 90 deg.
  // So solid arc starts at (180 - gapLowDeg) going CCW around bottom/right to (180 - gapHighDeg + 360).
  const startRad = ((180 - gapLowDeg) * Math.PI) / 180;
  const endRad = ((540 - gapHighDeg) * Math.PI) / 180;
  const shape = new THREE.Shape();
  for (let i = 0; i <= radialSegs; i++) {
    const a = startRad + ((endRad - startRad) * i) / radialSegs;
    const x = Math.cos(a) * outerR;
    const y = Math.sin(a) * outerR;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  for (let i = radialSegs; i >= 0; i--) {
    const a = startRad + ((endRad - startRad) * i) / radialSegs;
    shape.lineTo(Math.cos(a) * innerR, Math.sin(a) * innerR);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: false,
    curveSegments: 12,
  });
  geo.rotateY(Math.PI * 0.5); // shapeX -> -Z, shapeY -> +Y, shapeZ -> +X (-s)
  return geo;
}

/** Solid curved 30-round stamped-steel MP5 magazine (C.I.P. 9x19mm R = 350 mm arc). */
export function buildMp5CurvedMagGeometry(): {
  bodyGeo: THREE.BufferGeometry;
  flutesGeo: THREE.BufferGeometry;
  floorplateCenter: THREE.Vector3;
  floorplateRotZ: number;
  magVisualCenterLocal: THREE.Vector3;
} {
  const s0 = MP5_DIMS.magwellCenterS;
  const u0 = -36.0;
  const R = 308.0; // ~12% shorter exposed drop while preserving full ~24° curved sweep
  const thetaMax = MP5_DIMS.magCurveAngleRad;
  const halfW = (22.0 * MP5_MM) * 0.5;
  const halfD = (44.0 * MP5_MM) * 0.5; // +35% chord depth matching snug magwell opening
  const cornerR = 2.8 * MP5_MM;
  const profile = sampleRoundedRect(halfD, halfW, cornerR, 6);

  const rings: THREE.Vector3[][] = [];
  const pushStation = (sMm: number, uMm: number, theta: number) => {
    const cx = sx(sMm);
    const cy = uMm * MP5_MM;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const ring: THREE.Vector3[] = [];
    for (let j = profile.length - 1; j >= 0; j--) {
      const { d, r } = profile[j];
      ring.push(new THREE.Vector3(cx - d * cosT, cy + d * sinT, -r));
    }
    rings.push(ring);
  };

  for (let i = 0; i < 4; i++) pushStation(s0, 6.0 + (-36.0 - 6.0) * (i / 4), 0);
  const arcSteps = 24;
  for (let i = 0; i <= arcSteps; i++) {
    const theta = (thetaMax * i) / arcSteps;
    pushStation(s0 + R * (1 - Math.cos(theta)), u0 - R * Math.sin(theta), theta);
  }
  const bodyGeo = buildLoftedGeometry(rings, { closeStart: true, closeEnd: true, flipWinding: true });
  // Scale magazine UVs to physical millimeters along curve arc (U = arc length, V = perimeter)
  {
    const uvAttr = bodyGeo.getAttribute('uv');
    const arcLenMm = 42 + R * thetaMax;
    const perimMm = 2 * (44.0 + 22.0);
    const tileMm = MP5_TILE_MM.brushedSteel;
    for (let i = 0; i < uvAttr.count; i++) {
      const u = uvAttr.getX(i);
      const v = uvAttr.getY(i);
      uvAttr.setXY(i, (v * arcLenMm) / tileMm, (u * perimMm) / tileMm);
    }
    uvAttr.needsUpdate = true;
    bodyGeo.userData.hasCustomPbrUVs = true;
  }

  const buildFluteTube = (side: 1 | -1, dCenterMm: number): THREE.BufferGeometry => {
    const tubeRings: THREE.Vector3[][] = [];
    const rbHalfD = 2.6 * MP5_MM;
    const ribOut = halfW + 1.0 * MP5_MM;
    const ribIn = halfW - 0.35 * MP5_MM;
    for (let i = 1; i <= arcSteps - 1; i++) {
      const theta = (thetaMax * i) / arcSteps;
      const cx = sx(s0 + R * (1 - Math.cos(theta)));
      const cy = (u0 - R * Math.sin(theta)) * MP5_MM;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const sec = [
        { d: dCenterMm * MP5_MM - rbHalfD, r: side * ribIn },
        { d: dCenterMm * MP5_MM - rbHalfD * 0.55, r: side * ribOut },
        { d: dCenterMm * MP5_MM + rbHalfD * 0.55, r: side * ribOut },
        { d: dCenterMm * MP5_MM + rbHalfD, r: side * ribIn },
      ];
      const rr: THREE.Vector3[] = [];
      for (let j = sec.length - 1; j >= 0; j--) {
        rr.push(new THREE.Vector3(cx - sec[j].d * cosT, cy + sec[j].d * sinT, -sec[j].r));
      }
      tubeRings.push(rr);
    }
    return buildLoftedGeometry(tubeRings, { closeStart: true, closeEnd: true, flipWinding: true });
  };

  const fGeos = [
    buildFluteTube(1, 8.4),
    buildFluteTube(1, -8.4),
    buildFluteTube(-1, 8.4),
    buildFluteTube(-1, -8.4),
  ];
  const flutesGeo = mergeBufferGeometriesSimple(fGeos);
  fGeos.forEach((g) => g.dispose());

  const floorplateCenter = new THREE.Vector3(
    sx(s0 + R * (1 - Math.cos(thetaMax))),
    (u0 - R * Math.sin(thetaMax)) * MP5_MM,
    0,
  );
  const midTheta = thetaMax * 0.52;
  const magVisualCenterLocal = new THREE.Vector3(
    sx(s0 + R * (1 - Math.cos(midTheta))),
    (u0 - R * Math.sin(midTheta)) * MP5_MM,
    0,
  );
  return { bodyGeo, flutesGeo, floorplateCenter, floorplateRotZ: thetaMax, magVisualCenterLocal };
}

/** Sample a point on the wide teardrop "Tropical" handguard cross-section in (r, u). */
function sampleTropicalPoint(t: number, thetaRad: number, insetMm: number): { r: number; u: number } {
  const noseCurve = t > 0.80 ? Math.pow((t - 0.80) / 0.20, 1.55) : 0;
  const widthScale = 1.0 - 0.07 * t - 0.20 * noseCurve;
  const bellyDrop = (-29.0 + 2.8 * t + 7.2 * noseCurve) * MP5_MM;
  const topLip = (15.2 - 1.2 * noseCurve) * MP5_MM;
  const halfBotW = (21.2 * widthScale - insetMm) * MP5_MM;
  const halfTopW = (13.8 * widthScale - insetMm * 0.72) * MP5_MM;
  const midU = (topLip + bellyDrop) * 0.5;
  const halfH = (topLip - bellyDrop) * 0.5 - insetMm * MP5_MM;
  const sinA = Math.sin(thetaRad);
  const cosA = Math.cos(thetaRad);
  const topPinch = THREE.MathUtils.clamp((sinA + 0.15) / 1.15, 0, 1);
  const localHalfW = THREE.MathUtils.lerp(halfBotW, halfTopW, Math.pow(topPinch, 1.3));
  return {
    r: Math.sign(cosA) * Math.pow(Math.abs(cosA), 0.78) * localHalfW,
    u: midU + Math.sign(sinA) * Math.pow(Math.abs(sinA), 0.82) * halfH,
  };
}

/** Build a smooth curved hollow patch split into outer+edge (pebble PA6-GF) and inner (dark cavity). */
function buildCurvedShellPatch(
  s0: number,
  s1: number,
  deg0: number,
  deg1: number,
  wallT: number,
  sSteps: number,
  tSteps: number,
  insetExtraMm = 0,
): { outer: THREE.BufferGeometry; inner: THREE.BufferGeometry } {
  const sSpan = MP5_DIMS.handguardFrontS - MP5_DIMS.handguardRearS;
  const ptAt = (sMm: number, deg: number, insetMm: number): THREE.Vector3 => {
    const t = THREE.MathUtils.clamp((sMm - MP5_DIMS.handguardRearS) / sSpan, 0, 1);
    const p = sampleTropicalPoint(t, (deg * Math.PI) / 180, insetMm);
    return new THREE.Vector3(sx(sMm), p.u, -p.r);
  };

  const outPos: number[] = [];
  const outUv: number[] = [];
  const outIdx: number[] = [];
  const inPos: number[] = [];
  const inUv: number[] = [];
  const inIdx: number[] = [];

  const pushGrid = (
    posArr: number[],
    uvArr: number[],
    idxArr: number[],
    insetMm: number,
    flip: boolean,
  ) => {
    const base = posArr.length / 3;
    for (let i = 0; i <= sSteps; i++) {
      const s = s0 + ((s1 - s0) * i) / sSteps;
      for (let j = 0; j <= tSteps; j++) {
        const deg = deg0 + ((deg1 - deg0) * j) / tSteps;
        const v = ptAt(s, deg, insetMm);
        posArr.push(v.x, v.y, v.z);
        // Physical millimeter arc-length UV projection (tile = 18 mm => ~60 pebbles across 42 mm guard!)
        uvArr.push(s / MP5_TILE_MM.pebble, ((deg * Math.PI) / 180) * (19.5 / MP5_TILE_MM.pebble));
      }
    }
    const stride = tSteps + 1;
    for (let i = 0; i < sSteps; i++) {
      for (let j = 0; j < tSteps; j++) {
        const a = base + i * stride + j;
        const b = base + (i + 1) * stride + j;
        const c = base + (i + 1) * stride + (j + 1);
        const d = base + i * stride + (j + 1);
        if (flip) idxArr.push(a, c, b, a, d, c);
        else idxArr.push(a, b, c, a, c, d);
      }
    }
  };

  // Verified right-handed Jacobian: (s, deg, radialOut) -> (sx(s), u, -r) has det = +1
  pushGrid(outPos, outUv, outIdx, insetExtraMm, false); // outer pebble wall
  pushGrid(inPos, inUv, inIdx, wallT + insetExtraMm, true); // inner dark cavity wall

  // Cap the 4 edge boundaries on the outer patch so vents show real 3.0 mm solid polymer thickness
  const capEdge = (steps: number, sampleFn: (k: number) => { s: number; deg: number }, flip: boolean) => {
    const base = outPos.length / 3;
    for (let k = 0; k <= steps; k++) {
      const { s, deg } = sampleFn(k);
      const vo = ptAt(s, deg, insetExtraMm);
      const vi = ptAt(s, deg, wallT + insetExtraMm);
      outPos.push(vo.x, vo.y, vo.z, vi.x, vi.y, vi.z);
      const arcCoord = (s + deg * 0.32) / MP5_TILE_MM.pebble;
      outUv.push(arcCoord, 0, arcCoord, wallT / MP5_TILE_MM.pebble);
    }
    for (let k = 0; k < steps; k++) {
      const o0 = base + k * 2;
      const i0 = o0 + 1;
      const o1 = o0 + 2;
      const i1 = o0 + 3;
      if (flip) outIdx.push(o0, i1, i0, o0, o1, i1);
      else outIdx.push(o0, i0, i1, o0, i1, o1);
    }
  };
  capEdge(sSteps, (k) => ({ s: s0 + ((s1 - s0) * k) / sSteps, deg: deg0 }), true);
  capEdge(sSteps, (k) => ({ s: s0 + ((s1 - s0) * k) / sSteps, deg: deg1 }), false);
  capEdge(tSteps, (k) => ({ s: s0, deg: deg0 + ((deg1 - deg0) * k) / tSteps }), false);
  capEdge(tSteps, (k) => ({ s: s1, deg: deg0 + ((deg1 - deg0) * k) / tSteps }), true);

  const outer = new THREE.BufferGeometry();
  outer.setAttribute('position', new THREE.Float32BufferAttribute(outPos, 3));
  outer.setAttribute('uv', new THREE.Float32BufferAttribute(outUv, 2));
  outer.setIndex(outIdx);
  outer.computeVertexNormals();
  outer.userData.hasCustomPbrUVs = true;

  const inner = new THREE.BufferGeometry();
  inner.setAttribute('position', new THREE.Float32BufferAttribute(inPos, 3));
  inner.setAttribute('uv', new THREE.Float32BufferAttribute(inUv, 2));
  inner.setIndex(inIdx);
  inner.computeVertexNormals();
  inner.userData.hasCustomPbrUVs = true;

  return { outer, inner };
}

/** Build a smooth perforated band split cleanly around real punched stadium vent cutouts (ZERO diagonal earcut creases!). */
function buildSlottedBand(
  sRear: number,
  sFront: number,
  degMin: number,
  degMax: number,
  wallT: number,
  slots: Array<{ sCenter: number; lenMm: number; degWidth: number }>,
): Array<{ outer: THREE.BufferGeometry; inner: THREE.BufferGeometry }> {
  const parts: Array<{ outer: THREE.BufferGeometry; inner: THREE.BufferGeometry }> = [];
  const degMid = (degMin + degMax) * 0.5;
  const sorted = [...slots].sort((a, b) => a.sCenter - b.sCenter);
  let cursor = sRear;

  for (const sl of sorted) {
    const a = sl.sCenter - sl.lenMm * 0.5;
    const b = sl.sCenter + sl.lenMm * 0.5;
    if (a > cursor + 0.2) {
      parts.push(buildCurvedShellPatch(cursor, a, degMin, degMax, wallT, 4, 5));
    }
    const dLow = degMid - sl.degWidth * 0.5;
    const dHigh = degMid + sl.degWidth * 0.5;
    // Lower & upper solid rails flanking the open punched slot (exposes dark round steel barrel inside!)
    parts.push(buildCurvedShellPatch(a, b, degMin, dLow, wallT, 4, 2));
    parts.push(buildCurvedShellPatch(a, b, dHigh, degMax, wallT, 4, 2));

    // Curved rounded-corner fillets softening each end of the stadium slot (4 smooth corner gussets)
    const capLen = 2.6;
    for (const [sEdge, dir] of [[a, 1], [b, -1]] as const) {
      for (const [dEdge, dDir] of [[dLow, 1], [dHigh, -1]] as const) {
        const sInner = sEdge + dir * capLen;
        const dInner = dEdge + dDir * (sl.degWidth * 0.34);
        const sA = Math.min(sEdge, sInner);
        const sB = Math.max(sEdge, sInner);
        const dA = Math.min(dEdge, dInner);
        const dB = Math.max(dEdge, dInner);
        parts.push(buildCurvedShellPatch(sA, sB, dA, dB, wallT, 1, 1, 0.08));
      }
    }
    cursor = b;
  }
  if (sFront > cursor + 0.2) {
    parts.push(buildCurvedShellPatch(cursor, sFront, degMin, degMax, wallT, 5, 5));
  }
  return parts;
}

/** Merge BufferGeometries preserving UV coordinates for custom millimeter-scaled lofts. */
function mergeBufferGeometriesWithUv(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIdx = 0;
  for (const g of geos) {
    totalVerts += g.attributes.position.count;
    totalIdx += g.index ? g.index.count : g.attributes.position.count;
  }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const indices = new Uint32Array(totalIdx);
  let vOffset = 0;
  let iOffset = 0;
  for (const g of geos) {
    positions.set(g.attributes.position.array as Float32Array, vOffset * 3);
    normals.set(g.attributes.normal.array as Float32Array, vOffset * 3);
    const uvAttr = g.attributes.uv;
    if (uvAttr) uvs.set(uvAttr.array as Float32Array, vOffset * 2);
    if (g.index) {
      const idx = g.index.array;
      for (let i = 0; i < idx.length; i++) indices[iOffset + i] = idx[i] + vOffset;
      iOffset += idx.length;
    } else {
      for (let i = 0; i < g.attributes.position.count; i++) indices[iOffset + i] = i + vOffset;
      iOffset += g.attributes.position.count;
    }
    vOffset += g.attributes.position.count;
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  merged.userData.hasCustomPbrUVs = true;
  return merged;
}

/**
 * Wide hollow teardrop "Tropical" handguard shell with REAL punched-through
 * chimney-convection vents (NO internal steel heat shield — authentic MP5 spec!).
 * Separates outer pebble PA6-GF shell from deep shadowed hkCavityDark interior walls.
 */
function buildTropicalHandguardGeometry(): {
  outerGeo: THREE.BufferGeometry;
  innerGeo: THREE.BufferGeometry;
} {
  const sRear = MP5_DIMS.handguardRearS;
  const sFront = MP5_DIMS.handguardFrontS;
  const wallT = 3.0;
  const outerGeos: THREE.BufferGeometry[] = [];
  const innerGeos: THREE.BufferGeometry[] = [];

  const pushPatch = (p: { outer: THREE.BufferGeometry; inner: THREE.BufferGeometry }) => {
    outerGeos.push(p.outer);
    innerGeos.push(p.inner);
  };

  // 1. Solid smooth curved palm panels (subtle tactile recess feel on central grip cheeks)
  pushPatch(buildCurvedShellPatch(sRear, sFront, -34, 34, wallT, 18, 14, 0.0)); // right palm
  pushPatch(buildCurvedShellPatch(sRear, sFront, 146, 214, wallT, 18, 14, 0.0)); // left palm

  // 2. Solid top crest bridge (tucked snugly under cocking tube) & bottom keel bridge
  pushPatch(buildCurvedShellPatch(sRear, sFront, 62, 118, wallT, 14, 10, 0.0));
  pushPatch(buildCurvedShellPatch(sRear, sFront, 242, 298, wallT, 14, 10, 0.0));

  // 3. Upper-shoulder hot-air exhaust vents (3 per side right below cocking tube!)
  const upperSlots = [
    { sCenter: 94, lenMm: 19.5, degWidth: 16.0 },
    { sCenter: 128, lenMm: 19.5, degWidth: 16.0 },
    { sCenter: 162, lenMm: 19.5, degWidth: 16.0 },
  ];
  buildSlottedBand(sRear, sFront, 34, 62, wallT, upperSlots).forEach(pushPatch);
  buildSlottedBand(sRear, sFront, 118, 146, wallT, upperSlots).forEach(pushPatch);

  // 4. Lower-flank cool-air intake vents (3 per side!)
  const lowerSlots = [
    { sCenter: 102, lenMm: 16.5, degWidth: 16.0 },
    { sCenter: 136, lenMm: 16.5, degWidth: 16.0 },
    { sCenter: 170, lenMm: 16.5, degWidth: 16.0 },
  ];
  buildSlottedBand(sRear, sFront, -62, -34, wallT, lowerSlots).forEach(pushPatch);
  buildSlottedBand(sRear, sFront, 214, 242, wallT, lowerSlots).forEach(pushPatch);

  // 5. Smooth rounded front nose lip wrapping cleanly around 16 mm barrel with >= 4 mm radial air gap
  const noseRings: THREE.Vector3[][] = [];
  const noseSegs = 40;
  for (const [sOff, inset] of [[-0.5, 0], [1.2, 0.7], [2.4, 2.0], [1.5, 3.0]] as const) {
    const x = sx(sFront + sOff);
    const ring: THREE.Vector3[] = [];
    for (let j = 0; j < noseSegs; j++) {
      const a = (j / noseSegs) * Math.PI * 2;
      const p = sampleTropicalPoint(1, a, inset);
      ring.push(new THREE.Vector3(x, p.u, -p.r));
    }
    noseRings.push(ring);
  }
  const noseGeo = buildLoftedGeometry(noseRings, { closeStart: false, closeEnd: false, flipWinding: false });
  normalizeCylindricalUVs(noseGeo, MP5_TILE_MM.pebble * MP5_MM, 'x', -4.0 * MP5_MM, 0, 18.0 * MP5_MM);
  outerGeos.push(noseGeo);

  const outerGeo = mergeBufferGeometriesWithUv(outerGeos);
  const innerGeo = mergeBufferGeometriesWithUv(innerGeos);
  outerGeos.forEach((g) => g.dispose());
  innerGeos.forEach((g) => g.dispose());
  return { outerGeo, innerGeo };
}

/** Ergonomic contoured HK SEF pistol grip lofted as a superellipse (n = 2.6), 19° rearward sweep. */
function buildErgonomicGripGeometry(): THREE.BufferGeometry {
  const s0 = MP5_DIMS.gripRootS;
  const u0 = MP5_DIMS.gripRootU;
  const Lg = MP5_DIMS.gripLength;
  const alpha = MP5_DIMS.gripRakeRad;
  const invN = 2 / 2.6;
  const stations = 20;
  const radialSegs = 36;

  const sampleProfile = (t: number, stops: Array<[number, number]>): number => {
    if (t <= stops[0][0]) return stops[0][1];
    for (let i = 0; i < stops.length - 1; i++) {
      const [t0, v0] = stops[i];
      const [t1, v1] = stops[i + 1];
      if (t <= t1) {
        const u = (t - t0) / (t1 - t0);
        return v0 + (v1 - v0) * (u * u * (3 - 2 * u));
      }
    }
    return stops[stops.length - 1][1];
  };

  const aStops: Array<[number, number]> = [
    [0.0, 13.6], [0.14, 13.0], [0.35, 15.2], [0.54, 16.2], [0.76, 15.6], [0.92, 14.8], [1.0, 13.6],
  ];
  // ~+15% front-to-back grip depth with wider flared upper neck merging smoothly into lower chassis
  const bStops: Array<[number, number]> = [
    [0.0, 31.5], [0.12, 27.6], [0.26, 25.0], [0.48, 27.2], [0.78, 28.6], [0.92, 29.8], [1.0, 27.8],
  ];

  const cosA = Math.cos(alpha);
  const sinA = Math.sin(alpha);
  const rings: THREE.Vector3[][] = [];
  for (let i = 0; i <= stations; i++) {
    const t = i / stations;
    // Gentle convex palm-swell backstrap bow
    const rearBowMm = -3.8 * Math.sin(Math.PI * t);
    const cx = sx(s0 - Lg * sinA * t + rearBowMm * 0.55);
    const cy = (u0 - Lg * cosA * t) * MP5_MM;
    const aMm = sampleProfile(t, aStops);
    const bMm = sampleProfile(t, bStops);
    const tiltFactor = t > 0.85 ? ((t - 0.85) / 0.15) * 0.45 : 0;
    const localSin = sinA * (1 - tiltFactor);
    const localCos = Math.cos(Math.asin(localSin));

    const ring: THREE.Vector3[] = [];
    for (let j = 0; j < radialSegs; j++) {
      const phi = (j / radialSegs) * Math.PI * 2;
      const cosP = Math.cos(phi);
      const sinP = Math.sin(phi);
      let rMm = Math.sign(cosP) * Math.pow(Math.abs(cosP), invN) * aMm;
      let dsMm = Math.sign(sinP) * Math.pow(Math.abs(sinP), invN) * bMm;
      // Smooth concave front undercut fillet flowing upward into trigger guard rear bow
      if (t <= 0.28 && sinP > 0) {
        const uFillet = 1 - t / 0.28;
        dsMm += Math.pow(uFillet, 2.0) * 8.5 * sinP;
      }
      // Smooth flared rear beavertail tang sweeping upward toward lower receiver tail
      if (t <= 0.30 && sinP < 0) {
        const uTail = 1 - t / 0.30;
        dsMm += Math.pow(uTail, 1.85) * 18.0 * sinP;
      }
      if (t <= 0.22 && sinP < 0.1 && sinP > -0.85) {
        rMm += Math.sign(cosP) * 1.4 * Math.sin((t / 0.22) * Math.PI) * Math.abs(cosP);
      }
      ring.push(new THREE.Vector3(cx - dsMm * MP5_MM * localCos, cy - dsMm * MP5_MM * localSin, -rMm * MP5_MM));
    }
    rings.push(ring);
  }
  const gripGeo = buildLoftedGeometry(rings, { closeStart: true, closeEnd: true, flipWinding: false });
  // Smooth millimeter-scale wrap UVs around the ergonomic superellipse pistol grip
  {
    const uvAttr = gripGeo.getAttribute('uv');
    const perimMm = 128; // average superellipse circumference (~4 x 32 mm)
    const tileMm = MP5_TILE_MM.pebble;
    for (let i = 0; i < uvAttr.count; i++) {
      const u = uvAttr.getX(i);
      const v = uvAttr.getY(i);
      uvAttr.setXY(i, (u * perimMm) / tileMm, (v * Lg) / tileMm);
    }
    uvAttr.needsUpdate = true;
    gripGeo.userData.hasCustomPbrUVs = true;
  }
  return gripGeo;
}

function buildClawLugGeometry(length: number, width: number, height: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const sink = 1.2 * MP5_MM;
  s.moveTo(-sink, -width * 0.42);
  s.lineTo(height * 0.35, -width * 0.50);
  s.lineTo(height, -width * 0.22);
  s.lineTo(height, width * 0.50);
  s.lineTo(-sink, width * 0.50);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: length,
    bevelEnabled: true,
    bevelThickness: 0.45 * MP5_MM,
    bevelSize: 0.35 * MP5_MM,
    bevelSegments: 2,
  });
  geo.rotateY(Math.PI * 0.5);
  geo.translate(-length * 0.5, 0, 0);
  geo.rotateX(Math.PI * 0.5);
  return geo;
}

export function buildPtr9ct(mats: RifleMaterials, isSoftwareGl: boolean): Ptr9ctRig {
  const geometries: THREE.BufferGeometry[] = [];
  const extraMats: THREE.Material[] = [];
  const track = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const makeMesh = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    castShadow = true,
    receiveShadow = true,
  ): THREE.Mesh => {
    track(geo);
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = !isSoftwareGl && castShadow;
    m.receiveShadow = !isSoftwareGl && receiveShadow;
    return m;
  };

  // Authentic HK MP5A3 multi-material PBR palette (cloned per weapon for vertex-color AO safety!)
  const matteSteel = mats.hkEnamelSteel;
  const darkSteel = mats.hkPhosphateSteel;
  const polymer = mats.hkPolymerPebble;
  const polymerSmooth = mats.hkPolymerSmooth;
  const magSteel = mats.hkMagSteel;
  const stockRailSteel = mats.hkStockRailSteel;
  const boltSteel = mats.hkBoltSteel;
  const cavityDark = mats.hkCavityDark;
  const innerBoreDark = mats.innerBoreDark;
  const whitePaintMat = mats.paintWhite;
  const redPaintMat = mats.paintRed;
  const tritiumMat = mats.tritiumGlow;

  /** Helper: authentic captive transverse push-pin with dark recessed seat ring & concave dimple. */
  const buildCaptivePin = (diamMm: number, spanMm: number): THREE.Group => {
    const g = new THREE.Group();
    const rad = (diamMm * MP5_MM) * 0.5;
    const span = spanMm * MP5_MM;
    const shaft = makeMesh(new THREE.CylinderGeometry(rad, rad, span + 2.4 * MP5_MM, 16), mats.stockStrutSteel);
    shaft.rotation.x = Math.PI * 0.5;
    g.add(shaft);
    for (const side of [1, -1] as const) {
      const seat = makeMesh(
        new THREE.CylinderGeometry(rad + 0.45 * MP5_MM, rad + 0.45 * MP5_MM, 0.7 * MP5_MM, 16),
        mats.darkRecess,
        false,
        false,
      );
      seat.rotation.x = Math.PI * 0.5;
      seat.position.z = side * (span * 0.5 + 0.1 * MP5_MM);
      g.add(seat);
      const cap = makeMesh(
        new THREE.CylinderGeometry(rad * 0.86, rad, 0.9 * MP5_MM, 16),
        mats.stockStrutSteel,
      );
      cap.rotation.x = Math.PI * 0.5;
      cap.position.z = side * (span * 0.5 + 1.15 * MP5_MM);
      g.add(cap);
      const dimple = makeMesh(
        new THREE.CylinderGeometry(rad * 0.42, rad * 0.42, 0.35 * MP5_MM, 12),
        darkSteel,
        false,
        false,
      );
      dimple.rotation.x = Math.PI * 0.5;
      dimple.position.z = side * (span * 0.5 + 1.52 * MP5_MM);
      g.add(dimple);
    }
    return g;
  };

  const root = new THREE.Group();
  const riflePivot = new THREE.Group();
  root.add(riflePivot);

  // =========================================================================
  // 1. BARREL, 3-LUG MUZZLE (12/4/8), RECESSED CROWN & 6-GROOVE RH RIFLING
  // =========================================================================
  const barrelGroup = new THREE.Group();
  barrelGroup.name = 'Mp5BarrelGroup';

  // Dedicated satin-slate inner barrel material so the barrel catches rim sheen inside Tropical handguard slots!
  const innerBarrelSteel = new THREE.MeshStandardMaterial({
    color: 0x5f6670,
    metalness: 0.65,
    roughness: 0.34,
    envMapIntensity: 1.55,
  });
  innerBarrelSteel.userData.skipWeaponAO = true;
  extraMats.push(innerBarrelSteel);

  const innerLen = MP5_DIMS.barrelTipStartS * MP5_MM;
  const mainBarrel = makeMesh(
    new THREE.CylinderGeometry(MP5_DIMS.barrelInnerOd * 0.5, MP5_DIMS.barrelInnerOd * 0.5, innerLen, 28),
    innerBarrelSteel,
    false,
    true,
  );
  mainBarrel.rotation.z = Math.PI * 0.5;
  mainBarrel.position.set(sx(MP5_DIMS.barrelTipStartS * 0.5), 0, 0);
  barrelGroup.add(mainBarrel);

  // Clean 0.8 mm beveled transition shoulder from 16.0 mm barrel OD to 15.0 mm 3-lug journal
  const tipLen = (MP5_DIMS.muzzleS - MP5_DIMS.barrelTipStartS) * MP5_MM;
  const tipRadius = MP5_DIMS.muzzleOd * 0.5; // 7.5 mm
  const boreR = MP5_DIMS.boreId * 0.5; // 4.5 mm
  const tipGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(boreR, 0),
      new THREE.Vector2(MP5_DIMS.barrelInnerOd * 0.5, 0),
      new THREE.Vector2(tipRadius, 0.8 * MP5_MM), // crisp 0.8 mm step shoulder
      new THREE.Vector2(tipRadius, tipLen - 0.5 * MP5_MM),
      new THREE.Vector2(tipRadius - 0.5 * MP5_MM, tipLen), // 0.5 mm outer rim bevel
      new THREE.Vector2(boreR + 1.2 * MP5_MM, tipLen), // flat muzzle face
      new THREE.Vector2(boreR, tipLen - 1.2 * MP5_MM), // crisp 1.2 mm recessed concave target crown!
      new THREE.Vector2(boreR, tipLen - 22.0 * MP5_MM),
    ],
    36,
  );
  tipGeo.rotateZ(Math.PI * 0.5);
  const muzzleTip = makeMesh(tipGeo, darkSteel);
  muzzleTip.position.set(sx(MP5_DIMS.barrelTipStartS), 0, 0);
  barrelGroup.add(muzzleTip);

  // Chamfered 3-lug bayonet mount (12 / 4 / 8 o'clock, 0.45 mm x 45° bevels, 3.0 mm clean nose past lugs!)
  const lugShape = new THREE.Shape();
  const lugHalfW = 1.9 * MP5_MM; // 3.8 mm wide
  const lugH = 2.6 * MP5_MM; // sinks 1.1 mm into journal, protrudes 1.5 mm proud!
  lugShape.moveTo(-lugHalfW, -1.1 * MP5_MM);
  lugShape.lineTo(lugHalfW, -1.1 * MP5_MM);
  lugShape.lineTo(lugHalfW, lugH - 1.55 * MP5_MM);
  lugShape.lineTo(lugHalfW - 0.45 * MP5_MM, lugH - 1.1 * MP5_MM);
  lugShape.lineTo(-lugHalfW + 0.45 * MP5_MM, lugH - 1.1 * MP5_MM);
  lugShape.lineTo(-lugHalfW, lugH - 1.55 * MP5_MM);
  lugShape.closePath();
  const lugGeo = new THREE.ExtrudeGeometry(lugShape, {
    depth: 3.6 * MP5_MM,
    bevelEnabled: true,
    bevelThickness: 0.45 * MP5_MM,
    bevelSize: 0.35 * MP5_MM,
    bevelSegments: 2,
  });
  lugGeo.rotateY(Math.PI * 0.5);
  lugGeo.translate(-1.8 * MP5_MM, 0, 0);
  track(lugGeo);
  for (let i = 0; i < 3; i++) {
    const angle = (i * Math.PI * 2) / 3; // 12 / 4 / 8 o'clock
    const lug = new THREE.Mesh(lugGeo, darkSteel);
    lug.position.set(sx(249.75), Math.cos(angle) * tipRadius, -Math.sin(angle) * tipRadius);
    lug.rotation.x = angle;
    lug.castShadow = !isSoftwareGl;
    lug.receiveShadow = !isSoftwareGl;
    barrelGroup.add(lug);
  }

  // Deep pitch-black inner bore shaft (>= 34 mm depth, sealed rear cap -> zero light leak!)
  const boreDepthMm = 34;
  const boreHole = makeMesh(
    new THREE.CylinderGeometry(boreR - 0.1 * MP5_MM, boreR - 0.1 * MP5_MM, boreDepthMm * MP5_MM, 24),
    innerBoreDark,
    false,
    false,
  );
  boreHole.rotation.z = Math.PI * 0.5;
  boreHole.position.set(sx(MP5_DIMS.muzzleS - boreDepthMm * 0.5 - 1.0), 0, 0);
  barrelGroup.add(boreHole);

  // Lightweight 6-groove Right-Hand Helical Rifling Illusion (1:250 mm RH twist => 26° over outer 18 mm!)
  const rifleLenMm = 18;
  const twistRad = (26 * Math.PI) / 180;
  for (let g = 0; g < 6; g++) {
    const baseAngle = (g * Math.PI * 2) / 6;
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 8; k++) {
      const f = k / 8;
      const sPos = MP5_DIMS.muzzleS - 1.2 - rifleLenMm * f;
      const ang = baseAngle - twistRad * f; // right-hand twist moving toward muzzle
      const rLand = boreR - 0.22 * MP5_MM;
      pts.push(new THREE.Vector3(sx(sPos), Math.cos(ang) * rLand, -Math.sin(ang) * rLand));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const landGeo = new THREE.TubeGeometry(curve, 10, 0.34 * MP5_MM, 5, false);
    const landMesh = makeMesh(landGeo, mats.stockStrutSteel, false, false);
    barrelGroup.add(landMesh);
  }
  riflePivot.add(barrelGroup);

  // =========================================================================
  // 2. SLOTTED COCKING TUBE, HK-SLAP LOCK NOTCH & DARK INNER SUPPORT SLEEVE
  // =========================================================================
  const cockingGroup = new THREE.Group();
  cockingGroup.name = 'Mp5CockingTubeGroup';
  const cockOuterR = MP5_DIMS.cockingOd * 0.5; // 11.5 mm
  const cockInnerR = MP5_DIMS.cockingId * 0.5; // 10.0 mm
  const cockY = MP5_DIMS.cockingCenterU;

  // Rear solid collar (s = 48 -> 126 mm)
  const rearColLen = (MP5_DIMS.cockingSlotRearS - MP5_DIMS.cockingTubeStartS) * MP5_MM;
  const rearCol = makeMesh(new THREE.CylinderGeometry(cockOuterR, cockOuterR, rearColLen, 28), matteSteel);
  rearCol.rotation.z = Math.PI * 0.5;
  rearCol.position.set(sx((MP5_DIMS.cockingTubeStartS + MP5_DIMS.cockingSlotRearS) * 0.5), cockY, 0);
  cockingGroup.add(rearCol);

  // Rear HK-slap upward lock notch shell (s = 126 -> 140 mm, gap rises to +86 deg!)
  const notchLen = (MP5_DIMS.cockingNotchFrontS - MP5_DIMS.cockingSlotRearS) * MP5_MM;
  const notchShell = makeMesh(
    buildCockingArcShellGeometry(cockOuterR, cockInnerR, notchLen, -5.4, 84.0, 32),
    matteSteel,
  );
  notchShell.position.set(sx(MP5_DIMS.cockingNotchFrontS), cockY, 0);
  cockingGroup.add(notchShell);

  // Slotted main travel shell (s = 140 -> 198 mm, 8.0 mm wide gap centered +15 deg left-up)
  const slotLen = (MP5_DIMS.cockingSlotFrontS - MP5_DIMS.cockingNotchFrontS) * MP5_MM;
  const slotShell = makeMesh(
    buildCockingArcShellGeometry(cockOuterR, cockInnerR, slotLen, -5.4, 35.4, 32),
    matteSteel,
  );
  slotShell.position.set(sx(MP5_DIMS.cockingSlotFrontS), cockY, 0);
  cockingGroup.add(slotShell);

  // Dark cylindrical inner support sleeve spanning entire slot + notch (ZERO sky pass-through!)
  const innerSleeveLen = (204 - 120) * MP5_MM;
  const innerSleeve = makeMesh(
    new THREE.CylinderGeometry(9.2 * MP5_MM, 9.2 * MP5_MM, innerSleeveLen, 24),
    cavityDark,
    false,
    false,
  );
  innerSleeve.rotation.z = Math.PI * 0.5;
  innerSleeve.position.set(sx(162), cockY, 0);
  cockingGroup.add(innerSleeve);

  // Front solid collar (s = 198 -> 225 mm)
  const frontColLen = (225 - MP5_DIMS.cockingSlotFrontS) * MP5_MM;
  const frontCol = makeMesh(new THREE.CylinderGeometry(cockOuterR, cockOuterR, frontColLen, 28), matteSteel);
  frontCol.rotation.z = Math.PI * 0.5;
  frontCol.position.set(sx((MP5_DIMS.cockingSlotFrontS + 225) * 0.5), cockY, 0);
  cockingGroup.add(frontCol);

  // Smooth rounded front cap (s = 224 -> 232 mm)
  const capLathe = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0, 8 * MP5_MM),
      new THREE.Vector2(cockOuterR * 0.58, 7.6 * MP5_MM),
      new THREE.Vector2(cockOuterR * 0.92, 5.2 * MP5_MM),
      new THREE.Vector2(cockOuterR, 0),
    ],
    24,
  );
  capLathe.rotateZ(Math.PI * 0.5);
  const cockingCap = makeMesh(capLathe, darkSteel);
  cockingCap.position.set(sx(224), cockY, 0);
  cockingGroup.add(cockingCap);

  // Front trunnion bridge sleeves
  const trunnionSleeve = makeMesh(new THREE.CylinderGeometry(15.2 * MP5_MM, 15.8 * MP5_MM, 14 * MP5_MM, 28), matteSteel);
  trunnionSleeve.rotation.z = Math.PI * 0.5;
  trunnionSleeve.position.set(sx(MP5_DIMS.trunnionFrontS), MP5_DIMS.domeCenterU, 0);
  cockingGroup.add(trunnionSleeve);

  const barrelTrunnionCollar = makeMesh(new THREE.CylinderGeometry(12.5 * MP5_MM, 13.5 * MP5_MM, 16 * MP5_MM, 24), darkSteel);
  barrelTrunnionCollar.rotation.z = Math.PI * 0.5;
  barrelTrunnionCollar.position.set(sx(MP5_DIMS.trunnionFrontS), 0, 0);
  cockingGroup.add(barrelTrunnionCollar);

  const handleGroup = new THREE.Group();
  handleGroup.visible = false;
  riflePivot.add(handleGroup);
  riflePivot.add(cockingGroup);

  // =========================================================================
  // 3. WAISTED FIGURE-8 TRIPLE FRAME, SLING EYE & 18 mm HOODED FRONT SIGHT
  // =========================================================================
  const fstGroup = new THREE.Group();
  fstGroup.name = 'Mp5FrontSightTower';
  fstGroup.position.set(sx(MP5_DIMS.frontSightS), 0, 0);

  // Waisted hourglass vertical bridge web linking cocking-tube collar (27.5 mm OD) & barrel collar (20.5 mm OD)
  const webShape = new THREE.Shape();
  webShape.moveTo(-8.5 * MP5_MM, -6.0 * MP5_MM);
  webShape.lineTo(8.5 * MP5_MM, -6.0 * MP5_MM);
  webShape.quadraticCurveTo(6.4 * MP5_MM, 12.0 * MP5_MM, 8.8 * MP5_MM, 26.5 * MP5_MM);
  webShape.lineTo(7.4 * MP5_MM, 46.5 * MP5_MM);
  webShape.lineTo(-7.4 * MP5_MM, 46.5 * MP5_MM);
  webShape.lineTo(-8.8 * MP5_MM, 26.5 * MP5_MM);
  webShape.quadraticCurveTo(-6.4 * MP5_MM, 12.0 * MP5_MM, -8.5 * MP5_MM, -6.0 * MP5_MM);
  webShape.closePath();
  const fstWeb = makeMesh(
    new THREE.ExtrudeGeometry(webShape, {
      depth: 9.0 * MP5_MM,
      bevelEnabled: true,
      bevelThickness: 1.0 * MP5_MM,
      bevelSize: 0.9 * MP5_MM,
      bevelSegments: 2,
    }),
    darkSteel,
  );
  fstWeb.position.z = -4.5 * MP5_MM;
  fstGroup.add(fstWeb);

  // Lower barrel collar (20.5 mm OD wrapping 16.0 mm barrel, chamfered front/rear)
  const lowerCollarGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(8.0 * MP5_MM, 0),
      new THREE.Vector2(9.65 * MP5_MM, 0),
      new THREE.Vector2(10.25 * MP5_MM, 0.6 * MP5_MM),
      new THREE.Vector2(10.25 * MP5_MM, 18.4 * MP5_MM),
      new THREE.Vector2(9.65 * MP5_MM, 19.0 * MP5_MM),
      new THREE.Vector2(8.0 * MP5_MM, 19.0 * MP5_MM),
    ],
    28,
  );
  lowerCollarGeo.rotateZ(Math.PI * 0.5);
  const fstBarrelRing = makeMesh(lowerCollarGeo, matteSteel);
  fstBarrelRing.position.set(9.5 * MP5_MM, 0, 0);
  fstGroup.add(fstBarrelRing);

  // Upper cocking-tube collar (27.5 mm OD wrapping 23.0 mm cocking tube, chamfered front/rear)
  const upperCollarGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(11.4 * MP5_MM, 0),
      new THREE.Vector2(13.15 * MP5_MM, 0),
      new THREE.Vector2(13.75 * MP5_MM, 0.6 * MP5_MM),
      new THREE.Vector2(13.75 * MP5_MM, 19.4 * MP5_MM),
      new THREE.Vector2(13.15 * MP5_MM, 20.0 * MP5_MM),
      new THREE.Vector2(11.4 * MP5_MM, 20.0 * MP5_MM),
    ],
    32,
  );
  upperCollarGeo.rotateZ(Math.PI * 0.5);
  const fstUpperRing = makeMesh(upperCollarGeo, matteSteel);
  fstUpperRing.position.set(10.0 * MP5_MM, cockY, 0);
  fstGroup.add(fstUpperRing);

  // Front Left-Side (-r = +Z) Welded Sling Eye Loop (12.0 mm OD, 6.5 mm ID, 2.75 mm wire Ø)
  const slingBoss = makeMesh(
    new THREE.ExtrudeGeometry(
      (() => {
        const s = new THREE.Shape();
        s.absarc(0, 0, 4.2 * MP5_MM, 0, Math.PI * 2, false);
        return s;
      })(),
      { depth: 6.5 * MP5_MM, bevelEnabled: true, bevelThickness: 0.5 * MP5_MM, bevelSize: 0.4 * MP5_MM, bevelSegments: 2 },
    ),
    darkSteel,
  );
  slingBoss.position.set(1.0 * MP5_MM, 11.0 * MP5_MM, 4.0 * MP5_MM);
  fstGroup.add(slingBoss);

  const frontSlingEye = makeMesh(
    new THREE.TorusGeometry(4.6 * MP5_MM, 1.38 * MP5_MM, 12, 24),
    mats.stockStrutSteel,
  );
  frontSlingEye.rotation.x = 0.22;
  frontSlingEye.rotation.y = 0.35;
  frontSlingEye.position.set(1.0 * MP5_MM, 10.2 * MP5_MM, 12.6 * MP5_MM);
  fstGroup.add(frontSlingEye);

  // Thick Machined Hooded Front Sight Ring: 18.0 mm OD / 14.5 mm ID (1.75 mm solid steel wall!), 15.0 mm long
  const hoodOuterR = 9.0 * MP5_MM; // 18.0 mm OD
  const hoodInnerR = 7.25 * MP5_MM; // 14.5 mm ID
  const hoodOuter = new THREE.Shape();
  hoodOuter.absarc(0, PTR_SIGHT_LINE_Y, hoodOuterR, 0, Math.PI * 2, false);
  const hoodHole = new THREE.Path();
  hoodHole.absarc(0, PTR_SIGHT_LINE_Y, hoodInnerR, 0, Math.PI * 2, true);
  hoodOuter.holes.push(hoodHole);
  const hoodMesh = makeMesh(
    new THREE.ExtrudeGeometry(hoodOuter, {
      depth: 14.0 * MP5_MM,
      bevelEnabled: true,
      bevelThickness: 0.5 * MP5_MM,
      bevelSize: 0.42 * MP5_MM,
      bevelSegments: 2,
      curveSegments: 36,
    }),
    matteSteel,
  );
  hoodMesh.rotation.y = Math.PI * 0.5;
  hoodMesh.position.set(-7.0 * MP5_MM, 0, 0);
  fstGroup.add(hoodMesh);

  // Flared pedestal neck anchoring hood bottom (45 mm) cleanly into upper cocking-tube collar (39 mm)
  const pedShape = new THREE.Shape();
  pedShape.moveTo(-6.2 * MP5_MM, 38.0 * MP5_MM);
  pedShape.lineTo(6.2 * MP5_MM, 38.0 * MP5_MM);
  pedShape.quadraticCurveTo(5.0 * MP5_MM, 43.0 * MP5_MM, 4.4 * MP5_MM, 46.8 * MP5_MM);
  pedShape.lineTo(-4.4 * MP5_MM, 46.8 * MP5_MM);
  pedShape.quadraticCurveTo(-5.0 * MP5_MM, 43.0 * MP5_MM, -6.2 * MP5_MM, 38.0 * MP5_MM);
  pedShape.closePath();
  const hoodPed = makeMesh(
    new THREE.ExtrudeGeometry(pedShape, {
      depth: 10.6 * MP5_MM,
      bevelEnabled: true,
      bevelThickness: 0.6 * MP5_MM,
      bevelSize: 0.5 * MP5_MM,
      bevelSegments: 2,
    }),
    matteSteel,
  );
  hoodPed.position.z = -5.3 * MP5_MM;
  fstGroup.add(hoodPed);

  // Solid tapered flat-topped front sight post (2.2 -> 1.8 mm wide, 2.0 mm thick) ending EXACTLY at u = 54.0 mm
  const postBaseY = PTR_SIGHT_LINE_Y - hoodInnerR - 0.5 * MP5_MM; // sunk into hood floor (~46.25 mm)
  const postTopY = PTR_SIGHT_LINE_Y;
  const postShape = new THREE.Shape();
  postShape.moveTo(-1.1 * MP5_MM, postBaseY);
  postShape.lineTo(1.1 * MP5_MM, postBaseY);
  postShape.lineTo(0.9 * MP5_MM, postTopY);
  postShape.lineTo(-0.9 * MP5_MM, postTopY);
  postShape.closePath();
  const postGeo = new THREE.ExtrudeGeometry(postShape, {
    depth: 1.6 * MP5_MM,
    bevelEnabled: true,
    bevelThickness: 0.2 * MP5_MM,
    bevelSize: 0.15 * MP5_MM,
    bevelSegments: 1,
  });
  postGeo.rotateY(Math.PI * 0.5);
  postGeo.translate(-0.8 * MP5_MM, 0, 0);
  const sightPost = makeMesh(postGeo, darkSteel);
  fstGroup.add(sightPost);

  // Recessed rear-facing subtle green tritium night-sight vial (1.0 mm Ø facing -f = +X)
  const postDot = makeMesh(
    new THREE.CylinderGeometry(0.5 * MP5_MM, 0.5 * MP5_MM, 0.4 * MP5_MM, 12),
    tritiumMat,
    false,
    false,
  );
  postDot.rotation.z = Math.PI * 0.5;
  postDot.position.set(1.0 * MP5_MM, PTR_SIGHT_LINE_Y - 1.5 * MP5_MM, 0);
  fstGroup.add(postDot);
  riflePivot.add(fstGroup);

  // =========================================================================
  // 4. WIDE "TROPICAL" HANDGUARD (CHIMNEY VENTS, ROLLED COLLAR & PIN #1)
  // =========================================================================
  const hgGroup = new THREE.Group();
  hgGroup.name = 'Mp5TropicalHandguard';
  const hgGeos = buildTropicalHandguardGeometry();
  hgGroup.add(makeMesh(hgGeos.outerGeo, polymer));
  const hgInnerMat = new THREE.MeshStandardMaterial({
    color: 0x26282c,
    metalness: 0.05,
    roughness: 0.84,
    envMapIntensity: 0.45,
  });
  hgInnerMat.userData.skipWeaponAO = true;
  extraMats.push(hgInnerMat);
  hgGroup.add(makeMesh(hgGeos.innerGeo, hgInnerMat, false, true));

  // Rolled hollow rear seating collar (s = 48..57 mm, smooth PA6-GF collar contrasting pebbled flanks!)
  const collarRings: THREE.Vector3[][] = [];
  const colSegs = 36;
  for (const [sMm, inset] of [[48.6, 0.8], [49.8, -1.3], [54.5, -1.4], [57.2, 0.2]] as const) {
    const x = sx(sMm);
    const ring: THREE.Vector3[] = [];
    for (let j = 0; j < colSegs; j++) {
      const a = (j / colSegs) * Math.PI * 2;
      const p = sampleTropicalPoint(0, a, inset);
      ring.push(new THREE.Vector3(x, p.u, -p.r));
    }
    collarRings.push(ring);
  }
  hgGroup.add(makeMesh(buildLoftedGeometry(collarRings, { closeStart: false, closeEnd: false, flipWinding: false }), polymerSmooth));

  // Subtle dark 0.4 mm parting groove between handguard collar and trunnion face
  const partingRing = makeMesh(
    new THREE.TorusGeometry(15.8 * MP5_MM, 0.45 * MP5_MM, 8, 28),
    cavityDark,
    false,
    false,
  );
  partingRing.rotation.y = Math.PI * 0.5;
  partingRing.scale.set(1.25, 1.0, 1.0);
  partingRing.position.set(sx(48.3), -4.5 * MP5_MM, 0);
  hgGroup.add(partingRing);

  // Flared smooth polymer front ear tabs housing Pin #1 (s = +208 mm, u = +10 mm, 6.0 mm Ø)
  const earShape = new THREE.Shape();
  earShape.moveTo(-8.0 * MP5_MM, -6.0 * MP5_MM);
  earShape.lineTo(5.0 * MP5_MM, -6.0 * MP5_MM);
  earShape.quadraticCurveTo(7.0 * MP5_MM, 0, 5.0 * MP5_MM, 5.8 * MP5_MM);
  earShape.lineTo(-8.0 * MP5_MM, 5.8 * MP5_MM);
  earShape.closePath();
  const earGeo = new THREE.ExtrudeGeometry(earShape, {
    depth: 3.4 * MP5_MM,
    bevelEnabled: true,
    bevelThickness: 0.9 * MP5_MM,
    bevelSize: 0.7 * MP5_MM,
    bevelSegments: 2,
  });
  earGeo.translate(0, 0, -1.7 * MP5_MM);
  track(earGeo);
  for (const side of [1, -1] as const) {
    const ear = new THREE.Mesh(earGeo, polymerSmooth);
    ear.position.set(sx(207), 10 * MP5_MM, side * 14.0 * MP5_MM);
    ear.castShadow = !isSoftwareGl;
    ear.receiveShadow = !isSoftwareGl;
    hgGroup.add(ear);
  }
  const hgPin = buildCaptivePin(6.0, 32.0);
  hgPin.position.set(sx(208), 10 * MP5_MM, 0);
  hgGroup.add(hgPin);
  riflePivot.add(hgGroup);

  // =========================================================================
  // 5. STAMPED UPPER RECEIVER, TRUE RECESSED EJECTION PORT & 1971 DEFLECTOR
  // =========================================================================
  const recGroup = new THREE.Group();
  recGroup.name = 'Mp5UpperReceiver';

  const recSolidShape = buildMp5ReceiverShape(false);
  const recPortShape = buildMp5ReceiverShape(true);
  const bevelT = 1.1 * MP5_MM;

  // Front solid receiver (s = +48 -> -18 mm)
  const recFrontLen = (MP5_DIMS.trunnionFrontS - MP5_DIMS.ejPortFrontS) * MP5_MM - bevelT;
  const recFrontGeo = new THREE.ExtrudeGeometry(recSolidShape, {
    depth: recFrontLen,
    bevelEnabled: true,
    bevelThickness: bevelT,
    bevelSize: 0.85 * MP5_MM,
    bevelSegments: 3,
    curveSegments: 24,
  });
  recFrontGeo.rotateY(Math.PI * 0.5);
  const recFrontMesh = makeMesh(recFrontGeo, matteSteel);
  recFrontMesh.position.set(sx(MP5_DIMS.trunnionFrontS) + bevelT, 0, 0);
  recGroup.add(recFrontMesh);

  // Middle receiver WITH REAL CUT-OUT RIGHT EJECTION PORT (s = -18 -> -82 mm)
  const portLen = (MP5_DIMS.ejPortFrontS - MP5_DIMS.ejPortRearS) * MP5_MM;
  const recMidGeo = new THREE.ExtrudeGeometry(recPortShape, {
    depth: portLen,
    bevelEnabled: false,
    curveSegments: 24,
  });
  recMidGeo.rotateY(Math.PI * 0.5);
  const recMidMesh = makeMesh(recMidGeo, matteSteel);
  recMidMesh.position.set(sx(MP5_DIMS.ejPortFrontS), 0, 0);
  recGroup.add(recMidMesh);

  // Rear solid receiver (s = -82 -> -170 mm)
  const recRearLen = (MP5_DIMS.ejPortRearS - MP5_DIMS.receiverRearS) * MP5_MM - bevelT;
  const recRearGeo = new THREE.ExtrudeGeometry(recSolidShape, {
    depth: recRearLen,
    bevelEnabled: true,
    bevelThickness: bevelT,
    bevelSize: 0.85 * MP5_MM,
    bevelSegments: 3,
    curveSegments: 24,
  });
  recRearGeo.rotateY(Math.PI * 0.5);
  const recRearMesh = makeMesh(recRearGeo, matteSteel);
  recRearMesh.position.set(sx(MP5_DIMS.ejPortRearS), 0, 0);
  recGroup.add(recRearMesh);

  // Rounded 2.5 mm capsule bezel frame around the right-side ejection port opening (1.8 mm wall thickness!)
  const portMidS = (MP5_DIMS.ejPortFrontS + MP5_DIMS.ejPortRearS) * 0.5;
  const portCenterX = sx(portMidS);
  const portCenterY = ((MP5_DIMS.ejPortBotU + MP5_DIMS.ejPortTopU) * 0.5) * MP5_MM;
  const portH = (MP5_DIMS.ejPortTopU - MP5_DIMS.ejPortBotU) * MP5_MM;

  const portOuterShape = new THREE.Shape();
  const framePad = 1.8 * MP5_MM;
  const fPts = sampleRoundedRect(portLen * 0.5 + framePad, portH * 0.5 + framePad, 3.2 * MP5_MM, 5);
  portOuterShape.moveTo(fPts[0].d, fPts[0].r);
  for (let i = 1; i < fPts.length; i++) portOuterShape.lineTo(fPts[i].d, fPts[i].r);
  portOuterShape.closePath();

  const portInnerHole = new THREE.Path();
  const hPts = sampleRoundedRect(portLen * 0.5, portH * 0.5, 2.5 * MP5_MM, 5);
  portInnerHole.moveTo(hPts[0].d, hPts[0].r);
  for (let i = hPts.length - 1; i >= 0; i--) portInnerHole.lineTo(hPts[i].d, hPts[i].r);
  portInnerHole.closePath();
  portOuterShape.holes.push(portInnerHole);

  const portFrameGeo = new THREE.ExtrudeGeometry(portOuterShape, {
    depth: 2.0 * MP5_MM,
    bevelEnabled: true,
    bevelThickness: 0.45 * MP5_MM,
    bevelSize: 0.4 * MP5_MM,
    bevelSegments: 2,
  });
  const portFrameMesh = makeMesh(portFrameGeo, darkSteel);
  portFrameMesh.position.set(portCenterX, portCenterY, -16.8 * MP5_MM);
  recGroup.add(portFrameMesh);

  // Deep dark interior chamber liner inside the recessed cavity (r = +1.8 -> +15 mm)
  const cavityLiner = makeMesh(
    new THREE.BoxGeometry(portLen + 2 * MP5_MM, portH + 1.0 * MP5_MM, 2.0 * MP5_MM),
    mats.darkRecess,
    false,
    false,
  );
  cavityLiner.position.set(portCenterX, portCenterY, -2.4 * MP5_MM);
  recGroup.add(cavityLiner);

  // 1971-spec Riveted Brass Deflector wedge (+1.5 mm prouder!) immediately behind ejection port
  const defShape = new THREE.Shape();
  // Cross-section viewed from top (+u): X_s = -3.5 front (s=-79.5), +3.5 rear (s=-86.5)
  // After rotateX(-PI/2): (x, y, z) -> (x, +z, -y) so +Y_s protrudes OUTWARD toward +r (-Z)!
  defShape.moveTo(-3.5 * MP5_MM, 0);
  defShape.lineTo(3.5 * MP5_MM, 0);
  defShape.lineTo(3.5 * MP5_MM, 4.1 * MP5_MM);
  defShape.lineTo(-0.8 * MP5_MM, 4.1 * MP5_MM); // proud crisp beveled forward-facing ramp kicking brass outward-right!
  defShape.closePath();
  const defGeo = new THREE.ExtrudeGeometry(defShape, {
    depth: portH + 1.8 * MP5_MM,
    bevelEnabled: true,
    bevelThickness: 0.45 * MP5_MM,
    bevelSize: 0.35 * MP5_MM,
    bevelSegments: 2,
  });
  defGeo.rotateX(-Math.PI * 0.5); // depth -> +Y, Y_s -> -Z (+r outward!)
  const deflector = makeMesh(defGeo, darkSteel);
  deflector.position.set(sx(-83.0), (MP5_DIMS.ejPortBotU - 0.9) * MP5_MM, -15.8 * MP5_MM);
  recGroup.add(deflector);

  // 2 micro-rivet domes (1.5 mm Ø) pinning rear of brass deflector
  for (const rivU of [1.8, 9.8]) {
    const rivet = makeMesh(new THREE.SphereGeometry(0.9 * MP5_MM, 10, 8), mats.stockStrutSteel);
    rivet.scale.set(1.0, 1.0, 0.55);
    rivet.position.set(sx(-85.2), rivU * MP5_MM, -20.0 * MP5_MM);
    recGroup.add(rivet);
  }

  // Recessed sculpted Bolt Carrier (face 3.0 mm inward at r = +13.0 mm -> z = -13.0 mm!)
  const boltCarrier = new THREE.Group();
  boltCarrier.name = 'BoltCarrier';
  const boltBody = makeMesh(
    new THREE.CylinderGeometry(6.4 * MP5_MM, 6.4 * MP5_MM, portLen * 0.96, 20),
    boltSteel,
    false,
    true,
  );
  boltBody.rotation.z = Math.PI * 0.5;
  boltBody.position.set(portCenterX, portCenterY + 0.6 * MP5_MM, -7.2 * MP5_MM);
  boltCarrier.add(boltBody);

  // Shallow horizontal guide flute across lower third of bolt face
  const boltFlute = makeMesh(
    new THREE.BoxGeometry(portLen * 0.88, 2.2 * MP5_MM, 1.4 * MP5_MM),
    darkSteel,
    false,
    false,
  );
  boltFlute.position.set(portCenterX, (MP5_DIMS.ejPortBotU + 3.4) * MP5_MM, -13.0 * MP5_MM);
  boltCarrier.add(boltFlute);

  // Recessed forward extractor claw slot + crisp extractor bar
  const extractorSlot = makeMesh(
    new THREE.BoxGeometry(11.0 * MP5_MM, 3.6 * MP5_MM, 1.2 * MP5_MM),
    mats.darkRecess,
    false,
    false,
  );
  extractorSlot.position.set(sx(-26.5), portCenterY + 1.0 * MP5_MM, -13.1 * MP5_MM);
  boltCarrier.add(extractorSlot);

  const extractorBar = makeMesh(
    new THREE.BoxGeometry(9.2 * MP5_MM, 2.2 * MP5_MM, 1.4 * MP5_MM),
    mats.stockStrutSteel,
    false,
    false,
  );
  extractorBar.position.set(sx(-26.2), portCenterY + 1.0 * MP5_MM, -13.4 * MP5_MM);
  boltCarrier.add(extractorBar);
  recGroup.add(boltCarrier);

  // Shallow stamped spot-weld dimples over front barrel trunnion (2.2 mm Ø, 0.25 mm relief!)
  for (const side of [1, -1] as const) {
    for (const [ws, wu] of [[36, -1], [24, -14], [14, -1], [6, -14]] as const) {
      const dimple = makeMesh(
        new THREE.CylinderGeometry(1.1 * MP5_MM, 0.9 * MP5_MM, 0.45 * MP5_MM, 14),
        mats.darkRecess,
        false,
        false,
      );
      dimple.rotation.x = Math.PI * 0.5;
      dimple.position.set(sx(ws), wu * MP5_MM, side * 15.85 * MP5_MM);
      recGroup.add(dimple);
      const rim = makeMesh(
        new THREE.TorusGeometry(1.12 * MP5_MM, 0.22 * MP5_MM, 6, 14),
        darkSteel,
        false,
        false,
      );
      rim.position.set(sx(ws), wu * MP5_MM, side * 16.0 * MP5_MM);
      recGroup.add(rim);
    }
  }

  // 4 Welded HK Claw-Mount Lugs (bare cylindrical dome crest, NO Picatinny rail)
  const clawLugGeo = buildClawLugGeometry(10.0 * MP5_MM, 5.2 * MP5_MM, 2.4 * MP5_MM);
  track(clawLugGeo);
  const clawPhi = (36 * Math.PI) / 180;
  for (const sMm of [MP5_DIMS.clawFrontS, MP5_DIMS.clawRearS]) {
    for (const side of [1, -1] as const) {
      const ang = side * clawPhi;
      const lug = new THREE.Mesh(clawLugGeo, matteSteel);
      lug.position.set(
        sx(sMm),
        MP5_DIMS.domeCenterU + MP5_DIMS.domeRadius * Math.cos(ang),
        -MP5_DIMS.domeRadius * Math.sin(ang),
      );
      lug.rotation.x = -ang;
      lug.castShadow = !isSoftwareGl;
      lug.receiveShadow = !isSoftwareGl;
      recGroup.add(lug);
    }
  }
  riflePivot.add(recGroup);

  // =========================================================================
  // 6. MAGWELL, DUAL MAG RELEASE (FLAPPER + RIGHT BUTTON) & PIN #2 (8.0 mm)
  // =========================================================================
  const magwellGroup = new THREE.Group();
  magwellGroup.name = 'Mp5Magwell';

  const mwShape = new THREE.Shape();
  mwShape.moveTo(sx(MP5_DIMS.magwellFrontS), -18.0 * MP5_MM);
  mwShape.lineTo(sx(MP5_DIMS.magwellRearS), -18.0 * MP5_MM);
  mwShape.lineTo(sx(MP5_DIMS.magwellRearS + 1), MP5_DIMS.magwellExitU);
  mwShape.lineTo(sx(MP5_DIMS.magwellFrontS - 2), MP5_DIMS.magwellExitU);
  mwShape.closePath();

  const mwBody = makeMesh(
    new THREE.ExtrudeGeometry(mwShape, {
      depth: 29.0 * MP5_MM,
      bevelEnabled: true,
      bevelThickness: 2.0 * MP5_MM,
      bevelSize: 1.8 * MP5_MM,
      bevelSegments: 2,
    }),
    matteSteel,
  );
  mwBody.position.z = -14.5 * MP5_MM;
  magwellGroup.add(mwBody);

  // Beveled lower magwell flared lip (replaces sharp box edges)
  const mwLipShape = new THREE.Shape();
  const mwPts = sampleRoundedRect(26.5 * MP5_MM, 17.2 * MP5_MM, 3.0 * MP5_MM, 5);
  mwLipShape.moveTo(mwPts[0].d, mwPts[0].r);
  for (let i = 1; i < mwPts.length; i++) mwLipShape.lineTo(mwPts[i].d, mwPts[i].r);
  mwLipShape.closePath();
  const mwLipGeo = new THREE.ExtrudeGeometry(mwLipShape, {
    depth: 3.4 * MP5_MM,
    bevelEnabled: true,
    bevelThickness: 0.7 * MP5_MM,
    bevelSize: 0.65 * MP5_MM,
    bevelSegments: 2,
  });
  mwLipGeo.rotateX(Math.PI * 0.5);
  const mwLip = makeMesh(mwLipGeo, matteSteel);
  mwLip.position.set(sx(MP5_DIMS.magwellCenterS), MP5_DIMS.magwellExitU + 2.6 * MP5_MM, 0);
  magwellGroup.add(mwLip);

  // Center Left-Side (-r = +Z) Magwell Sling Clip Plate + Wire D-Ring (flush & clearly legible!)
  const clipPlateShape = new THREE.Shape();
  const cpPts = sampleRoundedRect(6.5 * MP5_MM, 5.6 * MP5_MM, 1.5 * MP5_MM, 4);
  clipPlateShape.moveTo(cpPts[0].d, cpPts[0].r);
  for (let i = 1; i < cpPts.length; i++) clipPlateShape.lineTo(cpPts[i].d, cpPts[i].r);
  clipPlateShape.closePath();
  const clipPlate = makeMesh(
    new THREE.ExtrudeGeometry(clipPlateShape, {
      depth: 2.0 * MP5_MM,
      bevelEnabled: true,
      bevelThickness: 0.45 * MP5_MM,
      bevelSize: 0.35 * MP5_MM,
      bevelSegments: 2,
    }),
    mats.stockStrutSteel,
  );
  clipPlate.position.set(sx(24), -22.5 * MP5_MM, 16.0 * MP5_MM);
  magwellGroup.add(clipPlate);

  const centerSlingRing = makeMesh(
    new THREE.TorusGeometry(5.6 * MP5_MM, 1.25 * MP5_MM, 10, 22),
    mats.stockStrutSteel,
  );
  centerSlingRing.rotation.y = 0.25;
  centerSlingRing.rotation.x = 0.16;
  centerSlingRing.scale.set(0.85, 1.18, 1.0);
  centerSlingRing.position.set(sx(24) + 1.5 * MP5_MM, -23.5 * MP5_MM, 19.6 * MP5_MM);
  magwellGroup.add(centerSlingRing);

  // (a) Centered Flapper / Paddle Release (s = -6 mm, u = -34 -> -58 mm, 10 mm wide, serrated rear pad)
  const paddleGroup = new THREE.Group();
  paddleGroup.name = 'MagFlapperRelease';
  const paddleShape = new THREE.Shape();
  paddleShape.moveTo(-3.2 * MP5_MM, 0);
  paddleShape.lineTo(3.2 * MP5_MM, 0);
  paddleShape.lineTo(3.8 * MP5_MM, -18 * MP5_MM);
  paddleShape.quadraticCurveTo(4.2 * MP5_MM, -23.5 * MP5_MM, 0.2 * MP5_MM, -24 * MP5_MM);
  paddleShape.lineTo(-4.2 * MP5_MM, -23.5 * MP5_MM);
  paddleShape.lineTo(-3.0 * MP5_MM, -16 * MP5_MM);
  paddleShape.closePath();
  const paddleMesh = makeMesh(
    new THREE.ExtrudeGeometry(paddleShape, {
      depth: 10.0 * MP5_MM,
      bevelEnabled: true,
      bevelThickness: 0.7 * MP5_MM,
      bevelSize: 0.5 * MP5_MM,
      bevelSegments: 2,
    }),
    mats.stockStrutSteel,
  );
  paddleMesh.position.z = -5.0 * MP5_MM;
  paddleGroup.add(paddleMesh);
  // 5 horizontal tactile serrated ridges on rearward push face (-f = +X)
  for (let i = 0; i < 5; i++) {
    const ridge = makeMesh(new THREE.BoxGeometry(1.1 * MP5_MM, 1.0 * MP5_MM, 8.8 * MP5_MM), darkSteel);
    ridge.position.set(3.9 * MP5_MM, (-10 - i * 2.7) * MP5_MM, 0);
    paddleGroup.add(ridge);
  }
  paddleGroup.position.set(sx(-6), -34.0 * MP5_MM, 0);
  magwellGroup.add(paddleGroup);

  // (b) Right-side (+r = -Z) Push-Button Magazine Release (s = +4 mm, u = -25 mm)
  const btnCollar = makeMesh(new THREE.CylinderGeometry(6.0 * MP5_MM, 6.0 * MP5_MM, 4.0 * MP5_MM, 20), matteSteel);
  btnCollar.rotation.x = Math.PI * 0.5;
  btnCollar.position.set(sx(4), -25.0 * MP5_MM, -16.8 * MP5_MM);
  magwellGroup.add(btnCollar);
  const btnRecess = makeMesh(new THREE.CylinderGeometry(5.2 * MP5_MM, 5.2 * MP5_MM, 4.3 * MP5_MM, 20), mats.darkRecess, false, false);
  btnRecess.rotation.x = Math.PI * 0.5;
  btnRecess.position.set(sx(4), -25.0 * MP5_MM, -17.0 * MP5_MM);
  magwellGroup.add(btnRecess);
  const magBtn = makeMesh(new THREE.CylinderGeometry(4.75 * MP5_MM, 4.75 * MP5_MM, 5.2 * MP5_MM, 20), mats.stockStrutSteel);
  magBtn.rotation.x = Math.PI * 0.5;
  magBtn.position.set(sx(4), -25.0 * MP5_MM, -18.5 * MP5_MM);
  magwellGroup.add(magBtn);
  for (let i = -1; i <= 1; i++) {
    const groove = makeMesh(new THREE.BoxGeometry(6.8 * MP5_MM, 0.7 * MP5_MM, 0.7 * MP5_MM), darkSteel);
    groove.position.set(sx(4), (-25.0 + i * 2.1) * MP5_MM, -21.1 * MP5_MM);
    magwellGroup.add(groove);
  }

  // Twin swing-down smooth polymer ears + Pin #2 (Front trigger-housing pivot pin: s = +2 mm, u = -25 mm, 8.0 mm Ø)
  for (const side of [1, -1] as const) {
    const ear = makeMesh(new THREE.BoxGeometry(14 * MP5_MM, 12 * MP5_MM, 3.6 * MP5_MM), polymerSmooth);
    ear.position.set(sx(2), -25.0 * MP5_MM, side * 16.4 * MP5_MM);
    magwellGroup.add(ear);
  }
  const frontPin = buildCaptivePin(8.0, 35.0);
  frontPin.position.set(sx(2), -25.0 * MP5_MM, 0);
  magwellGroup.add(frontPin);

  riflePivot.add(magwellGroup);

  // =========================================================================
  // 7. FORWARD-TILTED (32°) HK 4-APERTURE ROTARY DIOPTER DRUM (340 mm, HOB 54)
  // =========================================================================
  const rearSightGroup = new THREE.Group();
  rearSightGroup.name = 'RearSight';
  rearSightGroup.position.set(PTR_REAR_SIGHT_X, 0, 0);

  // Tilt kinematics: spin axis a leans 32° forward (+f = -X)
  const drumBeta = (32 * Math.PI) / 180;
  const sinB = Math.sin(drumBeta);
  const cosB = Math.cos(drumBeta);
  const Rd = 11.2 * MP5_MM; // compact squat heavy-walled armored HK drum

  // Drum center placed so rear-top active aperture (-b) sits EXACTLY at s=-115 (x=0 local), u=54.0 mm, r=0
  const drumCenterX = -Rd * cosB;
  const drumCenterY = PTR_SIGHT_LINE_Y - Rd * sinB; // 48.06 mm

  // 1. Broad, heavy weld-on sloped machined steel saddle base cradling the drum deeply (s = -133 -> -88 mm)
  const saddleShape = new THREE.Shape();
  saddleShape.moveTo(-18.0 * MP5_MM, 22.5 * MP5_MM);
  saddleShape.lineTo(27.0 * MP5_MM, 22.5 * MP5_MM);
  saddleShape.lineTo(23.5 * MP5_MM, 34.0 * MP5_MM);
  saddleShape.quadraticCurveTo(13.0 * MP5_MM, 38.5 * MP5_MM, 7.5 * MP5_MM, 43.2 * MP5_MM);
  saddleShape.lineTo(-11.5 * MP5_MM, 44.2 * MP5_MM);
  saddleShape.lineTo(-18.0 * MP5_MM, 33.5 * MP5_MM);
  saddleShape.closePath();
  const rearSightSaddleMat = matteSteel.clone();
  rearSightSaddleMat.normalScale.set(0.09, 0.09);
  extraMats.push(rearSightSaddleMat);

  const saddleMesh = makeMesh(
    new THREE.ExtrudeGeometry(saddleShape, {
      depth: 25.0 * MP5_MM,
      bevelEnabled: true,
      bevelThickness: 1.2 * MP5_MM,
      bevelSize: 0.9 * MP5_MM,
      bevelSegments: 2,
    }),
    rearSightSaddleMat,
  );
  saddleMesh.position.z = -12.5 * MP5_MM;
  rearSightGroup.add(saddleMesh);

  // 2. Horizontal windage clamp housing + right-side (+r = -Z) slotted windage screw & lock-screw ring
  const clampCollar = makeMesh(new THREE.CylinderGeometry(6.0 * MP5_MM, 6.0 * MP5_MM, 27.5 * MP5_MM, 24), darkSteel);
  clampCollar.rotation.x = Math.PI * 0.5;
  clampCollar.position.set(2.0 * MP5_MM, 32.0 * MP5_MM, 0);
  rearSightGroup.add(clampCollar);

  const windScrew = makeMesh(new THREE.CylinderGeometry(3.2 * MP5_MM, 3.2 * MP5_MM, 3.4 * MP5_MM, 20), mats.stockStrutSteel);
  windScrew.rotation.x = Math.PI * 0.5;
  windScrew.position.set(2.0 * MP5_MM, 32.0 * MP5_MM, -14.8 * MP5_MM);
  rearSightGroup.add(windScrew);

  const windSlot = makeMesh(new THREE.BoxGeometry(5.2 * MP5_MM, 0.95 * MP5_MM, 0.8 * MP5_MM), mats.darkRecess, false, false);
  windSlot.position.set(2.0 * MP5_MM, 32.0 * MP5_MM, -16.4 * MP5_MM);
  rearSightGroup.add(windSlot);

  const lockRing = makeMesh(new THREE.TorusGeometry(2.2 * MP5_MM, 0.45 * MP5_MM, 8, 16), mats.stockStrutSteel);
  lockRing.position.set(11.0 * MP5_MM, 30.8 * MP5_MM, -13.6 * MP5_MM);
  rearSightGroup.add(lockRing);

  // 3. Squat heavy-walled forward-tilted (32°) armored HK castle drum deck nested deep inside saddle!
  const drumCoreGroup = new THREE.Group();
  drumCoreGroup.name = 'RearDiopterDrumCore';
  const deckDrop = 2.0 * MP5_MM;
  drumCoreGroup.position.set(
    drumCenterX + sinB * deckDrop,
    drumCenterY - cosB * deckDrop,
    0,
  );
  drumCoreGroup.rotation.z = drumBeta; // local +Y tilts forward toward -X (+f)!

  const drumBodyGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0, -10.0 * MP5_MM),
      new THREE.Vector2(12.2 * MP5_MM, -10.0 * MP5_MM),
      new THREE.Vector2(13.6 * MP5_MM, -6.5 * MP5_MM),
      new THREE.Vector2(13.6 * MP5_MM, -0.2 * MP5_MM),
      new THREE.Vector2(12.4 * MP5_MM, 0.8 * MP5_MM),
      new THREE.Vector2(9.2 * MP5_MM, 0.8 * MP5_MM),
      new THREE.Vector2(8.6 * MP5_MM, -0.8 * MP5_MM),
      new THREE.Vector2(0, -0.8 * MP5_MM),
    ],
    36,
  );
  drumCoreGroup.add(makeMesh(drumBodyGeo, darkSteel));

  // Recessed central elevation screw cap + Phillips/slot cross + 2 armorer tool detent notches
  const elevCap = makeMesh(new THREE.CylinderGeometry(8.0 * MP5_MM, 8.0 * MP5_MM, 1.5 * MP5_MM, 28), mats.stockStrutSteel);
  elevCap.position.y = -0.1 * MP5_MM;
  drumCoreGroup.add(elevCap);

  const phillipsA = makeMesh(new THREE.BoxGeometry(5.8 * MP5_MM, 0.8 * MP5_MM, 1.2 * MP5_MM), mats.darkRecess, false, false);
  phillipsA.position.y = 0.4 * MP5_MM;
  const phillipsB = makeMesh(new THREE.BoxGeometry(1.2 * MP5_MM, 0.8 * MP5_MM, 5.8 * MP5_MM), mats.darkRecess, false, false);
  phillipsB.position.y = 0.4 * MP5_MM;
  drumCoreGroup.add(phillipsA, phillipsB);

  for (const sgn of [-1, 1] as const) {
    const notch = makeMesh(new THREE.BoxGeometry(2.0 * MP5_MM, 1.2 * MP5_MM, 1.8 * MP5_MM), mats.darkRecess, false, false);
    notch.position.set(0, 0.25 * MP5_MM, sgn * 7.2 * MP5_MM);
    drumCoreGroup.add(notch);
  }

  // 4 broad scalloped armored castle flutes on drum skirt (45°, 135°, 225°, 315°)
  for (let i = 0; i < 4; i++) {
    const ang = ((i * 90 + 45) * Math.PI) / 180;
    const scallop = makeMesh(new THREE.CylinderGeometry(3.0 * MP5_MM, 3.0 * MP5_MM, 6.8 * MP5_MM, 14), mats.darkRecess, false, false);
    scallop.position.set(Math.cos(ang) * 13.7 * MP5_MM, -3.8 * MP5_MM, Math.sin(ang) * 13.7 * MP5_MM);
    drumCoreGroup.add(scallop);
  }
  rearSightGroup.add(drumCoreGroup);

  // 4. Four thick-walled squat armored turret lobes (6.0 / 5.0 / 3.0 / 4.0 mm ID, 3.1-3.3 mm solid wall!)
  //    k=0 sits strictly at (x=0 -> s=-115 mm, y=54.0 mm, z=0) facing straight along sightline +f!
  const rearApertureGroup = new THREE.Group();
  rearApertureGroup.name = 'RearApertureRing';
  rearApertureGroup.position.set(0, PTR_SIGHT_LINE_Y, 0);

  const buildDiopterLobeGeo = (innerDiamMm: number, wallMm: number): THREE.ExtrudeGeometry => {
    const innerR = (innerDiamMm * MP5_MM) * 0.5;
    const outerR = innerR + wallMm * MP5_MM;
    const outerShape = new THREE.Shape();
    outerShape.absarc(0, 0, outerR, 0, Math.PI * 2, false);
    const hole = new THREE.Path();
    hole.absarc(0, 0, innerR, 0, Math.PI * 2, true);
    outerShape.holes.push(hole);
    const geo = new THREE.ExtrudeGeometry(outerShape, {
      depth: 3.8 * MP5_MM,
      bevelEnabled: true,
      bevelThickness: 0.55 * MP5_MM,
      bevelSize: 0.42 * MP5_MM,
      bevelSegments: 2,
      curveSegments: 32,
    });
    geo.rotateY(Math.PI * 0.5);
    geo.translate(-1.9 * MP5_MM, 0, 0);
    return geo;
  };

  let currentApertureScale = 1.0;
  let currentApertureGeo = buildDiopterLobeGeo(6.0, 3.3);
  const activeLobeMesh = new THREE.Mesh(currentApertureGeo, darkSteel);
  activeLobeMesh.castShadow = !isSoftwareGl;
  activeLobeMesh.receiveShadow = !isSoftwareGl;
  rearApertureGroup.add(activeLobeMesh);

  // Broad forged castle wall buttress uniting active turret seamlessly into squat drum deck
  const activeStem = makeMesh(new THREE.BoxGeometry(4.2 * MP5_MM, 5.4 * MP5_MM, 10.6 * MP5_MM), darkSteel);
  activeStem.position.set(-0.4 * MP5_MM, -4.6 * MP5_MM, 0);
  rearApertureGroup.add(activeStem);
  rearSightGroup.add(rearApertureGroup);

  // Remaining 3 graduated heavy-walled lobes nested around the 32° tilted armored drum
  const otherLobes: Array<{ k: number; idMm: number; wallMm: number; stemW: number }> = [
    { k: 1, idMm: 5.0, wallMm: 3.1, stemW: 10.0 }, // right (+r)
    { k: 2, idMm: 3.0, wallMm: 3.1, stemW: 8.8 }, // front dipped (+b) — clears sightline cleanly!
    { k: 3, idMm: 4.0, wallMm: 3.1, stemW: 9.4 }, // left (-r)
  ];
  for (const spec of otherLobes) {
    const phi = (spec.k * Math.PI) / 2;
    const localB = -Math.cos(phi) * Rd;
    const localR = Math.sin(phi) * Rd;
    const lx = drumCenterX - localB * cosB;
    const ly = drumCenterY - localB * sinB;
    const lz = -localR;

    const lobeGroup = new THREE.Group();
    lobeGroup.position.set(lx, ly, lz);
    lobeGroup.rotation.y = Math.atan2(lz, lx - drumCenterX);
    const lGeo = buildDiopterLobeGeo(spec.idMm, spec.wallMm);
    const lMesh = makeMesh(lGeo, darkSteel);
    lobeGroup.add(lMesh);

    const stem = makeMesh(new THREE.BoxGeometry(4.0 * MP5_MM, 4.8 * MP5_MM, spec.stemW * MP5_MM), darkSteel);
    stem.position.set(0, -4.0 * MP5_MM, 0);
    lobeGroup.add(stem);
    rearSightGroup.add(lobeGroup);
  }

  const setRearApertureWidth = (widthScale: number) => {
    const clamped = Math.max(0.75, Math.min(1.6, widthScale));
    if (Math.abs(clamped - currentApertureScale) < 0.005) return;
    currentApertureScale = clamped;
    const nextGeo = buildDiopterLobeGeo(6.0 * clamped, 2.2);
    activeLobeMesh.geometry = nextGeo;
    currentApertureGeo.dispose();
    currentApertureGeo = nextGeo;
  };
  riflePivot.add(rearSightGroup);

  // =========================================================================
  // 8. CONTOURED SEF LOWER, CRESCENT TRIGGER SHOE & ASYMMETRIC SELECTOR
  // =========================================================================
  const lowerGroup = new THREE.Group();
  lowerGroup.name = 'Mp5SefLowerHousing';

  const frameShape = new THREE.Shape();
  frameShape.moveTo(sx(MP5_DIMS.lowerFrontS), -18.0 * MP5_MM);
  frameShape.lineTo(sx(MP5_DIMS.lowerRearS), -18.0 * MP5_MM);
  frameShape.lineTo(sx(MP5_DIMS.lowerRearS), -36.5 * MP5_MM);
  frameShape.quadraticCurveTo(sx(MP5_DIMS.lowerRearS + 6), -40.0 * MP5_MM, sx(MP5_DIMS.lowerRearS + 16), -40.0 * MP5_MM);
  frameShape.lineTo(sx(-64), -40.0 * MP5_MM);
  frameShape.lineTo(sx(-16), -38.5 * MP5_MM);
  frameShape.quadraticCurveTo(sx(-6), -37.5 * MP5_MM, sx(MP5_DIMS.lowerFrontS), -28.0 * MP5_MM);
  frameShape.closePath();

  const frameBevel = 1.6 * MP5_MM;
  const frameDepth = MP5_DIMS.lowerWidth - frameBevel * 2;
  const frameBody = makeMesh(
    new THREE.ExtrudeGeometry(frameShape, {
      depth: frameDepth,
      bevelEnabled: true,
      bevelThickness: frameBevel,
      bevelSize: 1.2 * MP5_MM,
      bevelSegments: 3,
      curveSegments: 16,
    }),
    polymerSmooth,
  );
  frameBody.position.z = -frameDepth * 0.5;
  lowerGroup.add(frameBody);

  // Subtle molded left-side thumb-rest bulge beneath selector arc (classic SEF asymmetry!)
  const thumbBulge = makeMesh(new THREE.SphereGeometry(9.0 * MP5_MM, 16, 12), polymerSmooth);
  thumbBulge.scale.set(1.5, 0.72, 0.35);
  thumbBulge.position.set(sx(-94), -36.0 * MP5_MM, 16.0 * MP5_MM);
  lowerGroup.add(thumbBulge);

  const gripMesh = makeMesh(buildErgonomicGripGeometry(), polymer);
  gripMesh.name = 'Mp5ErgonomicGrip';
  lowerGroup.add(gripMesh);

  // Sculpted concave front undercut fillet (R ≈ 19 mm) flowing smoothly from rear trigger guard bow into front strap!
  const undercutShape = new THREE.Shape();
  undercutShape.moveTo(sx(-65), -38.5 * MP5_MM);
  undercutShape.lineTo(sx(-98), -38.5 * MP5_MM);
  undercutShape.lineTo(sx(-92), -64.0 * MP5_MM);
  undercutShape.quadraticCurveTo(sx(-80), -58.0 * MP5_MM, sx(-70), -64.0 * MP5_MM);
  undercutShape.lineTo(sx(-65), -38.5 * MP5_MM);
  undercutShape.closePath();
  const undercutMesh = makeMesh(
    new THREE.ExtrudeGeometry(undercutShape, {
      depth: 17.5 * MP5_MM,
      bevelEnabled: true,
      bevelThickness: 2.2 * MP5_MM,
      bevelSize: 1.5 * MP5_MM,
      bevelSegments: 3,
      curveSegments: 14,
    }),
    polymerSmooth,
  );
  undercutMesh.position.z = -8.75 * MP5_MM;
  lowerGroup.add(undercutMesh);

  // Sculpted tapered rear beavertail tang fairing blending grip backstrap web seamlessly into lower tail
  const tailShape = new THREE.Shape();
  tailShape.moveTo(sx(-116), -38.0 * MP5_MM);
  tailShape.lineTo(sx(-164), -38.0 * MP5_MM);
  tailShape.quadraticCurveTo(sx(-148), -44.0 * MP5_MM, sx(-134), -57.0 * MP5_MM);
  tailShape.lineTo(sx(-120), -56.0 * MP5_MM);
  tailShape.closePath();
  const tailMesh = makeMesh(
    new THREE.ExtrudeGeometry(tailShape, {
      depth: 18.0 * MP5_MM,
      bevelEnabled: true,
      bevelThickness: 2.6 * MP5_MM,
      bevelSize: 1.6 * MP5_MM,
      bevelSegments: 3,
      curveSegments: 14,
    }),
    polymerSmooth,
  );
  tailMesh.position.z = -9.0 * MP5_MM;
  lowerGroup.add(tailMesh);

  // Generous curved polymer trigger guard U-bow (~32 mm drop x ~46 mm span)
  const guardShape = new THREE.Shape();
  guardShape.moveTo(sx(-16), -36.0 * MP5_MM);
  guardShape.lineTo(sx(-72), -36.0 * MP5_MM);
  guardShape.lineTo(sx(-78), -65.0 * MP5_MM);
  guardShape.quadraticCurveTo(sx(-75), -74.0 * MP5_MM, sx(-62), -74.0 * MP5_MM);
  guardShape.lineTo(sx(-32), -74.0 * MP5_MM);
  guardShape.quadraticCurveTo(sx(-19), -73.0 * MP5_MM, sx(-16), -62.0 * MP5_MM);
  guardShape.closePath();

  const guardHole = new THREE.Path();
  guardHole.moveTo(sx(-24), -40.0 * MP5_MM);
  guardHole.lineTo(sx(-66), -40.0 * MP5_MM);
  guardHole.lineTo(sx(-70), -61.5 * MP5_MM);
  guardHole.quadraticCurveTo(sx(-68), -67.5 * MP5_MM, sx(-60), -67.5 * MP5_MM);
  guardHole.lineTo(sx(-34), -67.5 * MP5_MM);
  guardHole.quadraticCurveTo(sx(-26), -67.0 * MP5_MM, sx(-24), -59.5 * MP5_MM);
  guardHole.closePath();
  guardShape.holes.push(guardHole);

  const guardMesh = makeMesh(
    new THREE.ExtrudeGeometry(guardShape, {
      depth: 12.0 * MP5_MM,
      bevelEnabled: true,
      bevelThickness: 1.4 * MP5_MM,
      bevelSize: 1.2 * MP5_MM,
      bevelSegments: 2,
    }),
    polymerSmooth,
  );
  guardMesh.position.z = -6.0 * MP5_MM;
  lowerGroup.add(guardMesh);

  // Swept crescent steel trigger shoe (7.5 mm wide, R=26 mm concave rearward arc, ~6 mm floor clearance)
  const triggerShoe = new THREE.Group();
  triggerShoe.name = 'TriggerShoe';
  triggerShoe.position.set(sx(MP5_DIMS.triggerPivotS), MP5_DIMS.triggerPivotU * MP5_MM, 0);
  const trigShape = new THREE.Shape();
  const trigR = 26.0 * MP5_MM;
  // Build crescent curving down from (0,0) to y = -28 mm (u = -62 mm)
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const a = -0.35 + (i / steps) * 1.18;
    const tx = (Math.cos(a) - Math.cos(-0.35)) * trigR * 0.65;
    const ty = -Math.sin(a + 0.35) * 30.0 * MP5_MM;
    if (i === 0) trigShape.moveTo(tx - 2.6 * MP5_MM, ty);
    else trigShape.lineTo(tx - 2.6 * MP5_MM, ty);
  }
  for (let i = steps; i >= 0; i--) {
    const a = -0.35 + (i / steps) * 1.18;
    const tx = (Math.cos(a) - Math.cos(-0.35)) * trigR * 0.65;
    const ty = -Math.sin(a + 0.35) * 30.0 * MP5_MM;
    trigShape.lineTo(tx + 2.4 * MP5_MM, ty);
  }
  trigShape.closePath();

  const trigMesh = makeMesh(
    new THREE.ExtrudeGeometry(trigShape, {
      depth: 7.5 * MP5_MM,
      bevelEnabled: true,
      bevelThickness: 0.7 * MP5_MM,
      bevelSize: 0.55 * MP5_MM,
      bevelSegments: 2,
    }),
    mats.stockStrutSteel,
  );
  trigMesh.position.z = -3.75 * MP5_MM;
  triggerShoe.add(trigMesh);
  lowerGroup.add(triggerShoe);

  // Authentic Non-Ambidextrous SEF Selector (s = -86 mm, u = -28 mm)
  // Default rotation.z = 0 points strictly horizontal FORWARD (+f = -X) => E (Semi)!
  // S (Safe, +45° up-forward): rotZ = -PI/4 | F (Full-Auto, -45° down-forward): rotZ = +PI/4
  const selectorLever = new THREE.Group();
  selectorLever.name = 'FireSelectorLever';
  selectorLever.position.set(sx(MP5_DIMS.selectorPivotS), MP5_DIMS.selectorPivotU * MP5_MM, 0);

  // Steel axle spanning receiver thickness
  const selAxle = makeMesh(new THREE.CylinderGeometry(4.75 * MP5_MM, 4.75 * MP5_MM, 34.0 * MP5_MM, 20), mats.stockStrutSteel);
  selAxle.rotation.x = Math.PI * 0.5;
  selectorLever.add(selAxle);

  // LEFT side (-r = +Z) ONLY: sculpted thicker, brighter beveled steel thumb lever pointing clearly toward S/E/F
  const leverShape = new THREE.Shape();
  leverShape.absarc(0, 0, 4.7 * MP5_MM, -Math.PI * 0.5, Math.PI * 0.5, false);
  leverShape.lineTo(-11.4 * MP5_MM, 3.0 * MP5_MM);
  leverShape.lineTo(-13.4 * MP5_MM, 0.0); // crisp tapered pointer tip leaving clear gap before 'E' paint fill
  leverShape.lineTo(-11.4 * MP5_MM, -3.0 * MP5_MM);
  leverShape.closePath();

  const leftPaddle = makeMesh(
    new THREE.ExtrudeGeometry(leverShape, {
      depth: 3.8 * MP5_MM,
      bevelEnabled: true,
      bevelThickness: 0.9 * MP5_MM,
      bevelSize: 0.7 * MP5_MM,
      bevelSegments: 2,
    }),
    mats.stockStrutSteel,
  );
  leftPaddle.position.z = 16.5 * MP5_MM;
  selectorLever.add(leftPaddle);

  // Subtle thumb serrations on outer body of left paddle
  for (let i = 0; i < 3; i++) {
    const ser = makeMesh(new THREE.BoxGeometry(0.75 * MP5_MM, 4.4 * MP5_MM, 0.8 * MP5_MM), mats.darkRecess);
    ser.position.set((-8.4 - i * 1.45) * MP5_MM, 0, 20.9 * MP5_MM);
    selectorLever.add(ser);
  }

  // RIGHT side (+r = -Z) ONLY: FLUSH circular steel axle endcap + horizontal white indicator bar (NO lever!)
  const rightEndBoss = makeMesh(new THREE.CylinderGeometry(4.25 * MP5_MM, 4.25 * MP5_MM, 1.4 * MP5_MM, 20), mats.stockStrutSteel);
  rightEndBoss.rotation.x = Math.PI * 0.5;
  rightEndBoss.position.z = -17.0 * MP5_MM;
  selectorLever.add(rightEndBoss);

  const rightIndexLine = makeMesh(new THREE.BoxGeometry(6.8 * MP5_MM, 1.1 * MP5_MM, 0.6 * MP5_MM), whitePaintMat, false, false);
  rightIndexLine.position.set(-0.6 * MP5_MM, 0, -17.9 * MP5_MM);
  selectorLever.add(rightIndexLine);

  lowerGroup.add(selectorLever);

  // S / E / F positions now rendered via Chapter 5 high-res engraved paint-fill decals on both cheeks

  riflePivot.add(lowerGroup);

  // =========================================================================
  // 9. SOLID CURVED 30-ROUND STAMPED-STEEL MAGAZINE
  // =========================================================================
  const magGroup = new THREE.Group();
  magGroup.name = 'Mp5SteelMagazine';
  const magGeoData = buildMp5CurvedMagGeometry();
  magGroup.add(makeMesh(magGeoData.bodyGeo, magSteel));
  magGroup.add(makeMesh(magGeoData.flutesGeo, magSteel));

  const bpW = (22.0 + 3.0) * MP5_MM;
  const bpD = (44.0 + 3.0) * MP5_MM;
  const bpH = 6.2 * MP5_MM;
  const bpShape = new THREE.Shape();
  const bpPts = sampleRoundedRect(bpD * 0.5, bpW * 0.5, 3.0 * MP5_MM, 5);
  bpShape.moveTo(bpPts[0].d, bpPts[0].r);
  for (let i = 1; i < bpPts.length; i++) bpShape.lineTo(bpPts[i].d, bpPts[i].r);
  bpShape.closePath();

  const bpGeo = new THREE.ExtrudeGeometry(bpShape, {
    depth: bpH,
    bevelEnabled: true,
    bevelThickness: 0.75 * MP5_MM,
    bevelSize: 0.7 * MP5_MM,
    bevelSegments: 2,
  });
  bpGeo.rotateX(Math.PI * 0.5);
  bpGeo.translate(0, bpH * 0.25, 0);
  const basePlate = makeMesh(bpGeo, darkSteel);
  basePlate.position.copy(magGeoData.floorplateCenter);
  basePlate.rotation.z = -magGeoData.floorplateRotZ;
  magGroup.add(basePlate);

  // Subtle floorplate locking-tab cutout recesses (front & rear faces of flared rim)
  for (const sgn of [-1, 1] as const) {
    const tabRecess = makeMesh(
      new THREE.BoxGeometry(1.1 * MP5_MM, 2.2 * MP5_MM, 3.4 * MP5_MM),
      mats.darkRecess,
      false,
      false,
    );
    tabRecess.position.set(sgn * (bpD * 0.5 + 0.1 * MP5_MM), 0.1 * MP5_MM, 0);
    basePlate.add(tabRecess);
  }

  // Front & rear vertical stamped-steel seam weld hairline beads (0.55 mm)
  for (const dSide of [-1, 1] as const) {
    const seamPts: THREE.Vector3[] = [];
    const s0 = MP5_DIMS.magwellCenterS;
    const u0 = -36.0;
    const R = 308.0;
    const halfD = (44.0 * MP5_MM) * 0.5;
    for (let k = 0; k <= 12; k++) {
      const th = (MP5_DIMS.magCurveAngleRad * k) / 12;
      const cx = sx(s0 + R * (1 - Math.cos(th)));
      const cy = (u0 - R * Math.sin(th)) * MP5_MM;
      seamPts.push(new THREE.Vector3(cx - dSide * halfD * Math.cos(th), cy + dSide * halfD * Math.sin(th), 0));
    }
    const seamCurve = new THREE.CatmullRomCurve3(seamPts);
    const seamBead = makeMesh(new THREE.TubeGeometry(seamCurve, 14, 0.28 * MP5_MM, 5, false), darkSteel, false, false);
    magGroup.add(seamBead);
  }
  riflePivot.add(magGroup);

  // =========================================================================
  // 10. REINFORCED A3 ENDCAP, RELEASE LEVER, SLING LOOP, PIN #3 & CONCAVE STOCK
  // =========================================================================
  const endcapGroup = new THREE.Group();
  endcapGroup.name = 'RearReceiverCap';

  const capLen = (MP5_DIMS.receiverRearS - MP5_DIMS.endcapRearS) * MP5_MM - 2.0 * MP5_MM;
  const capGeo = new THREE.ExtrudeGeometry(recSolidShape, {
    depth: capLen,
    bevelEnabled: true,
    bevelThickness: 2.2 * MP5_MM,
    bevelSize: 1.0 * MP5_MM,
    bevelSegments: 3,
    curveSegments: 24,
  });
  capGeo.rotateY(Math.PI * 0.5);
  const capBody = makeMesh(capGeo, matteSteel);
  capBody.position.set(sx(MP5_DIMS.receiverRearS) + 1.0 * MP5_MM, 0, 0);
  endcapGroup.add(capBody);

  // Pin #3: Large 9.0 mm Ø Rear Buttstock / Receiver / Lower captive push-pin (s = -164 mm, u = -19 mm)
  const rearPin = buildCaptivePin(9.0, 38.0);
  rearPin.position.set(sx(-164), -19.0 * MP5_MM, 0);
  endcapGroup.add(rearPin);

  // Twin beveled lateral guide sleeves cradling thicker 14 mm A3 forks flush against receiver cheeks
  const sleeveShape = new THREE.Shape();
  const slPts = sampleRoundedRect(12.2 * MP5_MM, 9.2 * MP5_MM, 2.0 * MP5_MM, 4);
  sleeveShape.moveTo(slPts[0].d, slPts[0].r);
  for (let i = 1; i < slPts.length; i++) sleeveShape.lineTo(slPts[i].d, slPts[i].r);
  sleeveShape.closePath();
  const sleeveGeo = new THREE.ExtrudeGeometry(sleeveShape, {
    depth: 5.0 * MP5_MM,
    bevelEnabled: true,
    bevelThickness: 0.75 * MP5_MM,
    bevelSize: 0.65 * MP5_MM,
    bevelSegments: 2,
  });
  sleeveGeo.translate(0, 0, -2.5 * MP5_MM);
  track(sleeveGeo);
  for (const side of [1, -1] as const) {
    const collar = new THREE.Mesh(sleeveGeo, darkSteel);
    collar.position.set(sx(-185), -2.0 * MP5_MM, side * 18.8 * MP5_MM);
    collar.castShadow = !isSoftwareGl;
    collar.receiveShadow = !isSoftwareGl;
    endcapGroup.add(collar);
    // Subtle rear stock sleeve spot-weld dimples (2.2 mm Ø, shallow relief)
    for (const ws of [-177, -191]) {
      const dimple = makeMesh(
        new THREE.CylinderGeometry(1.0 * MP5_MM, 0.8 * MP5_MM, 0.4 * MP5_MM, 12),
        mats.darkRecess,
        false,
        false,
      );
      dimple.rotation.x = Math.PI * 0.5;
      dimple.position.set(sx(ws), -2.0 * MP5_MM, side * 21.45 * MP5_MM);
      endcapGroup.add(dimple);
    }
  }

  // Underside A3 release lever (s = -184 mm, u = -24 mm, 16 mm wide x 20 mm curved finger tab)
  const relShape = new THREE.Shape();
  relShape.moveTo(-6.0 * MP5_MM, 0);
  relShape.lineTo(14.0 * MP5_MM, 0);
  relShape.quadraticCurveTo(16.0 * MP5_MM, -5.0 * MP5_MM, 10.0 * MP5_MM, -7.5 * MP5_MM);
  relShape.lineTo(-4.0 * MP5_MM, -5.5 * MP5_MM);
  relShape.closePath();
  const relLever = makeMesh(
    new THREE.ExtrudeGeometry(relShape, {
      depth: 16.0 * MP5_MM,
      bevelEnabled: true,
      bevelThickness: 0.7 * MP5_MM,
      bevelSize: 0.6 * MP5_MM,
      bevelSegments: 2,
    }),
    mats.stockStrutSteel,
  );
  relLever.position.set(sx(-184), -24.0 * MP5_MM, -8.0 * MP5_MM);
  endcapGroup.add(relLever);

  // Left-side (-r = +Z) ONLY: welded vertical steel sling bar loop flush against left endcap flank!
  const endcapSlingBoss = makeMesh(
    new THREE.BoxGeometry(5.6 * MP5_MM, 16.5 * MP5_MM, 4.0 * MP5_MM),
    darkSteel,
  );
  endcapSlingBoss.position.set(sx(-189), 6.0 * MP5_MM, 19.0 * MP5_MM);
  endcapGroup.add(endcapSlingBoss);

  const slingLoopCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(0, 8.5 * MP5_MM, -1.6 * MP5_MM),
      new THREE.Vector3(0, 8.5 * MP5_MM, 2.2 * MP5_MM),
      new THREE.Vector3(0, 0.0, 2.6 * MP5_MM),
      new THREE.Vector3(0, -8.5 * MP5_MM, 2.2 * MP5_MM),
      new THREE.Vector3(0, -8.5 * MP5_MM, -1.6 * MP5_MM),
    ],
    false,
  );
  const slingLoop = makeMesh(new THREE.TubeGeometry(slingLoopCurve, 18, 1.75 * MP5_MM, 10, false), mats.stockStrutSteel);
  slingLoop.position.set(sx(-189), 6.0 * MP5_MM, 21.6 * MP5_MM);
  endcapGroup.add(slingLoop);

  riflePivot.add(endcapGroup);

  // Sliding MP5A3 collapsible stock assembly (150 mm travel)
  const stockSlide = new THREE.Group();
  stockSlide.name = 'StockSlide';

  const armY = -2.0 * MP5_MM;
  const armCenterZ = 18.8 * MP5_MM;
  const armFrontS = -150;
  const armRearS = MP5_DIMS.buttpadRearExtendedS + 16; // -429 mm
  const armLen = (armFrontS - armRearS) * MP5_MM;

  // Twin sturdy stamped steel forks (4.8 x 14.0 mm) with chamfered edges, outer longitudinal flute & locking notches
  for (const side of [1, -1] as const) {
    const h = 7.0 * MP5_MM; // 14.0 mm vertical height
    const t = 2.4 * MP5_MM; // 4.8 mm thickness
    const fluteIn = t - 0.85 * MP5_MM;
    const fH = 3.2 * MP5_MM;
    const armShape = new THREE.Shape();
    // Outer cheek faces side (+r -> +x when side=1, -r -> -x when side=-1)
    if (side === 1) {
      armShape.moveTo(-t, -h + 0.8 * MP5_MM);
      armShape.lineTo(-t + 0.8 * MP5_MM, -h);
      armShape.lineTo(t - 0.8 * MP5_MM, -h);
      armShape.lineTo(t, -h + 0.8 * MP5_MM);
      armShape.lineTo(t, -fH);
      armShape.lineTo(fluteIn, -fH);
      armShape.lineTo(fluteIn, fH);
      armShape.lineTo(t, fH);
      armShape.lineTo(t, h - 0.8 * MP5_MM);
      armShape.lineTo(t - 0.8 * MP5_MM, h);
      armShape.lineTo(-t + 0.8 * MP5_MM, h);
      armShape.lineTo(-t, h - 0.8 * MP5_MM);
    } else {
      armShape.moveTo(-t, -h + 0.8 * MP5_MM);
      armShape.lineTo(-t + 0.8 * MP5_MM, -h);
      armShape.lineTo(t - 0.8 * MP5_MM, -h);
      armShape.lineTo(t, -h + 0.8 * MP5_MM);
      armShape.lineTo(t, h - 0.8 * MP5_MM);
      armShape.lineTo(t - 0.8 * MP5_MM, h);
      armShape.lineTo(-t + 0.8 * MP5_MM, h);
      armShape.lineTo(-t, h - 0.8 * MP5_MM);
      armShape.lineTo(-t, fH);
      armShape.lineTo(-fluteIn, fH);
      armShape.lineTo(-fluteIn, -fH);
      armShape.lineTo(-t, -fH);
    }
    armShape.closePath();

    const armGeo = new THREE.ExtrudeGeometry(armShape, { depth: armLen, bevelEnabled: false });
    armGeo.rotateY(Math.PI * 0.5);
    const arm = makeMesh(armGeo, mats.stockStrutSteel);
    arm.position.set(sx(armFrontS), armY, side * armCenterZ);
    stockSlide.add(arm);

    // 2 small dark semicircular locking detent notches along bottom edge matching collapsed/extended stops
    for (const notchS of [-282, -162]) {
      const notch = makeMesh(
        new THREE.CylinderGeometry(2.0 * MP5_MM, 2.0 * MP5_MM, 4.4 * MP5_MM, 12),
        mats.darkRecess,
        false,
        false,
      );
      notch.rotation.x = Math.PI * 0.5;
      notch.position.set(sx(notchS), armY - h + 0.5 * MP5_MM, side * armCenterZ);
      stockSlide.add(notch);
    }
  }

  // 1973+ Contoured Concave Welded Rubber Buttpad (R = 180 mm pocket, oval top/bottom taper & ~4 mm radiused edges!)
  const buttpadGroup = new THREE.Group();
  buttpadGroup.name = 'Buttpad';
  const bpRearX = sx(MP5_DIMS.buttpadRearExtendedS); // s = -445 mm extended
  const padMidU = -40.0 * MP5_MM;
  const padHalfH = 56.0 * MP5_MM; // 112 mm tall
  const Rconc = 180.0 * MP5_MM;
  const concaveOffsetX = (u: number) => {
    const dy = u - padMidU;
    return -(Rconc - Math.sqrt(Math.max(0.01, Rconc * Rconc - dy * dy)));
  };

  // Loft helper producing generous ~3.5 mm+ radiused vertical sides and smooth oval top/bottom taper
  const buildContouredPadLoft = (
    xFrontOffMm: number,
    xBackOffMm: number,
    midHalfWMm: number,
    sideEdgeRMm: number,
    topBottomTaper = 0.34,
  ): THREE.BufferGeometry => {
    const rows = 20;
    const segs = 28;
    const rings: THREE.Vector3[][] = [];
    for (let i = 0; i <= rows; i++) {
      const vNorm = (i / rows) * 2 - 1; // -1 (toe) -> +1 (heel)
      // Smooth rounded super-oval width taper (keeps full 38 mm across belly, tapers smoothly near top & bottom)
      const oval = Math.sqrt(Math.max(0.06, 1 - Math.pow(Math.abs(vNorm), 2.8) * (1 - Math.pow(1 - topBottomTaper, 2))));
      const u = padMidU + vNorm * padHalfH;
      const xC = bpRearX + concaveOffsetX(u);
      const xBack = xC + xBackOffMm * MP5_MM;
      const xFront = xC + xFrontOffMm * MP5_MM;
      const xMid = (xFront + xBack) * 0.5;
      const halfD = Math.max(1.0 * MP5_MM, (xBack - xFront) * 0.5);
      // Taper thickness slightly at extreme rounded ends so top/bottom read softly contoured
      const endSoft = Math.sqrt(Math.max(0.28, 1 - Math.pow(Math.abs(vNorm), 4.0) * 0.65));
      const dUse = halfD * endSoft;
      const halfW = midHalfWMm * oval * MP5_MM;
      const cr = Math.min(sideEdgeRMm * MP5_MM, halfW * 0.48, dUse * 0.72);
      const sec = sampleRoundedRect(dUse, halfW, cr, 6);
      const ring: THREE.Vector3[] = [];
      for (let j = 0; j < segs; j++) {
        const pt = sec[Math.floor((j / segs) * sec.length) % sec.length];
        ring.push(new THREE.Vector3(xMid + pt.d, u, pt.r));
      }
      rings.push(ring);
    }
    return buildLoftedGeometry(rings, { closeStart: true, closeEnd: true, flipWinding: false });
  };

  // Layer 1: Dark stamped steel backing flange following oval pad contour
  const flangeMesh = makeMesh(buildContouredPadLoft(-18.2, -12.6, 19.8, 3.2, 0.30), darkSteel);
  buttpadGroup.add(flangeMesh);

  // Layer 2: Softly contoured vulcanized rubber recoil pad (~4 mm+ rounded vertical sides & oval ends)
  const buttpad = makeMesh(buildContouredPadLoft(-13.2, 0.8, 19.4, 4.4, 0.36), mats.rubberButtpad);
  buttpad.name = 'ButtpadRubber';
  buttpadGroup.add(buttpad);

  // 7 rounded horizontal anti-slip traction ribs smoothly scaled to follow the oval buttpad taper
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    const u = padMidU - 38.0 * MP5_MM + t * 76.0 * MP5_MM;
    const vNorm = (u - padMidU) / padHalfH;
    const oval = Math.sqrt(Math.max(0.18, 1 - Math.pow(Math.abs(vNorm), 2.8) * (1 - Math.pow(1 - 0.36, 2))));
    const ribLen = 30.0 * oval * MP5_MM;
    const ribGeo = new THREE.CylinderGeometry(1.05 * MP5_MM, 1.05 * MP5_MM, ribLen, 10);
    const rib = makeMesh(ribGeo, mats.hkRubberPad);
    rib.rotation.x = Math.PI * 0.5;
    rib.position.set(bpRearX + concaveOffsetX(u) + 0.85 * MP5_MM, u, 0);
    buttpadGroup.add(rib);
  }

  stockSlide.add(buttpadGroup);
  riflePivot.add(stockSlide);

  // =========================================================================
  // 10b. CHAPTER 4: MILLIMETER BOX-UV NORMALIZATION + ANALYTIC CREVICE AO
  //      (Strictly inside riflePivot! Shared RifleMaterials are NEVER mutated!)
  // =========================================================================
  riflePivot.updateMatrixWorld(true);
  {
    const invPivot = new THREE.Matrix4().copy(riflePivot.matrixWorld).invert();
    const toPivot = new THREE.Matrix4();
    const seenUvGeos = new Set<THREE.BufferGeometry>();

    riflePivot.traverse((node) => {
      if (!(node instanceof THREE.Mesh) || Array.isArray(node.material)) return;
      const geo = node.geometry as THREE.BufferGeometry;
      if (geo.userData?.hasCustomPbrUVs || seenUvGeos.has(geo)) return;
      seenUvGeos.add(geo);

      const m = node.material;
      let tileMm: number = MP5_TILE_MM.phosphate;
      let alignU: 'f' | 'u' | undefined;

      if (m === matteSteel) tileMm = MP5_TILE_MM.enamel;
      else if (m === darkSteel) tileMm = MP5_TILE_MM.phosphate;
      else if (m === polymer) tileMm = MP5_TILE_MM.pebble;
      else if (m === polymerSmooth) tileMm = MP5_TILE_MM.polymerSmooth;
      else if (m === magSteel) {
        tileMm = MP5_TILE_MM.brushedSteel;
        alignU = 'u';
      } else if (m === stockRailSteel || m === boltSteel) {
        tileMm = MP5_TILE_MM.brushedSteel;
        alignU = 'f';
      } else if (m === mats.hkRubberPad) {
        tileMm = MP5_TILE_MM.rubber;
      } else if (m === cavityDark || m === innerBoreDark || m === whitePaintMat || m === redPaintMat || m === tritiumMat) {
        return;
      }

      toPivot.multiplyMatrices(invPivot, node.matrixWorld);
      normalizeBoxUVs(geo, tileMm * MP5_MM, MP5_WEAPON_BASIS.f, MP5_WEAPON_BASIS.u, MP5_WEAPON_BASIS.r, {
        alignU,
        toWeaponLocal: toPivot,
      });
    });

    applyWeaponCreviceAO(riflePivot, MP5_DIMS, MP5_S_ORIGIN_X, MP5_MM, geometries, extraMats);
  }

  // =========================================================================
  // 10c. CHAPTER 5: 1988 WEST-GERMAN ROLLMARKS, PROOF MARKS & FUNCTIONAL WEAR
  // =========================================================================
  const maxAniso = mats.hkEnamelSteel.normalMap?.anisotropy ?? 4;
  const entropyLayer = applyWeaponEntropy({
    riflePivot,
    magGroup,
    stockSlide,
    buttpadGroup,
    dims: MP5_DIMS,
    sx,
    mmScale: MP5_MM,
    sampleTropical: sampleTropicalPoint,
    maxAnisotropy: maxAniso,
  });

  // =========================================================================
  // 11. MUZZLE FLASH, POINT LIGHT, BRASS CASINGS & SMOKE POOLS
  // =========================================================================
  const muzzleFlashGroup = new THREE.Group();
  muzzleFlashGroup.position.set(MUZZLE_ORIGIN[0] - 0.14, MUZZLE_ORIGIN[1], MUZZLE_ORIGIN[2]);
  muzzleFlashGroup.visible = false;

  const muzzleFlashMats: THREE.MeshBasicMaterial[] = [];
  const makeFlashPlane = (w: number, h: number, rotX: number, rotY: number, offsetX: number) => {
    const mat = new THREE.MeshBasicMaterial({
      map: mats.muzzleFlashTex,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    muzzleFlashMats.push(mat);
    const geo = new THREE.PlaneGeometry(w, h);
    track(geo);
    const m = new THREE.Mesh(geo, mat);
    m.position.x = offsetX;
    m.rotation.set(rotX, rotY, 0);
    muzzleFlashGroup.add(m);
  };
  makeFlashPlane(1.45, 0.85, 0, 0, -0.52);
  makeFlashPlane(1.38, 0.82, Math.PI * 0.5, 0, -0.48);
  makeFlashPlane(0.95, 0.95, 0, Math.PI * 0.5, -0.06);
  riflePivot.add(muzzleFlashGroup);

  const muzzleLight = new THREE.PointLight(0xffa940, 0, 12, 1.8);
  muzzleLight.position.set(MUZZLE_ORIGIN[0] - 0.25, MUZZLE_ORIGIN[1] + 0.05, MUZZLE_ORIGIN[2]);
  riflePivot.add(muzzleLight);

  const casingPoints = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.044, 0.0),
    new THREE.Vector2(0.044, 0.016),
    new THREE.Vector2(0.036, 0.022),
    new THREE.Vector2(0.044, 0.030),
    new THREE.Vector2(0.042, 0.172),
    new THREE.Vector2(0.035, 0.174),
    new THREE.Vector2(0.035, 0.12),
    new THREE.Vector2(0.0, 0.12),
  ];
  const sharedCasingGeo = track(new THREE.LatheGeometry(casingPoints, 12));
  const casings: THREE.Mesh[] = [];
  for (let i = 0; i < MAX_CASINGS; i++) {
    const c = new THREE.Mesh(sharedCasingGeo, mats.brassCasing);
    c.visible = false;
    c.castShadow = !isSoftwareGl;
    root.add(c);
    casings.push(c);
  }

  const sharedSmokeGeo = track(new THREE.PlaneGeometry(1, 1));
  const smokeMeshes: THREE.Mesh[] = [];
  const smokeMats: THREE.MeshBasicMaterial[] = [];
  for (let i = 0; i < MAX_SMOKE; i++) {
    const sm = new THREE.MeshBasicMaterial({
      map: mats.smokeTex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(sharedSmokeGeo, sm);
    m.visible = false;
    root.add(m);
    smokeMeshes.push(m);
    smokeMats.push(sm);
  }

  return {
    root,
    riflePivot,
    boltCarrier,
    triggerShoe,
    selectorLever,
    magGroup,
    stockSlide,
    buttpadGroup,
    rearCapGroup: endcapGroup,
    rearApertureGroup,
    muzzleFlashGroup,
    muzzleFlashMats,
    muzzleLight,
    casings,
    smokeMeshes,
    smokeMats,
    setRearApertureWidth,
    dispose: () => {
      entropyLayer.dispose();
      currentApertureGeo.dispose();
      geometries.forEach((g) => g.dispose());
      extraMats.forEach((m) => m.dispose());
      muzzleFlashMats.forEach((m) => m.dispose());
      smokeMats.forEach((m) => m.dispose());
    },
  };
}
