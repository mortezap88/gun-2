import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ENTROPY_DECAL_OFFSET_MM,
  buildAxialWearBuffer,
  buildBrassKissBuffer,
  buildCurvedDomeDecalGeometry,
  buildDebossedNormalFromAlpha,
  buildMuzzleSootBuffer,
  buildOilHaloBuffer,
  computeSefLabelCoords,
} from './weaponEntropy.ts';

test('curved dome decal vertices conform strictly to R_dome + 0.08 mm with outward normals', () => {
  const mm = 1 / 98;
  const sx = (s: number) => -0.738 - s * mm;
  const domeCenterU = 11.5;
  const domeR = 14.5;
  const geo = buildCurvedDomeDecalGeometry(sx, mm, -27, 48, 14.5, domeCenterU, domeR, ENTROPY_DECAL_OFFSET_MM);

  const pos = geo.getAttribute('position');
  const norm = geo.getAttribute('normal');
  const expectedR = domeR + ENTROPY_DECAL_OFFSET_MM;

  for (let i = 0; i < pos.count; i++) {
    const yMm = pos.getY(i) / mm - domeCenterU;
    const zMm = pos.getZ(i) / mm;
    const rMm = Math.hypot(yMm, zMm);
    assert.ok(
      Math.abs(rMm - expectedR) < 1e-4,
      `vertex ${i} radius ${rMm} deviated from ${expectedR}`,
    );
    // Outward normal points strictly upward (+u > 0.8) across ±28.5° top arc
    assert.ok(norm.getY(i) > 0.8, `vertex ${i} normal Y should face upward, got ${norm.getY(i)}`);
  }
  geo.dispose();
});

test('SEF paint-fill positions place S (+45°), E (0°), F (-45°) forward-facing on BOTH cheeks', () => {
  const left = computeSefLabelCoords('left', 512, 42, 13.5);
  const right = computeSefLabelCoords('right', 512, 42, 13.5);

  // Left cheek (+Z): forward is canvas LEFT (-X)
  assert.ok(left[0].letter === 'S' && left[0].x < 256 && left[0].y < 256 && left[0].color === '#E4E4DE');
  assert.ok(left[1].letter === 'E' && left[1].x < 256 && Math.abs(left[1].y - 256) < 1e-3 && left[1].color === '#C4322B');
  assert.ok(left[2].letter === 'F' && left[2].x < 256 && left[2].y > 256 && left[2].color === '#C4322B');

  // Right cheek (-Z, rotY=PI): forward is canvas RIGHT (+X), S still top, F still bottom
  assert.ok(right[0].letter === 'S' && right[0].x > 256 && right[0].y < 256 && right[0].color === '#E4E4DE');
  assert.ok(right[1].letter === 'E' && right[1].x > 256 && Math.abs(right[1].y - 256) < 1e-3 && right[1].color === '#C4322B');
  assert.ok(right[2].letter === 'F' && right[2].x > 256 && right[2].y > 256 && right[2].color === '#C4322B');

  // Equal radial distance around selector pivot
  for (const item of [...left, ...right]) {
    const rMm = (Math.hypot(item.x - 256, item.y - 256) / 512) * 42;
    assert.ok(Math.abs(rMm - 13.5) < 0.05, `expected 13.5 mm radius, got ${rMm}`);
  }
});

test('debossed normal map tilts inward around stamped alpha cavity edges (OpenGL +Y)', () => {
  const w = 32;
  const h = 32;
  const alpha = new Uint8Array(w * h);
  for (let y = 10; y <= 22; y++) {
    for (let x = 10; x <= 22; x++) {
      alpha[y * w + x] = 255;
    }
  }
  const n = buildDebossedNormalFromAlpha(alpha, w, h, 2.5);
  const rAt = (x: number, y: number) => n[(y * w + x) * 4];
  const gAt = (x: number, y: number) => n[(y * w + x) * 4 + 1];

  // Right wall of recess (x=22): height rises to the right => -dh/dU < 0 (faces left into cavity)
  assert.ok(rAt(22, 16) < 110, `right cavity edge should face -X, got R=${rAt(22, 16)}`);
  assert.ok(rAt(10, 16) > 145, `left cavity edge should face +X, got R=${rAt(10, 16)}`);
  // Bottom wall of recess (y=22): height drops moving up (canvas y-1) => +V gradient negative => -dh/dV > 0 (faces +Y)
  assert.ok(gAt(16, 22) > 145, `bottom cavity edge should face +Y, got G=${gAt(16, 22)}`);
  assert.ok(gAt(16, 10) < 110, `top cavity edge should face -Y, got G=${gAt(16, 10)}`);
});

test('muzzle carbon soot is dry matte #1B1B1D, zero behind 228 mm, strongest at 255 mm crown', () => {
  const w = 128;
  const h = 32;
  const rgba = buildMuzzleSootBuffer(w, h, 228, 255, 5101);
  let rearMaxA = 0;
  let crownSumA = 0;
  for (let y = 0; y < h; y++) {
    const iRear = (y * w + 0) * 4;
    const iCrown = (y * w + (w - 1)) * 4;
    rearMaxA = Math.max(rearMaxA, rgba[iRear + 3]);
    crownSumA += rgba[iCrown + 3] / 255;
    assert.equal(rgba[iCrown], 0x1b);
    assert.equal(rgba[iCrown + 1], 0x1b);
    assert.equal(rgba[iCrown + 2], 0x1d);
  }
  const crownMeanA = crownSumA / h;
  assert.equal(rearMaxA, 0, 'soot must fade completely to 0 behind s = 228 mm');
  assert.ok(crownMeanA > 0.5 && crownMeanA < 0.72, `crown soot mean alpha expected ~0.65, got ${crownMeanA}`);
});

test('axial stock-rail wear streaks align strictly parallel to U (+f) and concentrate along edges', () => {
  const w = 128;
  const h = 64;
  const rgba = buildAxialWearBuffer(w, h, 0.42, 5207);
  let edgeSum = 0;
  let midSum = 0;
  for (let x = 0; x < w; x++) {
    edgeSum += rgba[(4 * w + x) * 4 + 3] + rgba[((h - 5) * w + x) * 4 + 3];
    midSum += rgba[(Math.floor(h / 2) * w + x) * 4 + 3] * 2;
  }
  assert.ok(edgeSum > midSum * 3, 'rail edge wear must clearly exceed untouched center flute');
  // Max alpha budget restraint
  let maxA = 0;
  for (let i = 3; i < rgba.length; i += 4) maxA = Math.max(maxA, rgba[i] / 255);
  assert.ok(maxA <= 0.43, `axial wear must remain restrained, got max alpha ${maxA}`);
});

test('CLP oil halo and brass deflector kiss stay within restrained alpha budgets and soft edges', () => {
  const oil = buildOilHaloBuffer(64, 0.34);
  let oilMax = 0;
  for (let i = 3; i < oil.length; i += 4) oilMax = Math.max(oilMax, oil[i] / 255);
  assert.ok(oilMax > 0.25 && oilMax <= 0.35, `oil halo alpha budget violated: ${oilMax}`);
  assert.equal(oil[(32 * 64 + 32) * 4 + 3] < 40, true, 'oil halo center (pin seat) stays clear');
  assert.equal(oil[3], 0, 'oil halo outer corners must be fully transparent');

  const kiss = buildBrassKissBuffer(64, 5309);
  let kissMax = 0;
  for (let i = 3; i < kiss.length; i += 4) kissMax = Math.max(kissMax, kiss[i] / 255);
  assert.ok(kissMax > 0.25 && kissMax <= 0.76, `brass kiss alpha budget violated: ${kissMax}`);
  assert.equal(kiss[3], 0, 'brass kiss edges must fade cleanly to transparent');
});
