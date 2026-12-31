import * as THREE from 'three';

export const BAY_HALF_WIDTH = 13.0;
export const BAY_MIN_Z = -54.0;
export const BAY_MAX_Z = 24.0;
export const BAY_HEIGHT = 6.6;
export const BAY_LIGHT_Y = 5.65;
export const BAY_FOG_HEX = 0x303640;
export const BAY_BG_HEX = 0x282d36;

export interface IndoorRangeBay {
  root: THREE.Group;
  ceilingGroup: THREE.Group;
  floorMap: THREE.CanvasTexture;
  floorRoughnessMap: THREE.CanvasTexture;
  dispose: () => void;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createConcreteFloorTextures(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 1024;
  const rng = mulberry32(41907);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const actx = albedoCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d')!;

  // Base poured concrete slab (#4b5058 mid-dark matte concrete for crisp brass/shadow legibility)
  actx.fillStyle = '#4e535b';
  actx.fillRect(0, 0, size, size);

  // Roughness base ~0.80 (204/255) within [0.72, 0.88]
  rctx.fillStyle = 'rgb(204, 204, 204)';
  rctx.fillRect(0, 0, size, size);

  // Large mottled trowel & rubber dust tonal variation
  for (let i = 0; i < 420; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rad = 28 + rng() * 115;
    const dark = rng() > 0.45;
    const alpha = 0.025 + rng() * 0.055;
    const g = actx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, dark ? `rgba(34,37,42,${alpha})` : `rgba(116,122,130,${alpha * 0.8})`);
    g.addColorStop(1, 'rgba(78,83,91,0)');
    actx.fillStyle = g;
    actx.fillRect(x - rad, y - rad, rad * 2, rad * 2);

    // Subtle sheen variation (polished scuffs vs dusty matte patches, strictly 0.72..0.88)
    const rVal = dark ? 218 + Math.floor(rng() * 10) : 186 + Math.floor(rng() * 14);
    const rg = rctx.createRadialGradient(x, y, 0, x, y, rad * 0.85);
    rg.addColorStop(0, `rgba(${rVal},${rVal},${rVal},${alpha * 2.2})`);
    rg.addColorStop(1, 'rgba(204,204,204,0)');
    rctx.fillStyle = rg;
    rctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }

  // Fine mineral aggregate speckle & faint rubber dust
  for (let i = 0; i < 6500; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const s = 1 + rng() * 2.2;
    const shade = 52 + Math.floor(rng() * 58);
    const a = 0.06 + rng() * 0.10;
    actx.fillStyle = `rgba(${shade},${shade + 2},${shade + 5},${a})`;
    actx.fillRect(x, y, s, s);
  }

  // Subtle boot scuffs & brass/drag streaks
  actx.lineCap = 'round';
  for (let i = 0; i < 120; i++) {
    const x0 = rng() * size;
    const y0 = rng() * size;
    const ang = rng() * Math.PI * 2;
    const len = 18 + rng() * 68;
    const a = 0.04 + rng() * 0.07;
    actx.strokeStyle = rng() > 0.3 ? `rgba(28,30,34,${a})` : `rgba(128,132,138,${a * 0.8})`;
    actx.lineWidth = 1.5 + rng() * 3.5;
    actx.beginPath();
    actx.moveTo(x0, y0);
    actx.lineTo(x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len);
    actx.stroke();

    // Scuffs slightly lower roughness (~0.72 => 184)
    rctx.strokeStyle = `rgba(184,184,184,${a * 2.6})`;
    rctx.lineWidth = 2.0 + rng() * 3.5;
    rctx.beginPath();
    rctx.moveTo(x0, y0);
    rctx.lineTo(x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len);
    rctx.stroke();
  }

  // Poured-slab expansion joint seams (2x2 concrete slabs per tile)
  const drawSeam = (ctx: CanvasRenderingContext2D, isRough: boolean) => {
    ctx.strokeStyle = isRough ? 'rgba(232,232,232,0.85)' : 'rgba(30,33,38,0.68)';
    ctx.lineWidth = 4;
    for (const pos of [0, size * 0.5, size]) {
      ctx.beginPath();
      ctx.moveTo(pos, 0);
      ctx.lineTo(pos, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, pos);
      ctx.lineTo(size, pos);
      ctx.stroke();
    }
    if (!isRough) {
      ctx.strokeStyle = 'rgba(122,128,136,0.22)';
      ctx.lineWidth = 2;
      for (const pos of [3, size * 0.5 + 3]) {
        ctx.beginPath();
        ctx.moveTo(pos, 0);
        ctx.lineTo(pos, size);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, pos);
        ctx.lineTo(size, pos);
        ctx.stroke();
      }
    }
  };
  drawSeam(actx, false);
  drawSeam(rctx, true);

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(9, 26);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.min(8, maxAnisotropy);
  map.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(9, 26);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.anisotropy = Math.min(8, maxAnisotropy);
  roughnessMap.needsUpdate = true;

  return { map, roughnessMap };
}

function createCorrugatedWallTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const rng = mulberry32(99103);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Matte mid-dark architectural corrugated steel/concrete (#434a54..#575f6b)
  ctx.fillStyle = '#484f5a';
  ctx.fillRect(0, 0, w, h);

  // Subtle vertical corrugation ribs (lower acoustic panel tone)
  const ribW = 32;
  for (let x = 0; x < w; x += ribW) {
    const g = ctx.createLinearGradient(x, 0, x + ribW, 0);
    g.addColorStop(0.0, '#3a404a');
    g.addColorStop(0.22, '#4e5662');
    g.addColorStop(0.50, '#555d69');
    g.addColorStop(0.78, '#454c57');
    g.addColorStop(1.0, '#383e48');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, ribW, h);
  }

  // Horizontal structural girts + lower concrete dado band
  ctx.fillStyle = 'rgba(64,70,80,0.72)';
  ctx.fillRect(0, h * 0.72, w, h * 0.28);
  ctx.fillStyle = 'rgba(130,138,150,0.28)';
  ctx.fillRect(0, h * 0.715, w, 4);

  // Faint matte dust & concrete speckle
  for (let i = 0; i < 1800; i++) {
    const px = rng() * w;
    const py = rng() * h;
    const a = 0.03 + rng() * 0.055;
    const v = 58 + Math.floor(rng() * 58);
    ctx.fillStyle = `rgba(${v},${v + 2},${v + 5},${a})`;
    ctx.fillRect(px, py, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(16, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

function createBermRubberTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const rng = mulberry32(77312);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#323740';
  ctx.fillRect(0, 0, size, size);

  // Stacked ballistic rubber trap blocks
  const rowH = 64;
  const colW = 128;
  for (let r = 0; r < size / rowH; r++) {
    const offset = (r % 2) * (colW * 0.5);
    for (let c = -1; c <= size / colW; c++) {
      const bx = c * colW + offset;
      const by = r * rowH;
      const v = 46 + Math.floor(rng() * 18);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
      ctx.fillRect(bx + 2, by + 2, colW - 4, rowH - 4);
      ctx.fillStyle = 'rgba(24,27,32,0.68)';
      ctx.fillRect(bx, by, colW, 2);
      ctx.fillRect(bx, by, 2, rowH);
    }
  }

  // Faint rubber dust & light bullet-impact flecks near center band
  for (let i = 0; i < 2400; i++) {
    const px = rng() * size;
    const py = rng() * size;
    const centerBias = 1 - Math.min(1, Math.abs(py / size - 0.62) * 2.2);
    const v = 52 + Math.floor(rng() * 48);
    ctx.fillStyle = `rgba(${v},${v + 1},${v + 3},${0.04 + centerBias * 0.08})`;
    ctx.fillRect(px, py, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(7, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

function createDistanceMarkerTexture(label: string): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#20242a';
  ctx.fillRect(0, 0, w, h);

  // Subtle top/bottom border and amber tactical stripe
  ctx.strokeStyle = '#525864';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, w - 8, h - 8);
  ctx.fillStyle = '#c89b32';
  ctx.fillRect(4, h - 18, w - 8, 12);

  ctx.fillStyle = '#dfe4ec';
  ctx.font = '700 66px "Barlow Condensed", "Arial Narrow", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, w * 0.5, h * 0.44);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function buildIndoorRangeBay(isSoftwareGl: boolean, maxAnisotropy: number): IndoorRangeBay {
  const root = new THREE.Group();
  root.name = 'IndoorRangeBay';

  const ceilingGroup = new THREE.Group();
  ceilingGroup.name = 'IndoorRangeCeiling';
  root.add(ceilingGroup);

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const texs: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    texs.push(t);
    return t;
  };

  const floorTex = createConcreteFloorTextures(maxAnisotropy);
  const wallTex = trackTex(createCorrugatedWallTexture(maxAnisotropy));
  const bermTex = trackTex(createBermRubberTexture(maxAnisotropy));

  const bayLen = BAY_MAX_Z - BAY_MIN_Z; // 78 m
  const bayWidth = BAY_HALF_WIDTH * 2; // 26 m
  const bayCenterZ = (BAY_MAX_Z + BAY_MIN_Z) * 0.5; // -15 m

  const wallMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: wallTex,
      roughness: 0.86,
      metalness: 0.14,
    }),
  );

  const rearWallMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b414b,
      roughness: 0.88,
      metalness: 0.08,
    }),
  );

  const bermMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: bermTex,
      roughness: 0.92,
      metalness: 0.04,
    }),
  );

  const steelTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x323842,
      roughness: 0.58,
      metalness: 0.5,
    }),
  );

  const lanePaintMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8f96a0,
      roughness: 0.82,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );

  const firingLinePaintMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc29834,
      roughness: 0.8,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );

  // Side walls (left & right concrete/corrugated acoustic bay walls)
  const sideWallGeo = trackGeo(new THREE.PlaneGeometry(bayLen, BAY_HEIGHT));
  const leftWall = new THREE.Mesh(sideWallGeo, wallMat);
  leftWall.position.set(-BAY_HALF_WIDTH, BAY_HEIGHT * 0.5, bayCenterZ);
  leftWall.rotation.y = Math.PI * 0.5;
  leftWall.receiveShadow = !isSoftwareGl;
  root.add(leftWall);

  const rightWall = new THREE.Mesh(sideWallGeo, wallMat);
  rightWall.position.set(BAY_HALF_WIDTH, BAY_HEIGHT * 0.5, bayCenterZ);
  rightWall.rotation.y = -Math.PI * 0.5;
  rightWall.receiveShadow = !isSoftwareGl;
  root.add(rightWall);

  // Vertical structural steel I-beam columns along both side walls every 12 m
  const colGeo = trackGeo(new THREE.BoxGeometry(0.32, BAY_HEIGHT, 0.36));
  for (let z = BAY_MIN_Z + 6; z <= BAY_MAX_Z - 4; z += 12) {
    const colL = new THREE.Mesh(colGeo, steelTrimMat);
    colL.position.set(-BAY_HALF_WIDTH + 0.14, BAY_HEIGHT * 0.5, z);
    const colR = new THREE.Mesh(colGeo, steelTrimMat);
    colR.position.set(BAY_HALF_WIDTH - 0.14, BAY_HEIGHT * 0.5, z);
    root.add(colL, colR);
  }

  // Rear ballistic rubber backstop berm (sloped matte rubber trap at z = -53 m) + end wall
  const endWallGeo = trackGeo(new THREE.PlaneGeometry(bayWidth, BAY_HEIGHT));
  const backWall = new THREE.Mesh(endWallGeo, rearWallMat);
  backWall.position.set(0, BAY_HEIGHT * 0.5, BAY_MIN_Z);
  backWall.receiveShadow = !isSoftwareGl;
  root.add(backWall);

  const bermGeo = trackGeo(new THREE.BoxGeometry(bayWidth, 4.9, 3.2));
  const bermMesh = new THREE.Mesh(bermGeo, bermMat);
  bermMesh.position.set(0, 2.15, BAY_MIN_Z + 1.5);
  bermMesh.rotation.x = 0.24; // angled ballistic trap face
  bermMesh.receiveShadow = !isSoftwareGl;
  root.add(bermMesh);

  // Subtle horizontal amber warning stripe along the top edge of the rubber backstop
  const bermCapGeo = trackGeo(new THREE.BoxGeometry(bayWidth, 0.12, 0.2));
  const bermCap = new THREE.Mesh(bermCapGeo, firingLinePaintMat);
  bermCap.position.set(0, 4.65, BAY_MIN_Z + 1.9);
  root.add(bermCap);

  // Behind-shooter rear wall so turning 180° never shows a void
  const behindWall = new THREE.Mesh(endWallGeo, rearWallMat);
  behindWall.position.set(0, BAY_HEIGHT * 0.5, BAY_MAX_Z);
  behindWall.rotation.y = Math.PI;
  root.add(behindWall);

  // Painted shooting lane dividers & firing line on concrete floor (y = 0.006 m, crisp at distance)
  const laneXCoords = [-6.0, -3.0, 3.0, 6.0];
  const laneLineGeo = trackGeo(new THREE.PlaneGeometry(0.10, 52.0));
  for (const lx of laneXCoords) {
    const line = new THREE.Mesh(laneLineGeo, lanePaintMat);
    line.rotation.x = -Math.PI * 0.5;
    line.position.set(lx, 0.006, -26.0);
    line.receiveShadow = !isSoftwareGl;
    root.add(line);
  }

  // Firing line stripe at z = -0.8 m and range reference ticks at 10 m, 25 m, 50 m
  const firingLineGeo = trackGeo(new THREE.PlaneGeometry(18.0, 0.16));
  const firingLine = new THREE.Mesh(firingLineGeo, firingLinePaintMat);
  firingLine.rotation.x = -Math.PI * 0.5;
  firingLine.position.set(0, 0.008, -0.8);
  root.add(firingLine);

  const distLineGeo = trackGeo(new THREE.PlaneGeometry(16.0, 0.13));
  const distanceMarks: Array<{ z: number; label: string }> = [
    { z: -10.0, label: '10 m' },
    { z: -25.0, label: '25 m' },
    { z: -50.0, label: '50 m' },
  ];
  const signGeo = trackGeo(new THREE.PlaneGeometry(2.1, 1.05));
  for (const dm of distanceMarks) {
    const floorTick = new THREE.Mesh(distLineGeo, lanePaintMat);
    floorTick.rotation.x = -Math.PI * 0.5;
    floorTick.position.set(0, 0.008, dm.z);
    root.add(floorTick);

    const signTex = trackTex(createDistanceMarkerTexture(dm.label));
    const signMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: signTex,
        roughness: 0.72,
        metalness: 0.18,
      }),
    );

    const signL = new THREE.Mesh(signGeo, signMat);
    signL.position.set(-BAY_HALF_WIDTH + 0.08, 3.0, dm.z);
    signL.rotation.y = Math.PI * 0.5;

    const signR = new THREE.Mesh(signGeo, signMat);
    signR.position.set(BAY_HALF_WIDTH - 0.08, 3.0, dm.z);
    signR.rotation.y = -Math.PI * 0.5;
    root.add(signL, signR);
  }

  // Acoustic ceiling deck, angled steel baffles & cool overhead fluorescent tube strips
  const ceilingGeo = trackGeo(new THREE.PlaneGeometry(bayWidth, bayLen));
  const ceilingMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x525a66,
      emissive: 0x262c36,
      emissiveIntensity: 0.85,
      roughness: 0.88,
      metalness: 0.05,
    }),
  );
  const ceilingMesh = new THREE.Mesh(ceilingGeo, ceilingMat);
  ceilingMesh.rotation.x = Math.PI * 0.5;
  ceilingMesh.position.set(0, BAY_HEIGHT, bayCenterZ);
  ceilingGroup.add(ceilingMesh);

  const baffleGeo = trackGeo(new THREE.BoxGeometry(bayWidth, 0.55, 0.18));
  const housingGeo = trackGeo(new THREE.BoxGeometry(3.2, 0.12, 0.34));
  const tubeGeo = trackGeo(new THREE.BoxGeometry(2.96, 0.055, 0.085));
  const tubeMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf2f7ff,
    }),
  );

  const fixtureXOffsets = [-5.5, 0, 5.5];
  for (let z = BAY_MIN_Z + 5; z <= BAY_MAX_Z - 4; z += 8.0) {
    const baffle = new THREE.Mesh(baffleGeo, steelTrimMat);
    baffle.position.set(0, 6.02, z + 3.6);
    baffle.rotation.x = 0.22;
    ceilingGroup.add(baffle);

    for (const fx of fixtureXOffsets) {
      const housing = new THREE.Mesh(housingGeo, steelTrimMat);
      housing.position.set(fx, BAY_LIGHT_Y + 0.06, z);
      ceilingGroup.add(housing);

      const tubeA = new THREE.Mesh(tubeGeo, tubeMat);
      tubeA.position.set(fx, BAY_LIGHT_Y, z - 0.08);
      const tubeB = new THREE.Mesh(tubeGeo, tubeMat);
      tubeB.position.set(fx, BAY_LIGHT_Y, z + 0.08);
      ceilingGroup.add(tubeA, tubeB);
    }
  }

  // Subtle floor target-bay warning apron just beneath the rubber backstop
  const apronGeo = trackGeo(new THREE.PlaneGeometry(bayWidth, 2.2));
  const apronMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2a2d32,
      roughness: 0.94,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const apron = new THREE.Mesh(apronGeo, apronMat);
  apron.rotation.x = -Math.PI * 0.5;
  apron.position.set(0, 0.003, BAY_MIN_Z + 3.0);
  root.add(apron);

  return {
    root,
    ceilingGroup,
    floorMap: floorTex.map,
    floorRoughnessMap: floorTex.roughnessMap,
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      texs.forEach((t) => t.dispose());
      floorTex.map.dispose();
      floorTex.roughnessMap.dispose();
    },
  };
}
