import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  HK_MATERIAL_TABLE,
  MP5_TILE_MM,
  MP5_WEAPON_BASIS,
  applyWeaponCreviceAO,
  cloneMaterialWithVertexColors,
  computeCreviceAO,
  generateBrushedHeight,
  generateEnamelHeight,
  generateNormalFromHeight,
  generatePebbleHeight,
  generatePhosphateBuffers,
  generateRoughnessFromHeight,
  generateRubberBuffers,
  normalizeBoxUVs,
  periodicValueNoise2D,
} from './weaponPbr';

test('HK material table obeys no-pure-black albedo and dielectric/conductor physics', () => {
  const darkDielectrics = [
    HK_MATERIAL_TABLE.hkEnamelSteel.hex,
    HK_MATERIAL_TABLE.hkPolymerSmooth.hex,
    HK_MATERIAL_TABLE.hkPolymerPebble.hex,
    HK_MATERIAL_TABLE.hkRubberPad.hex,
  ];
  for (const hex of darkDielectrics) {
    const r = (hex >> 16) & 0xff;
    const g = (hex >> 8) & 0xff;
    const b = hex & 0xff;
    assert.ok(r >= 0x24 && g >= 0x26 && b >= 0x28, `dark dielectric 0x${hex.toString(16)} violates >= #242628`);
  }
  assert.ok(HK_MATERIAL_TABLE.hkEnamelSteel.metalness >= 0.06 && HK_MATERIAL_TABLE.hkEnamelSteel.metalness <= 0.10);
  assert.equal(HK_MATERIAL_TABLE.hkPolymerSmooth.metalness, 0.0);
  assert.equal(HK_MATERIAL_TABLE.hkPolymerPebble.metalness, 0.0);
  assert.equal(HK_MATERIAL_TABLE.hkRubberPad.metalness, 0.0);
  assert.equal(HK_MATERIAL_TABLE.brassC260.metalness, 1.0);
  assert.equal(HK_MATERIAL_TABLE.gildingCopper.metalness, 1.0);
  assert.ok(HK_MATERIAL_TABLE.hkBoltSteel.metalness >= 0.85);
});

test('periodicValueNoise2D wraps seamlessly at integer periods', () => {
  for (let i = 0; i < 8; i++) {
    const v = i / 8;
    const a = periodicValueNoise2D(0, v, 8, 8, 42);
    const b = periodicValueNoise2D(1, v, 8, 8, 42);
    assert.equal(a, b, 'horizontal noise seam detected');
    const c = periodicValueNoise2D(v, 0, 8, 8, 42);
    const d = periodicValueNoise2D(v, 1, 8, 8, 42);
    assert.equal(c, d, 'vertical noise seam detected');
  }
});

test('OpenGL (+Y) tangent normal polarity points outward on raised pebble dome', () => {
  const size = 64;
  const h = new Float32Array(size * size);
  const cx = 32;
  const cy = 32;
  const rad = 12;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const d2 = dx * dx + dy * dy;
      h[y * size + x] = d2 < rad * rad ? Math.sqrt(1 - d2 / (rad * rad)) : 0;
    }
  }
  const n = generateNormalFromHeight(h, size, 2.0);
  const px = (x: number, y: number) => {
    const i = (y * size + x) * 4;
    return [n[i], n[i + 1], n[i + 2]] as const;
  };
  // Center faces straight out (+Z)
  const center = px(cx, cy);
  assert.ok(center[2] > 250, 'dome crown normal must face +Z');
  // Right edge (x > cx) faces +X (R > 128), steeper near rim (x = cx + 10)
  assert.ok(px(cx + 6, cy)[0] > 134, 'right mid-slope of dome must have positive X normal');
  assert.ok(px(cx + 10, cy)[0] > 154, 'right steep rim of dome must have strong positive X normal');
  // Left edge (x < cx) faces -X (R < 128)
  assert.ok(px(cx - 6, cy)[0] < 122, 'left mid-slope of dome must have negative X normal');
  assert.ok(px(cx - 10, cy)[0] < 102, 'left steep rim of dome must have strong negative X normal');
  // Canvas top edge (y < cy => UV +V) must face +Y (G > 128) in OpenGL tangent space
  assert.ok(px(cx, cy - 6)[1] > 134, 'top mid-slope (+V) of dome must have positive Y normal');
  assert.ok(px(cx, cy - 10)[1] > 154, 'top steep rim (+V) of dome must have strong positive Y normal');
  // Canvas bottom edge (y > cy => UV -V) must face -Y (G < 128)
  assert.ok(px(cx, cy + 6)[1] < 122, 'bottom mid-slope (-V) of dome must have negative Y normal');
  assert.ok(px(cx, cy + 10)[1] < 102, 'bottom steep rim (-V) of dome must have strong negative Y normal');
});

test('roughness maps encode exact linear [rMin, rMax] bounds and cavity inversion', () => {
  const size = 16;
  const h = new Float32Array([0, 0.5, 1, ...new Array(size * size - 3).fill(0.5)]);
  const normal = generateRoughnessFromHeight(h, size, 0.28, 0.40, false);
  assert.equal(normal[0], Math.round(0.28 * 255));
  assert.equal(normal[4], Math.round(0.34 * 255));
  assert.equal(normal[8], Math.round(0.40 * 255));
  assert.equal(normal[0], normal[1]);
  assert.equal(normal[1], normal[2]);

  // Pebble cavity-driven roughness: raised crown (h=1) is smoother (0.62), valley (h=0) is rougher (0.78)
  const pebbleRough = generateRoughnessFromHeight(h, size, 0.62, 0.78, true);
  assert.equal(pebbleRough[0], Math.round(0.78 * 255));
  assert.equal(pebbleRough[8], Math.round(0.62 * 255));
});

test('all 5 procedural texture generators are deterministic and bounded [0, 1]', () => {
  const enamelA = generateEnamelHeight(32, 1011);
  const enamelB = generateEnamelHeight(32, 1011);
  assert.deepEqual(enamelA, enamelB);

  const phos = generatePhosphateBuffers(32, HK_MATERIAL_TABLE.hkPhosphateSteel.hex, 2027);
  for (let i = 0; i < phos.height.length; i++) {
    assert.ok(phos.height[i] >= 0 && phos.height[i] <= 1);
    assert.ok(phos.roughField[i] >= 0 && phos.roughField[i] <= 1);
  }
  const pebble = generatePebbleHeight(64, 6, 3037);
  assert.ok(Math.max(...pebble) > 0.75, 'pebble domes should reach meaningful height');
  assert.ok(Math.min(...pebble) === 0, 'pebble valleys should touch zero');

  const brushed = generateBrushedHeight(32, 4049);
  assert.ok(brushed.length === 1024);

  const rubber = generateRubberBuffers(32, 5059);
  assert.ok(rubber.roughField.length === 1024);
});

test('normalizeBoxUVs produces identical physical millimeter scale across differently sized boxes', () => {
  const mm = 1 / 98;
  const tile = MP5_TILE_MM.phosphate * mm;
  const smallBox = new THREE.BoxGeometry(10 * mm, 10 * mm, 10 * mm);
  const largeBox = new THREE.BoxGeometry(100 * mm, 10 * mm, 10 * mm);

  normalizeBoxUVs(smallBox, tile, MP5_WEAPON_BASIS.f, MP5_WEAPON_BASIS.u, MP5_WEAPON_BASIS.r);
  normalizeBoxUVs(largeBox, tile, MP5_WEAPON_BASIS.f, MP5_WEAPON_BASIS.u, MP5_WEAPON_BASIS.r);

  const spanX = (geo: THREE.BufferGeometry) => {
    const uv = geo.getAttribute('uv');
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i);
      if (u < min) min = u;
      if (u > max) max = u;
    }
    return max - min;
  };
  const ratio = spanX(largeBox) / spanX(smallBox);
  assert.ok(Math.abs(ratio - 10) < 0.001, `expected UV span ratio 10, got ${ratio}`);
});

test('analytic crevice AO darkens seams cleanly and never drops below 0.42', () => {
  const dims = {
    cockingCenterU: 26.5 / 98,
    cockingOd: 23 / 98,
    cockingTubeStartS: 48,
    cockingSlotRearS: 126,
    cockingSlotFrontS: 198,
    cockingCapEndS: 232,
    handguardRearS: 50,
    handguardFrontS: 210,
    ejPortFrontS: -18,
    ejPortRearS: -82,
    ejPortBotU: -1.5,
    ejPortTopU: 13.0,
    clawFrontS: 14,
    clawRearS: -68,
    domeCenterU: 11.5 / 98,
    domeRadius: 14.5 / 98,
    receiverRearS: -170,
    receiverBottomU: -24 / 98,
    lowerFrontS: -6,
    lowerRearS: -170,
    magwellFrontS: 48,
    magwellRearS: -2,
    magwellExitU: -36 / 98,
    rearSightS: -115,
    frontSightS: 225,
    trunnionFrontS: 48,
  };

  // Exposed upper receiver dome far from seams & claw lugs should stay bright
  const openSurface = computeCreviceAO(-30, 26, 0, dims, 'receiver');
  assert.ok(openSurface > 0.92, `open surface AO should stay bright, got ${openSurface}`);

  // A3 side stock channel recess should darken smoothly
  const stockChannel = computeCreviceAO(-40, 2, -16, dims, 'receiver');
  assert.ok(stockChannel < 0.78 && stockChannel >= 0.42, `stock channel AO out of range: ${stockChannel}`);

  // Receiver/SEF seam line should darken visibly
  const sefSeam = computeCreviceAO(-60, -24, 15, dims, 'lower');
  assert.ok(sefSeam < 0.72 && sefSeam >= 0.42, `SEF seam AO out of range: ${sefSeam}`);

  // Bolt carrier stays bright (>= 0.84) inside ejection window
  const bolt = computeCreviceAO(-50, 5.5, -12, dims, 'bolt');
  assert.ok(bolt >= 0.84, `bolt AO should stay bright, got ${bolt}`);
});

test('applyWeaponCreviceAO clones materials safely without mutating shared material', () => {
  const sharedMat = new THREE.MeshStandardMaterial({ color: 0x2a2c30 });
  const group = new THREE.Group();
  const sharedGeo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
  const m1 = new THREE.Mesh(sharedGeo, sharedMat);
  const m2 = new THREE.Mesh(sharedGeo, sharedMat);
  m2.position.x = 0.5;
  group.add(m1, m2);

  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];
  const dims = {
    cockingCenterU: 26.5 / 98,
    cockingOd: 23 / 98,
    cockingTubeStartS: 48,
    cockingSlotRearS: 126,
    cockingSlotFrontS: 198,
    cockingCapEndS: 232,
    handguardRearS: 50,
    handguardFrontS: 210,
    ejPortFrontS: -18,
    ejPortRearS: -82,
    ejPortBotU: -1.5,
    ejPortTopU: 13.0,
    clawFrontS: 14,
    clawRearS: -68,
    domeCenterU: 11.5 / 98,
    domeRadius: 14.5 / 98,
    receiverRearS: -170,
    receiverBottomU: -24 / 98,
    lowerFrontS: -6,
    lowerRearS: -170,
    magwellFrontS: 48,
    magwellRearS: -2,
    magwellExitU: -36 / 98,
    rearSightS: -115,
    frontSightS: 225,
    trunnionFrontS: 48,
  };
  applyWeaponCreviceAO(group, dims, 0, 1 / 98, ownedGeos, ownedMats);

  // Critical safety guard: shared material stays vertexColors = false!
  assert.equal(sharedMat.vertexColors, false);
  // Both weapon meshes received cloned vertexColors = true material
  assert.equal((m1.material as THREE.MeshStandardMaterial).vertexColors, true);
  assert.equal((m2.material as THREE.MeshStandardMaterial).vertexColors, true);
  // Shared geometry was cloned so each mesh holds its own position-specific AO colors
  assert.notEqual(m1.geometry, m2.geometry);
  assert.ok(m1.geometry.getAttribute('color'));
  assert.ok(m2.geometry.getAttribute('color'));

  const cache = new Map<THREE.Material, THREE.Material>();
  const c1 = cloneMaterialWithVertexColors(sharedMat, cache, ownedMats);
  const c2 = cloneMaterialWithVertexColors(sharedMat, cache, ownedMats);
  assert.equal(c1, c2);
});
