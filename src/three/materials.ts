import * as THREE from 'three';
import {
  HK_MATERIAL_TABLE,
  generateBrushedHeight,
  generateEnamelHeight,
  generateNormalFromHeight,
  generatePebbleHeight,
  generatePhosphateBuffers,
  generateRoughnessFromHeight,
  generateRubberBuffers,
  generateSmoothMoldHeight,
} from '../weapon/weaponPbr';

export interface RifleMaterials {
  // Legacy keys preserved for SimulationEngine, CameraModeVisuals, and weapon builders
  receiverSteel: THREE.MeshPhysicalMaterial;
  magSteel: THREE.MeshPhysicalMaterial;
  anodizedAluminum: THREE.MeshPhysicalMaterial;
  nitrideSteel: THREE.MeshPhysicalMaterial;
  stockStrutSteel: THREE.MeshPhysicalMaterial;
  polymerGrip: THREE.MeshPhysicalMaterial;
  rubberButtpad: THREE.MeshPhysicalMaterial;
  boltSteel: THREE.MeshPhysicalMaterial;
  darkRecess: THREE.MeshStandardMaterial;
  brassCasing: THREE.MeshPhysicalMaterial;
  chargingKnob: THREE.MeshPhysicalMaterial;
  decalLeftMagwell: THREE.MeshStandardMaterial;
  decalRightMagwell: THREE.MeshStandardMaterial;
  decalLeftSelector: THREE.MeshStandardMaterial;
  decalRightSelector: THREE.MeshStandardMaterial;
  decalMagHeel: THREE.MeshStandardMaterial;
  // Chapter 4 — Authentic HK MP5A3 material chemistry keys
  hkEnamelSteel: THREE.MeshPhysicalMaterial;
  hkPhosphateSteel: THREE.MeshPhysicalMaterial;
  hkMagSteel: THREE.MeshPhysicalMaterial;
  hkStockRailSteel: THREE.MeshPhysicalMaterial;
  hkBoltSteel: THREE.MeshPhysicalMaterial;
  hkBareEdgeSteel: THREE.MeshPhysicalMaterial;
  hkPolymerSmooth: THREE.MeshPhysicalMaterial;
  hkPolymerPebble: THREE.MeshPhysicalMaterial;
  hkRubberPad: THREE.MeshPhysicalMaterial;
  hkCavityDark: THREE.MeshStandardMaterial;
  innerBoreDark: THREE.MeshStandardMaterial;
  brassC260: THREE.MeshPhysicalMaterial;
  gildingCopper: THREE.MeshPhysicalMaterial;
  paintWhite: THREE.MeshStandardMaterial;
  paintRed: THREE.MeshStandardMaterial;
  tritiumGlow: THREE.MeshStandardMaterial;
  muzzleFlashTex: THREE.CanvasTexture;
  smokeTex: THREE.CanvasTexture;
  contactShadowTex: THREE.CanvasTexture;
  textures: THREE.Texture[];
  dispose: () => void;
}

function seededNoise(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function configureTexture(
  tex: THREE.CanvasTexture,
  anisotropy: number,
  isColor = false,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  if (repeatX !== 1 || repeatY !== 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a tiled CanvasTexture from a raw RGBA pixel buffer with strict Three.js PBR settings:
 * - Albedo/color maps -> THREE.SRGBColorSpace
 * - Data maps (normal/roughness/metalness/ao) -> THREE.NoColorSpace (linear)
 * - RepeatWrapping, linear mipmaps, and clamped anisotropy.
 */
function makeTiledCanvasTexture(
  rgba: Uint8ClampedArray,
  size: number,
  anisotropy: number,
  isColor: boolean,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  img.data.set(rgba);
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = Math.max(1, Math.min(8, anisotropy || 4));
  tex.needsUpdate = true;
  return tex;
}

interface ProceduralPbrTextureCache {
  enamelNormal: THREE.CanvasTexture;
  enamelRough: THREE.CanvasTexture;
  phosphateAlbedo: THREE.CanvasTexture;
  phosphateNormal: THREE.CanvasTexture;
  phosphateRough: THREE.CanvasTexture;
  pebbleNormal: THREE.CanvasTexture;
  pebbleRough: THREE.CanvasTexture;
  smoothMoldNormal: THREE.CanvasTexture;
  smoothMoldRough: THREE.CanvasTexture;
  brushedNormal: THREE.CanvasTexture;
  brushedMagRough: THREE.CanvasTexture;
  brushedRailRough: THREE.CanvasTexture;
  brushedBoltRough: THREE.CanvasTexture;
  brushedBrassRough: THREE.CanvasTexture;
  rubberNormal: THREE.CanvasTexture;
  rubberRough: THREE.CanvasTexture;
  all: THREE.CanvasTexture[];
  refCount: number;
}

let cachedPbrSets: ProceduralPbrTextureCache | null = null;

function acquireProceduralPbrSets(maxAnisotropy: number): ProceduralPbrTextureCache {
  const aniso = Math.max(1, Math.min(8, maxAnisotropy || 4));
  if (cachedPbrSets) {
    cachedPbrSets.refCount += 1;
    for (const t of cachedPbrSets.all) {
      if (t.anisotropy !== aniso) t.anisotropy = aniso;
    }
    return cachedPbrSets;
  }

  // 1. enamelSet (512x512): multi-octave periodic orange-peel spray texture
  const enamelSize = 512;
  const enamelHeight = generateEnamelHeight(enamelSize, 1011);
  const enamelNormal = makeTiledCanvasTexture(
    generateNormalFromHeight(enamelHeight, enamelSize, 0.9),
    enamelSize,
    aniso,
    false,
  );
  const enamelRough = makeTiledCanvasTexture(
    generateRoughnessFromHeight(
      enamelHeight,
      enamelSize,
      HK_MATERIAL_TABLE.hkEnamelSteel.roughnessRange[0],
      HK_MATERIAL_TABLE.hkEnamelSteel.roughnessRange[1],
      false,
    ),
    enamelSize,
    aniso,
    false,
  );

  // 2. phosphateSet (512x512): isotropic salt crystal + oil clouds + +/-6% sRGB mottling
  const phosSize = 512;
  const phos = generatePhosphateBuffers(phosSize, HK_MATERIAL_TABLE.hkPhosphateSteel.hex, 2027);
  const phosphateAlbedo = makeTiledCanvasTexture(phos.albedoRgba, phosSize, aniso, true);
  const phosphateNormal = makeTiledCanvasTexture(
    generateNormalFromHeight(phos.height, phosSize, 1.45),
    phosSize,
    aniso,
    false,
  );
  const phosphateRough = makeTiledCanvasTexture(
    generateRoughnessFromHeight(
      phos.roughField,
      phosSize,
      HK_MATERIAL_TABLE.hkPhosphateSteel.roughnessRange[0],
      HK_MATERIAL_TABLE.hkPhosphateSteel.roughnessRange[1],
      false,
    ),
    phosSize,
    aniso,
    false,
  );

  // 3. pebbleSet (512x512): tileable Voronoi hemisphere stipple + cavity-driven roughness
  //    (0.62 on worn raised crowns, 0.78 inside matte valleys)
  const pebbleSize = 512;
  const pebbleHeight = generatePebbleHeight(pebbleSize, 34, 3037);
  const pebbleNormal = makeTiledCanvasTexture(
    generateNormalFromHeight(pebbleHeight, pebbleSize, 3.8),
    pebbleSize,
    aniso,
    false,
  );
  const pebbleRough = makeTiledCanvasTexture(
    generateRoughnessFromHeight(
      pebbleHeight,
      pebbleSize,
      HK_MATERIAL_TABLE.hkPolymerPebble.roughnessRange[0],
      HK_MATERIAL_TABLE.hkPolymerPebble.roughnessRange[1],
      true,
    ),
    pebbleSize,
    aniso,
    false,
  );

  // 3b. smoothMoldSet (256x256): subtle injection-molded grain for SEF frame & collars
  const smoothSize = 256;
  const smoothHeight = generateSmoothMoldHeight(smoothSize, 6067);
  const smoothMoldNormal = makeTiledCanvasTexture(
    generateNormalFromHeight(smoothHeight, smoothSize, 0.55),
    smoothSize,
    aniso,
    false,
  );
  const smoothMoldRough = makeTiledCanvasTexture(
    generateRoughnessFromHeight(
      smoothHeight,
      smoothSize,
      HK_MATERIAL_TABLE.hkPolymerSmooth.roughnessRange[0],
      HK_MATERIAL_TABLE.hkPolymerSmooth.roughnessRange[1],
      false,
    ),
    smoothSize,
    aniso,
    false,
  );

  // 4. brushedSteelSet (512x512): 16:1 anisotropic machining streaks along U
  const brushedSize = 512;
  const brushedHeight = generateBrushedHeight(brushedSize, 4049);
  const brushedNormal = makeTiledCanvasTexture(
    generateNormalFromHeight(brushedHeight, brushedSize, 0.8),
    brushedSize,
    aniso,
    false,
  );
  const brushedMagRough = makeTiledCanvasTexture(
    generateRoughnessFromHeight(
      brushedHeight,
      brushedSize,
      HK_MATERIAL_TABLE.hkMagSteel.roughnessRange[0],
      HK_MATERIAL_TABLE.hkMagSteel.roughnessRange[1],
      false,
    ),
    brushedSize,
    aniso,
    false,
  );
  const brushedRailRough = makeTiledCanvasTexture(
    generateRoughnessFromHeight(
      brushedHeight,
      brushedSize,
      HK_MATERIAL_TABLE.hkStockRailSteel.roughnessRange[0],
      HK_MATERIAL_TABLE.hkStockRailSteel.roughnessRange[1],
      false,
    ),
    brushedSize,
    aniso,
    false,
  );
  const brushedBoltRough = makeTiledCanvasTexture(
    generateRoughnessFromHeight(
      brushedHeight,
      brushedSize,
      HK_MATERIAL_TABLE.hkBoltSteel.roughnessRange[0],
      HK_MATERIAL_TABLE.hkBoltSteel.roughnessRange[1],
      false,
    ),
    brushedSize,
    aniso,
    false,
  );
  const brushedBrassRough = makeTiledCanvasTexture(
    generateRoughnessFromHeight(
      brushedHeight,
      brushedSize,
      HK_MATERIAL_TABLE.brassC260.roughnessRange[0],
      HK_MATERIAL_TABLE.brassC260.roughnessRange[1],
      false,
    ),
    brushedSize,
    aniso,
    false,
  );

  // 5. rubberSet (256x256): vulcanized elastomer dust + chalky low-frequency variation
  const rubberSize = 256;
  const rubber = generateRubberBuffers(rubberSize, 5059);
  const rubberNormal = makeTiledCanvasTexture(
    generateNormalFromHeight(rubber.height, rubberSize, 1.25),
    rubberSize,
    aniso,
    false,
  );
  const rubberRough = makeTiledCanvasTexture(
    generateRoughnessFromHeight(
      rubber.roughField,
      rubberSize,
      HK_MATERIAL_TABLE.hkRubberPad.roughnessRange[0],
      HK_MATERIAL_TABLE.hkRubberPad.roughnessRange[1],
      false,
    ),
    rubberSize,
    aniso,
    false,
  );

  const all = [
    enamelNormal,
    enamelRough,
    phosphateAlbedo,
    phosphateNormal,
    phosphateRough,
    pebbleNormal,
    pebbleRough,
    smoothMoldNormal,
    smoothMoldRough,
    brushedNormal,
    brushedMagRough,
    brushedRailRough,
    brushedBoltRough,
    brushedBrassRough,
    rubberNormal,
    rubberRough,
  ];

  cachedPbrSets = {
    enamelNormal,
    enamelRough,
    phosphateAlbedo,
    phosphateNormal,
    phosphateRough,
    pebbleNormal,
    pebbleRough,
    smoothMoldNormal,
    smoothMoldRough,
    brushedNormal,
    brushedMagRough,
    brushedRailRough,
    brushedBoltRough,
    brushedBrassRough,
    rubberNormal,
    rubberRough,
    all,
    refCount: 1,
  };
  return cachedPbrSets;
}

function releaseProceduralPbrSets(cache: ProceduralPbrTextureCache): void {
  cache.refCount -= 1;
  if (cache.refCount <= 0) {
    cache.all.forEach((t) => t.dispose());
    if (cachedPbrSets === cache) cachedPbrSets = null;
  }
}

/** Crisp laser-etched decal texture helper with clean zero-bleed alpha padding */
function createTextDecalMaterial(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  anisotropy: number,
  textures: THREE.Texture[],
): THREE.MeshStandardMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, width, height);
  draw(ctx, width, height);
  const tex = configureTexture(new THREE.CanvasTexture(canvas), anisotropy, true);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  textures.push(tex);
  return new THREE.MeshStandardMaterial({
    map: tex,
    transparent: true,
    alphaTest: 0.05,
    roughness: 0.55,
    metalness: 0.1,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
}

function createMuzzleFlashTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;
  ctx.clearRect(0, 0, size, size);

  // Intense white-gold core + fiery orange outer bloom
  const outer = ctx.createRadialGradient(cx, cy, 4, cx, cy, size * 0.48);
  outer.addColorStop(0, 'rgba(255, 255, 238, 1)');
  outer.addColorStop(0.24, 'rgba(255, 206, 88, 0.96)');
  outer.addColorStop(0.52, 'rgba(255, 114, 24, 0.62)');
  outer.addColorStop(1, 'rgba(235, 62, 0, 0)');
  ctx.fillStyle = outer;
  ctx.fillRect(0, 0, size, size);

  // Sharp incandescent star spikes
  ctx.save();
  ctx.translate(cx, cy);
  const spikes = 12;
  for (let i = 0; i < spikes; i++) {
    ctx.rotate((Math.PI * 2) / spikes);
    const len = i % 2 === 0 ? size * 0.48 : size * 0.31;
    const g = ctx.createLinearGradient(0, 0, len, 0);
    g.addColorStop(0, 'rgba(255, 255, 245, 0.98)');
    g.addColorStop(0.42, 'rgba(255, 192, 68, 0.8)');
    g.addColorStop(1, 'rgba(255, 95, 12, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, -11);
    ctx.lineTo(len, 0);
    ctx.lineTo(0, 11);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSmokeTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = seededNoise(909);
  ctx.clearRect(0, 0, size, size);
  for (let i = 0; i < 16; i++) {
    const ox = size * 0.5 + (rand() - 0.5) * 26;
    const oy = size * 0.5 + (rand() - 0.5) * 26;
    const r = 24 + rand() * 24;
    const g = ctx.createRadialGradient(ox, oy, 2, ox, oy, r);
    g.addColorStop(0, 'rgba(130, 134, 140, 0.32)');
    g.addColorStop(0.55, 'rgba(155, 160, 168, 0.16)');
    g.addColorStop(1, 'rgba(180, 184, 190, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(ox, oy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 8, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(12, 13, 16, 0.46)');
  grad.addColorStop(0.45, 'rgba(12, 13, 16, 0.21)');
  grad.addColorStop(0.78, 'rgba(12, 13, 16, 0.05)');
  grad.addColorStop(1, 'rgba(12, 13, 16, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Calibrated negative-fill HDR studio PMREM environment for dark firearms enamel,
 * oiled manganese phosphate, brushed steel, brass, and pebbled PA6-GF polymer.
 *
 * Uses a matte dark charcoal enclosure (#14161A) with a subtle cool-neutral floor
 * bounce (#2A2E35) and 4 un-tone-mapped HDR rectangular strip softboxes (> 1.0 linear)
 * so ACESFilmicToneMapping compresses reflections into silky metallic rolls instead
 * of blowing horizontal surfaces out into chalky white slabs.
 *
 * Zero external `.hdr` downloads; all temporary geometries, materials, and PMREM
 * resources are disposed immediately after baking the reflection texture.
 */
export function buildStudioEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#14161a');

  const tempGeos: THREE.BufferGeometry[] = [];
  const tempMats: THREE.Material[] = [];

  // 1. Enclosing Studio Dome (Negative Fill: #14161A inward-facing charcoal shell)
  const domeGeo = new THREE.SphereGeometry(20, 32, 24);
  const domeMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#14161a'),
    side: THREE.BackSide,
  });
  tempGeos.push(domeGeo);
  tempMats.push(domeMat);
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  // 2. Subtle Cool-Neutral Floor Bounce Card (#2A2E35, intensity ~0.35)
  const floorGeo = new THREE.PlaneGeometry(34, 34);
  const floorColor = new THREE.Color('#2a2e35').multiplyScalar(0.35);
  const floorMat = new THREE.MeshBasicMaterial({
    color: floorColor,
    side: THREE.DoubleSide,
  });
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.position.set(0, -8.0, 0);
  floorMesh.rotation.set(-Math.PI * 0.5, 0, 0);
  tempGeos.push(floorGeo);
  tempMats.push(floorMat);
  envScene.add(floorMesh);

  // 3. Shared unit plane for the 4 HDR emissive strip softbox cards
  const panelGeo = new THREE.PlaneGeometry(1, 1);
  tempGeos.push(panelGeo);

  const addHdrStrip = (
    linearRgb: readonly [number, number, number],
    pos: readonly [number, number, number],
    lookAtTarget: readonly [number, number, number],
    scale: readonly [number, number],
  ) => {
    const hdrColor = new THREE.Color().setRGB(
      linearRgb[0],
      linearRgb[1],
      linearRgb[2],
      THREE.LinearSRGBColorSpace,
    );
    const mat = new THREE.MeshBasicMaterial({ color: hdrColor, side: THREE.DoubleSide });
    tempMats.push(mat);
    const mesh = new THREE.Mesh(panelGeo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.scale.set(scale[0], scale[1], 1);
    mesh.lookAt(lookAtTarget[0], lookAtTarget[1], lookAtTarget[2]);
    envScene.add(mesh);
  };

  // Overhead Key Strip (5600 K warm-neutral, ~+60° elevation front-left ribbon)
  addHdrStrip([2.6, 2.48, 2.32], [-2.5, 10.5, 5.2], [0, 0, 0], [18.0, 2.8]);

  // Left Grazing Strip (6800 K cool, ~-35° left side low diagonal — carves SEF, slot & stipple)
  addHdrStrip([1.75, 1.92, 2.25], [-9.5, 1.8, 7.6], [0, 0, 0], [14.0, 2.6]);

  // Right Fill / Rim Strip (6000 K neutral, +45° right — lifts port, bolt, deflector & rollmarks)
  addHdrStrip([1.35, 1.40, 1.48], [8.2, 2.4, -8.2], [0, 0, 0], [14.5, 4.2]);

  // Low Rear-Backlight Rim Card (7200 K cool — crisp edge separation on buttpad & barrel)
  addHdrStrip([2.0, 2.2, 2.5], [1.0, 4.8, -11.8], [0, 0, 0], [16.0, 2.0]);

  // Subtle dark negative-fill belt ribbons hugging horizon so vertical cheeks retain steel contrast
  const negMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#090a0d'),
    side: THREE.DoubleSide,
  });
  tempMats.push(negMat);
  for (const [px, pz, ry] of [
    [0, 12.2, 0],
    [12.2, 0, -Math.PI * 0.5],
  ] as const) {
    const negCard = new THREE.Mesh(panelGeo, negMat);
    negCard.position.set(px, 0.2, pz);
    negCard.rotation.set(0, ry, 0);
    negCard.scale.set(16, 2.0, 1);
    envScene.add(negCard);
  }

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const rt = pmrem.fromScene(envScene, 0.02);
  pmrem.dispose();

  tempGeos.forEach((g) => g.dispose());
  tempMats.forEach((m) => m.dispose());

  return rt.texture;
}

export function createRifleMaterials(maxAnisotropy: number): RifleMaterials {
  const pbrCache = acquireProceduralPbrSets(maxAnisotropy);
  const ownedTextures: THREE.Texture[] = [];

  const muzzleFlashTex = createMuzzleFlashTexture();
  const smokeTex = createSmokeTexture();
  const contactShadowTex = createContactShadowTexture();

  ownedTextures.push(muzzleFlashTex, smokeTex, contactShadowTex);

  // =========================================================================
  // AUTHENTIC HK MP5A3 MULTI-MATERIAL PBR CHEMISTRY
  // Laws enforced on every material:
  //   - scalar roughness = 1.0 whenever roughnessMap is attached
  //   - roughnessMap/normalMap in THREE.NoColorSpace, albedo map in SRGBColorSpace
  //   - dark dielectrics clamped >= #242628 sRGB (inner bore void reserved at #0B0C0E)
  //   - exact LinearSRGBColorSpace F0 values for brassC260 and gildingCopper
  //   - vertexColors stays FALSE here so external callers without color attrs stay safe!
  // =========================================================================

  // 1. Baked satin black enamel paint over manganese phosphate (dielectric resin film!)
  const hkEnamelSteel = new THREE.MeshPhysicalMaterial({
    color: HK_MATERIAL_TABLE.hkEnamelSteel.hex,
    metalness: HK_MATERIAL_TABLE.hkEnamelSteel.metalness,
    roughness: 1.0,
    roughnessMap: pbrCache.enamelRough,
    normalMap: pbrCache.enamelNormal,
    normalScale: new THREE.Vector2(
      HK_MATERIAL_TABLE.hkEnamelSteel.normalScale,
      HK_MATERIAL_TABLE.hkEnamelSteel.normalScale,
    ),
    clearcoat: HK_MATERIAL_TABLE.hkEnamelSteel.clearcoat,
    clearcoatRoughness: HK_MATERIAL_TABLE.hkEnamelSteel.clearcoatRoughness,
    ior: 1.5,
    envMapIntensity: 0.96,
  });

  // 2. Oiled manganese phosphate / Parkerizing (barrel, 3-lug, drum, pins, selector, releases)
  const hkPhosphateSteel = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, // exact #3C4042 +/-6% mottling baked into sRGB albedo map
    map: pbrCache.phosphateAlbedo,
    metalness: HK_MATERIAL_TABLE.hkPhosphateSteel.metalness,
    roughness: 1.0,
    roughnessMap: pbrCache.phosphateRough,
    normalMap: pbrCache.phosphateNormal,
    normalScale: new THREE.Vector2(
      HK_MATERIAL_TABLE.hkPhosphateSteel.normalScale,
      HK_MATERIAL_TABLE.hkPhosphateSteel.normalScale,
    ),
    envMapIntensity: 0.92,
  });

  // 3. Blued / matte-phosphate stamped steel magazine (cooler slate separation from enamel upper!)
  const hkMagSteel = new THREE.MeshPhysicalMaterial({
    color: HK_MATERIAL_TABLE.hkMagSteel.hex,
    metalness: HK_MATERIAL_TABLE.hkMagSteel.metalness,
    roughness: 1.0,
    roughnessMap: pbrCache.brushedMagRough,
    normalMap: pbrCache.brushedNormal,
    normalScale: new THREE.Vector2(
      HK_MATERIAL_TABLE.hkMagSteel.normalScale,
      HK_MATERIAL_TABLE.hkMagSteel.normalScale,
    ),
    envMapIntensity: 0.90,
  });

  // 4. Brushed/parkerized hardened spring steel (A3 telescoping forks, sling wire, flange)
  const hkStockRailSteel = new THREE.MeshPhysicalMaterial({
    color: HK_MATERIAL_TABLE.hkStockRailSteel.hex,
    metalness: HK_MATERIAL_TABLE.hkStockRailSteel.metalness,
    roughness: 1.0,
    roughnessMap: pbrCache.brushedRailRough,
    normalMap: pbrCache.brushedNormal,
    normalScale: new THREE.Vector2(
      HK_MATERIAL_TABLE.hkStockRailSteel.normalScale,
      HK_MATERIAL_TABLE.hkStockRailSteel.normalScale,
    ),
    envMapIntensity: 0.98,
  });

  // 5. Recessed bolt carrier face: hardened nitrided/bead-blasted machined steel (pops inside port!)
  const hkBoltSteel = new THREE.MeshPhysicalMaterial({
    color: HK_MATERIAL_TABLE.hkBoltSteel.hex,
    metalness: HK_MATERIAL_TABLE.hkBoltSteel.metalness,
    roughness: 1.0,
    roughnessMap: pbrCache.brushedBoltRough,
    normalMap: pbrCache.brushedNormal,
    normalScale: new THREE.Vector2(
      HK_MATERIAL_TABLE.hkBoltSteel.normalScale,
      HK_MATERIAL_TABLE.hkBoltSteel.normalScale,
    ),
    envMapIntensity: 1.25,
  });

  // 6. Burnished exposed carbon steel (bevel wear / muzzle crown accent for Ch. 5)
  const hkBareEdgeSteel = new THREE.MeshPhysicalMaterial({
    color: HK_MATERIAL_TABLE.hkBareEdgeSteel.hex,
    metalness: HK_MATERIAL_TABLE.hkBareEdgeSteel.metalness,
    roughness: HK_MATERIAL_TABLE.hkBareEdgeSteel.roughness,
    envMapIntensity: 1.2,
  });

  // 7. Smooth injection-molded glass-filled polyamide PA6-GF (SEF frame, collars, guard rim)
  const hkPolymerSmooth = new THREE.MeshPhysicalMaterial({
    color: HK_MATERIAL_TABLE.hkPolymerSmooth.hex,
    metalness: HK_MATERIAL_TABLE.hkPolymerSmooth.metalness,
    roughness: 1.0,
    roughnessMap: pbrCache.smoothMoldRough,
    normalMap: pbrCache.smoothMoldNormal,
    normalScale: new THREE.Vector2(
      HK_MATERIAL_TABLE.hkPolymerSmooth.normalScale,
      HK_MATERIAL_TABLE.hkPolymerSmooth.normalScale,
    ),
    ior: HK_MATERIAL_TABLE.hkPolymerSmooth.ior,
    envMapIntensity: 0.78,
  });

  // 8. Mold-textured pebble stipple PA6-GF (Tropical handguard grip flanks & SEF pistol grip)
  const hkPolymerPebble = new THREE.MeshPhysicalMaterial({
    color: HK_MATERIAL_TABLE.hkPolymerPebble.hex,
    metalness: HK_MATERIAL_TABLE.hkPolymerPebble.metalness,
    roughness: 1.0,
    roughnessMap: pbrCache.pebbleRough,
    normalMap: pbrCache.pebbleNormal,
    normalScale: new THREE.Vector2(
      HK_MATERIAL_TABLE.hkPolymerPebble.normalScale,
      HK_MATERIAL_TABLE.hkPolymerPebble.normalScale,
    ),
    ior: HK_MATERIAL_TABLE.hkPolymerPebble.ior,
    envMapIntensity: 0.76,
  });

  // 9. Vulcanized matte nitrile/EPDM rubber (A3 concave buttpad & charging-handle grip tip)
  const hkRubberPad = new THREE.MeshPhysicalMaterial({
    color: HK_MATERIAL_TABLE.hkRubberPad.hex,
    metalness: HK_MATERIAL_TABLE.hkRubberPad.metalness,
    roughness: 1.0,
    roughnessMap: pbrCache.rubberRough,
    normalMap: pbrCache.rubberNormal,
    normalScale: new THREE.Vector2(
      HK_MATERIAL_TABLE.hkRubberPad.normalScale,
      HK_MATERIAL_TABLE.hkRubberPad.normalScale,
    ),
    sheen: HK_MATERIAL_TABLE.hkRubberPad.sheen,
    sheenRoughness: HK_MATERIAL_TABLE.hkRubberPad.sheenRoughness,
    sheenColor: new THREE.Color(0x3a3c40),
    envMapIntensity: 0.56,
  });

  // 10. Deep shadowed oil/carbon interior (inner cocking sleeve, ejection cavity, handguard interior)
  const hkCavityDark = new THREE.MeshStandardMaterial({
    color: HK_MATERIAL_TABLE.hkCavityDark.hex,
    metalness: HK_MATERIAL_TABLE.hkCavityDark.metalness,
    roughness: HK_MATERIAL_TABLE.hkCavityDark.roughness,
    envMapIntensity: 0.25,
  });

  // 10b. Deep inner muzzle bore void
  const innerBoreDark = new THREE.MeshStandardMaterial({
    color: HK_MATERIAL_TABLE.innerBoreDark.hex,
    metalness: HK_MATERIAL_TABLE.innerBoreDark.metalness,
    roughness: HK_MATERIAL_TABLE.innerBoreDark.roughness,
    envMapIntensity: 0.12,
  });

  // 11. C260 cartridge brass (70Cu-30Zn conductor, exact LinearSRGBColorSpace F0)
  const brassC260 = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color().setRGB(
      HK_MATERIAL_TABLE.brassC260.linearRgb[0],
      HK_MATERIAL_TABLE.brassC260.linearRgb[1],
      HK_MATERIAL_TABLE.brassC260.linearRgb[2],
      THREE.LinearSRGBColorSpace,
    ),
    metalness: HK_MATERIAL_TABLE.brassC260.metalness,
    roughness: 1.0,
    roughnessMap: pbrCache.brushedBrassRough,
    normalMap: pbrCache.brushedNormal,
    normalScale: new THREE.Vector2(
      HK_MATERIAL_TABLE.brassC260.normalScale,
      HK_MATERIAL_TABLE.brassC260.normalScale,
    ),
    envMapIntensity: 1.18,
  });

  // 12. Gilding metal (95Cu-5Zn FMJ projectile jacket, exact LinearSRGBColorSpace F0)
  const gildingCopper = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color().setRGB(
      HK_MATERIAL_TABLE.gildingCopper.linearRgb[0],
      HK_MATERIAL_TABLE.gildingCopper.linearRgb[1],
      HK_MATERIAL_TABLE.gildingCopper.linearRgb[2],
      THREE.LinearSRGBColorSpace,
    ),
    metalness: HK_MATERIAL_TABLE.gildingCopper.metalness,
    roughness: HK_MATERIAL_TABLE.gildingCopper.roughness,
    envMapIntensity: 1.18,
  });

  // 13. Enamel recess paints & subtle night-sight tritium vial
  const paintWhite = new THREE.MeshStandardMaterial({
    color: HK_MATERIAL_TABLE.paintWhite.hex,
    metalness: HK_MATERIAL_TABLE.paintWhite.metalness,
    roughness: HK_MATERIAL_TABLE.paintWhite.roughness,
  });
  paintWhite.userData.skipWeaponAO = true;

  const paintRed = new THREE.MeshStandardMaterial({
    color: HK_MATERIAL_TABLE.paintRed.hex,
    metalness: HK_MATERIAL_TABLE.paintRed.metalness,
    roughness: HK_MATERIAL_TABLE.paintRed.roughness,
  });
  paintRed.userData.skipWeaponAO = true;

  const tritiumGlow = new THREE.MeshStandardMaterial({
    color: HK_MATERIAL_TABLE.tritiumGlow.hex,
    metalness: HK_MATERIAL_TABLE.tritiumGlow.metalness,
    roughness: HK_MATERIAL_TABLE.tritiumGlow.roughness,
    emissive: new THREE.Color(HK_MATERIAL_TABLE.tritiumGlow.emissive),
    emissiveIntensity: HK_MATERIAL_TABLE.tritiumGlow.emissiveIntensity,
  });
  tritiumGlow.userData.skipWeaponAO = true;

  // Crisp factory laser-etched markings (preserved verbatim for full legacy API compat)
  const decalLeftMagwell = createTextDecalMaterial(
    512,
    128,
    (ctx, w, h) => {
      ctx.fillStyle = 'rgba(206, 212, 220, 0.88)';
      ctx.font = '600 42px "Barlow Condensed", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Cal. 9mm x19', w * 0.5, h * 0.45);
    },
    maxAnisotropy,
    ownedTextures,
  );

  const decalRightMagwell = createTextDecalMaterial(
    512,
    256,
    (ctx) => {
      ctx.fillStyle = 'rgba(204, 210, 218, 0.82)';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.font = '700 48px "Barlow Condensed", Arial, sans-serif';
      ctx.fillText('PTR 9', 36, 18);
      ctx.font = '500 28px "Barlow Condensed", Arial, sans-serif';
      ctx.fillText('PTR INDUSTRIES INC.', 36, 98);
      ctx.fillText('AYNOR, SC', 36, 134);
      ctx.fillText('USA', 36, 170);
    },
    maxAnisotropy,
    ownedTextures,
  );

  const decalLeftSelector = createTextDecalMaterial(
    256,
    256,
    (ctx) => {
      ctx.font = '700 72px "Plus Jakarta Sans", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(244, 246, 248, 0.96)';
      ctx.fillText('S', 142, 66);
      ctx.fillStyle = 'rgba(218, 38, 38, 0.96)';
      ctx.fillText('F', 152, 168);
    },
    maxAnisotropy,
    ownedTextures,
  );

  const decalRightSelector = createTextDecalMaterial(
    256,
    256,
    (ctx) => {
      ctx.font = '700 70px "Plus Jakarta Sans", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(244, 246, 248, 0.96)';
      ctx.fillText('S', 98, 78);
      ctx.fillStyle = 'rgba(218, 38, 38, 0.96)';
      ctx.fillText('F', 100, 166);
    },
    maxAnisotropy,
    ownedTextures,
  );

  const decalMagHeel = createTextDecalMaterial(
    256,
    128,
    (ctx, w, h) => {
      ctx.fillStyle = 'rgba(200, 206, 214, 0.75)';
      ctx.font = '600 40px "Barlow Condensed", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('9mm×19', w * 0.5, h * 0.5);
    },
    maxAnisotropy,
    ownedTextures,
  );

  const uniqueMaterials: THREE.Material[] = [
    hkEnamelSteel,
    hkPhosphateSteel,
    hkMagSteel,
    hkStockRailSteel,
    hkBoltSteel,
    hkBareEdgeSteel,
    hkPolymerSmooth,
    hkPolymerPebble,
    hkRubberPad,
    hkCavityDark,
    innerBoreDark,
    brassC260,
    gildingCopper,
    paintWhite,
    paintRed,
    tritiumGlow,
    decalLeftMagwell,
    decalRightMagwell,
    decalLeftSelector,
    decalRightSelector,
    decalMagHeel,
  ];

  const allTextures: THREE.Texture[] = [...ownedTextures, ...pbrCache.all];

  return {
    // Legacy aliases pointing to upgraded authentic HK PBR materials (no double-dispose!)
    receiverSteel: hkEnamelSteel,
    magSteel: hkMagSteel,
    anodizedAluminum: hkPolymerSmooth,
    nitrideSteel: hkPhosphateSteel,
    stockStrutSteel: hkStockRailSteel,
    polymerGrip: hkPolymerPebble,
    rubberButtpad: hkRubberPad,
    boltSteel: hkBoltSteel,
    darkRecess: hkCavityDark,
    brassCasing: brassC260,
    chargingKnob: hkRubberPad,
    decalLeftMagwell,
    decalRightMagwell,
    decalLeftSelector,
    decalRightSelector,
    decalMagHeel,
    // Authentic HK MP5A3 material keys
    hkEnamelSteel,
    hkPhosphateSteel,
    hkMagSteel,
    hkStockRailSteel,
    hkBoltSteel,
    hkBareEdgeSteel,
    hkPolymerSmooth,
    hkPolymerPebble,
    hkRubberPad,
    hkCavityDark,
    innerBoreDark,
    brassC260,
    gildingCopper,
    paintWhite,
    paintRed,
    tritiumGlow,
    muzzleFlashTex,
    smokeTex,
    contactShadowTex,
    textures: allTextures,
    dispose: () => {
      uniqueMaterials.forEach((m) => m.dispose());
      ownedTextures.forEach((t) => t.dispose());
      releaseProceduralPbrSets(pbrCache);
    },
  };
}
