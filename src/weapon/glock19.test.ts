import assert from 'node:assert/strict';
import test from 'node:test';
import {
  G19_DIMS,
  G19_GEN5_CROSS_PINS,
  G19_MM,
  G19_WEAPON_BASIS,
  buildGlockBullnose,
  buildGlockGripLoft,
  computeG19GripRings,
  computeG19ShortRecoil,
  g19LocalPoint,
  gripSpineSAtU,
} from './glock19';

function dot(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
): [number, number, number] {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

test('Glock 19 Gen 5 FS basis is strictly right-handed orthonormal matching MP5 convention', () => {
  const { f, u, r } = G19_WEAPON_BASIS;
  assert.ok(Math.abs(dot(f, f) - 1) < 1e-9);
  assert.ok(Math.abs(dot(u, u) - 1) < 1e-9);
  assert.ok(Math.abs(dot(r, r) - 1) < 1e-9);
  assert.ok(Math.abs(dot(f, u)) < 1e-9);
  assert.ok(Math.abs(dot(f, r)) < 1e-9);
  assert.ok(Math.abs(dot(u, r)) < 1e-9);
  assert.ok(dot(r, cross(f, u)) > 0.99, 'r . (f x u) must exceed 0.99');
});

test('G19_DIMS satisfies every official Glock 19 Gen 5 FS algebraic closure invariant', () => {
  assert.equal(G19_DIMS.muzzleS - G19_DIMS.gripHeelRearS, 185.0, 'OAL must equal 185 mm');
  assert.equal(G19_DIMS.slideFrontS - G19_DIMS.slideRearS, 174.0, 'Slide length must equal 174 mm');
  assert.equal(G19_DIMS.muzzleS - G19_DIMS.breechS, 102.0, 'Barrel length must equal 102 mm');
  assert.ok(Math.abs(G19_DIMS.muzzleS - G19_DIMS.slideFrontS - 0.8) < 1e-6, 'Muzzle proud 0.8 mm');
  assert.equal(G19_DIMS.frontSightS - G19_DIMS.rearSightS, 153.0, 'Sight radius must equal 153 mm');
  assert.equal(G19_DIMS.sightTopU - G19_DIMS.magBaseU, 128.0, 'Overall height must equal 128 mm');
  assert.equal(G19_DIMS.triggerFaceS - G19_DIMS.backstrapNeckS, 70.0, 'Trigger distance must equal 70 mm');
  assert.equal(-G19_DIMS.gripWebU, 20.0, 'Bore height above grip web must equal 20 mm');
  assert.ok(G19_DIMS.slideBotU - G19_DIMS.frameTopU > 0.4, 'Crisp slide-to-frame rail gap present');
  assert.equal(G19_DIMS.ejPortFrontS - G19_DIMS.ejPortRearS, 32.0, 'Ejection port axial span');
  assert.ok(G19_DIMS.ejPortTopR < 0, 'Ejection port wraps onto top deck past centerline');
  assert.equal(G19_DIMS.railSlotWidthMm, 5.0, 'Single Universal rail cross-slot width');
  assert.equal(G19_DIMS.railSlotDepthMm, 3.0, 'Single Universal rail cross-slot depth');
});

test('Grip spine rakes strictly rearward at ~22° with positive flare at Gen 5 magwell', () => {
  const web = g19LocalPoint(gripSpineSAtU(G19_DIMS.gripWebU), G19_DIMS.gripWebU, 0);
  const heel = g19LocalPoint(gripSpineSAtU(G19_DIMS.magwellBottomU), G19_DIMS.magwellBottomU, 0);
  const vec: [number, number, number] = [heel[0] - web[0], heel[1] - web[1], heel[2] - web[2]];
  const forwardProj = dot(vec, G19_WEAPON_BASIS.f);
  assert.ok(
    forwardProj < -25 * G19_MM,
    `Expected rearward grip rake < -25 mm along f, got ${forwardProj / G19_MM} mm`,
  );

  const rings = computeG19GripRings();
  assert.ok(rings.length >= 14, 'Grip loft must have >= 14 axial stations');
  const aboveFlare = rings.find((r) => r.uMm === -93.0 || r.uMm === -88.5)!;
  const bottom = rings[rings.length - 1];
  assert.ok(
    bottom.halfWidthMm - aboveFlare.halfWidthMm >= 1.8,
    'Gen 5 magwell must visibly flare at bottom rim',
  );
  assert.ok(
    bottom.halfDepthMm - aboveFlare.halfDepthMm >= 1.8,
    'Gen 5 magwell must visibly flare front-to-back at bottom rim',
  );
});

test('Lofted grip and Gen 5 bullnose geometries contain finite outward-facing normals', () => {
  const gripGeo = buildGlockGripLoft(32);
  const pos = gripGeo.attributes.position;
  const norm = gripGeo.attributes.normal;
  assert.ok(pos.count >= 14 * 32, 'Grip loft must meet smooth resolution floor');
  for (let i = 0; i < pos.count; i++) {
    assert.ok(Number.isFinite(pos.getX(i)) && Number.isFinite(pos.getY(i)) && Number.isFinite(pos.getZ(i)));
    const nLen = Math.hypot(norm.getX(i), norm.getY(i), norm.getZ(i));
    assert.ok(nLen > 0.5 && nLen < 1.5, `Invalid grip normal length ${nLen}`);
  }
  gripGeo.dispose();

  const noseGeo = buildGlockBullnose();
  const nPos = noseGeo.attributes.position;
  const nNorm = noseGeo.attributes.normal;
  assert.ok(nPos.count >= 36);
  for (let i = 0; i < nPos.count; i++) {
    assert.ok(Number.isFinite(nPos.getX(i)) && Number.isFinite(nPos.getY(i)) && Number.isFinite(nPos.getZ(i)));
    const len = Math.hypot(nNorm.getX(i), nNorm.getY(i), nNorm.getZ(i));
    assert.ok(len > 0.5 && len < 1.5, `Invalid bullnose normal length ${len}`);
  }
  noseGeo.dispose();
});

test('Browning short-recoil kinematics satisfy 3-phase lock, smoothstep tilt, and basis invariants', () => {
  // Phase 1: locked recoil (0.00 -> 0.12)
  const s0 = computeG19ShortRecoil(0.0);
  assert.equal(s0.slideBackMm, 0);
  assert.equal(s0.barrelBackMm, 0);
  assert.equal(s0.barrelTiltDeg, 0);
  assert.equal(s0.hoodDropMm, 0);

  const s06 = computeG19ShortRecoil(0.06);
  assert.equal(s06.barrelBackMm, s06.slideBackMm, 'Barrel must stay locked to slide in Phase 1');
  assert.equal(s06.barrelTiltDeg, 0);
  assert.equal(s06.hoodDropMm, 0);

  const s12 = computeG19ShortRecoil(0.12);
  assert.ok(Math.abs(s12.slideBackMm - 5.16) < 1e-6);
  assert.equal(s12.barrelBackMm, G19_DIMS.barrelStopMm, 'Barrel stops at 5.0 mm lug');
  assert.equal(s12.barrelTiltDeg, 0);
  assert.equal(s12.hoodDropMm, 0);

  // Phase 2: smoothstep unlock & tilt (0.12 -> 0.30)
  const s21 = computeG19ShortRecoil(0.21);
  assert.ok(s21.barrelTiltDeg > 1.8 && s21.barrelTiltDeg < 2.0, 'Mid-unlock should sit at half tilt');
  assert.ok(s21.hoodDropMm > 1.7 && s21.hoodDropMm < 1.9, 'Mid-unlock should sit at half hood drop');
  assert.equal(s21.barrelBackMm, G19_DIMS.barrelStopMm);

  const s30 = computeG19ShortRecoil(0.30);
  assert.equal(s30.barrelTiltDeg, G19_DIMS.barrelTiltMaxDeg);
  assert.equal(s30.hoodDropMm, G19_DIMS.barrelHoodDropMm);

  // Phase 3: unlocked over-travel & slide lock notch (0.30 -> 1.00)
  const s88 = computeG19ShortRecoil(G19_DIMS.slideLockQ);
  assert.ok(s88.slideBackMm > 37.0 && s88.slideBackMm < 38.5);
  assert.equal(s88.barrelBackMm, G19_DIMS.barrelStopMm);
  assert.equal(s88.barrelTiltDeg, G19_DIMS.barrelTiltMaxDeg);

  const s100 = computeG19ShortRecoil(1.0);
  assert.equal(s100.slideBackMm, G19_DIMS.slideMaxStrokeMm);
  assert.equal(s100.barrelBackMm, G19_DIMS.barrelStopMm);

  // Basis invariants: rotation.z = -barrelTiltRad on weapon-local f = (-1,0,0), u = (0,1,0)
  const cosT = Math.cos(-s88.barrelTiltRad);
  const sinT = Math.sin(-s88.barrelTiltRad);
  const barrelFwd: [number, number, number] = [
    G19_WEAPON_BASIS.f[0] * cosT - G19_WEAPON_BASIS.f[1] * sinT,
    G19_WEAPON_BASIS.f[0] * sinT + G19_WEAPON_BASIS.f[1] * cosT,
    0,
  ];
  assert.ok(
    dot(barrelFwd, G19_WEAPON_BASIS.u) > 0.05,
    `Unlocked barrel muzzle must tip nose-UP (dot > +0.05), got ${dot(barrelFwd, G19_WEAPON_BASIS.u)}`,
  );
  const rearHoodDropLocal = -G19_DIMS.barrelPivotSMm * Math.sin(s88.barrelTiltRad) * G19_MM;
  assert.ok(
    rearHoodDropLocal < -2.5 * G19_MM,
    `Rear chamber hood must drop > 2.5 mm, got ${rearHoodDropLocal / G19_MM} mm`,
  );

  // Slide moves strictly rearward along -f
  const slideDelta = g19LocalPoint(-s88.slideBackMm, 0, 0);
  assert.ok(dot(slideDelta, G19_WEAPON_BASIS.f) < -35 * G19_MM);

  // Clamping & monotonicity + C0 continuity check across dense sweep
  assert.equal(computeG19ShortRecoil(-0.5).q, 0);
  assert.equal(computeG19ShortRecoil(2.5).q, 1);
  assert.equal(computeG19ShortRecoil(Number.NaN).q, 0);
  let prev = computeG19ShortRecoil(0);
  for (let i = 1; i <= 100; i++) {
    const cur = computeG19ShortRecoil(i / 100);
    assert.ok(cur.slideBackMm >= prev.slideBackMm);
    assert.ok(cur.barrelBackMm >= prev.barrelBackMm);
    assert.ok(cur.barrelTiltDeg >= prev.barrelTiltDeg);
    assert.ok(cur.hoodDropMm >= prev.hoodDropMm);
    assert.ok(Math.abs(cur.barrelTiltDeg - prev.barrelTiltDeg) < 0.35, 'Smoothstep tilt must stay smooth');
    prev = cur;
  }
});

test('Glock 19 Gen 5 strictly enforces TWO steel cross-pins (no Gen 3/4 locking-block pin)', () => {
  assert.equal(G19_GEN5_CROSS_PINS.length, 2, 'Gen 5 frame must have strictly 2 cross-pins');
  const [triggerPin, housingPin] = G19_GEN5_CROSS_PINS;
  assert.equal(triggerPin.diameterMm, 4.0);
  assert.equal(triggerPin.sMm, 4.0);
  assert.equal(triggerPin.uMm, -22.0);
  assert.equal(housingPin.diameterMm, 3.0);
  assert.equal(housingPin.sMm, -50.0);
  assert.equal(housingPin.uMm, -26.0);
});
