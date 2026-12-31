import * as THREE from 'three';
import {
  MP5_DIMS,
  MP5_MM,
  PTR_REAR_ENDCAP_MAX_X,
  PTR_REAR_SIGHT_X,
  PTR_SIGHT_LINE_Y,
  PTR_STOCK_COLLAPSE_TRAVEL,
  buildMp5CurvedMagGeometry,
  buildPtr9ct,
  sx,
  type Ptr9ctRig,
} from '../three/buildPtr9ct';
import type { RifleMaterials } from '../three/materials';
import { BOLT_MAX_STROKE } from '../three/firingPhysics';
import type { MagWitnessLevel } from './ch5RigLogic';
import { MP5_TILE_MM, MP5_WEAPON_BASIS, normalizeBoxUVs } from './weaponPbr';

/** True 1:1 meter scale matching HK MP5A3 (1 local unit = 0.098 m => 1 MM = 0.001 m exact) */
export const CH5_WEAPON_SCALE = 0.098;

export interface WeaponRigSockets {
  muzzle: THREE.Object3D;
  ejectionPort: THREE.Object3D;
  sightLine: THREE.Object3D;
  rightGrip: THREE.Object3D;
  leftHandguard: THREE.Object3D;
  leftMag: THREE.Object3D;
  chargingHandle: THREE.Object3D;
  shoulderButt: THREE.Object3D;
}

export interface ArticulatedWeaponRig {
  root: THREE.Group;
  baseRig: Ptr9ctRig;
  magazineMesh: THREE.Group;
  magTopRoundMesh: THREE.Mesh;
  boltCarrierMesh: THREE.Group;
  chamberRoundMesh: THREE.Mesh;
  chargingHandleMesh: THREE.Group;
  triggerMesh: THREE.Group;
  fireSelectorMesh: THREE.Group;
  buttpadGroup: THREE.Group;
  rearCapProbe: THREE.Object3D;
  buttpadFrontProbe: THREE.Object3D;
  buttpadBackProbe: THREE.Object3D;
  sockets: WeaponRigSockets;
  magRestPos: THREE.Vector3;
  magVisualCenterLocal: THREE.Vector3; // relative to magGroup origin in rifle-local units
  boltBaseX: number;
  chargingHandleBaseX: number;
  chargingHandleBaseRotX: number;
  sightHeightMeters: number;
  sightZOffsetMeters: number;
  rearCapDistBehindSight: number;
  combatZeroAngleRad: number;
  setStockCollapse: (collapse: number) => void;
  setRearApertureWidth: (widthScale: number) => void;
  createDroppedMagVisual: () => THREE.Group;
  applyMechanicalState: (state: {
    boltStroke: number;
    chargingHandlePull: number;
    chargingHandleLockUp: number;
    triggerPull: number;
    selectorAngleZ: number;
    magOffsetX: number;
    magOffsetY: number;
    magOffsetZ: number;
    magVisible: boolean;
    magHasTopRound: boolean;
    magWitnessLevel?: MagWitnessLevel;
    chamberRoundVisible: boolean;
  }) => void;
  dispose: () => void;
}

/**
 * Watertight, fully articulated HK MP5A3 weapon rig.
 * Reuses all dimensional datums & geometry builders from `buildPtr9ct.ts` while:
 * 1) Sealing the internal chamber cavity behind the right ejection port (zero void on Press-Check)
 * 2) Exposing solid curved stamped-steel MagazineMesh (+ brass top round), BoltCarrierMesh
 *    (+ chamber round), ChargingHandleMesh (along cocking tube), TriggerMesh, FireSelectorMesh
 * 3) Preserving all 8 standardized local Transform Sockets & API contract for Hands, Camera Mode & Ch.6/7/8
 */
export function buildArticulatedWeaponRig(
  mats: RifleMaterials,
  isSoftwareGl: boolean,
): ArticulatedWeaponRig {
  const baseRig = buildPtr9ct(mats, isSoftwareGl);
  const extraGeos: THREE.BufferGeometry[] = [];
  const extraMats: THREE.Material[] = [];
  const extraTextures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    extraGeos.push(g);
    return g;
  };

  const chamberSteelMat = mats.hkCavityDark;
  const copperJacketMat = mats.gildingCopper;

  // Hide legacy built-in casings & smoke (replaced by unified SimPools)
  for (const c of baseRig.casings) c.visible = false;
  for (const s of baseRig.smokeMeshes) s.visible = false;
  baseRig.muzzleFlashGroup.visible = false;
  baseRig.muzzleLight.intensity = 0;

  const rp = baseRig.riflePivot;

  // ---------------------------------------------------------------------------
  // 1. WATERTIGHT INTERNAL CHAMBER ENCLOSURE (sized inside MP5 upper receiver!)
  // ---------------------------------------------------------------------------
  const chamberGroup = new THREE.Group();
  chamberGroup.name = 'ChamberEnclosure';

  const portMidS = (MP5_DIMS.ejPortFrontS + MP5_DIMS.ejPortRearS) * 0.5;
  const portCenterX = sx(portMidS);
  const portCenterY = ((MP5_DIMS.ejPortBotU + MP5_DIMS.ejPortTopU) * 0.5) * MP5_MM;
  const portLen = (MP5_DIMS.ejPortFrontS - MP5_DIMS.ejPortRearS) * MP5_MM;

  // Internal backing slab tucked cleanly behind right-side ejection port cavity
  const backingWall = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(portLen * 1.15, 18 * MP5_MM, 4 * MP5_MM)),
    chamberSteelMat,
  );
  backingWall.position.set(portCenterX, portCenterY, -2.5 * MP5_MM);
  chamberGroup.add(backingWall);

  // Gleaming 9x19mm C260 brass round seated inside chamber (hidden behind closed bolt; visible when bolt retracts)
  const chamberRoundMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(4.1 * MP5_MM, 4.3 * MP5_MM, 19.2 * MP5_MM, 12)),
    mats.brassC260,
  );
  chamberRoundMesh.name = 'ChamberRoundMesh';
  chamberRoundMesh.rotation.z = Math.PI * 0.5;
  chamberRoundMesh.position.set(sx(MP5_DIMS.ejPortFrontS - 11), portCenterY, -8.0 * MP5_MM);
  const chamberRim = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(4.5 * MP5_MM, 4.5 * MP5_MM, 1.6 * MP5_MM, 12)),
    mats.brassC260,
  );
  chamberRim.position.set(0, -9.2 * MP5_MM, 0);
  chamberRoundMesh.add(chamberRim);
  const chamberTip = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(4.1 * MP5_MM, 10, 8)),
    copperJacketMat,
  );
  chamberTip.scale.set(1.0, 1.5, 1.0);
  chamberTip.position.set(0, 11.2 * MP5_MM, 0);
  chamberRoundMesh.add(chamberTip);
  chamberGroup.add(chamberRoundMesh);

  rp.add(chamberGroup);

  // ---------------------------------------------------------------------------
  // 2. NAMED MOVING SUB-MESHES (SOLID CURVED 30-RD STAMPED-STEEL MAGAZINE)
  // ---------------------------------------------------------------------------
  const magazineMesh = baseRig.magGroup;
  magazineMesh.name = 'MagazineMesh';

  // Brass top cartridge tucked inside the steel magazine feed lips (hidden when empty)
  const magTopRoundMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(4.6 * MP5_MM, 4.6 * MP5_MM, 20.5 * MP5_MM, 12)),
    mats.brassC260,
  );
  magTopRoundMesh.name = 'MagTopRoundMesh';
  magTopRoundMesh.rotation.z = Math.PI * 0.5 - 0.05;
  magTopRoundMesh.position.set(sx(MP5_DIMS.magwellCenterS), 2.5 * MP5_MM, 0);
  const magTopTip = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(4.4 * MP5_MM, 10, 8)),
    copperJacketMat,
  );
  magTopTip.scale.set(1.0, 1.55, 1.0);
  magTopTip.position.set(0, 11.8 * MP5_MM, 0);
  magTopRoundMesh.add(magTopTip);
  magazineMesh.add(magTopRoundMesh);

  // Bolt carrier inside right ejection port
  const boltCarrierMesh = baseRig.boltCarrier;
  boltCarrierMesh.name = 'BoltCarrierMesh';
  const boltBaseX = 0.0;

  // Trigger shoe
  const triggerMesh = baseRig.triggerShoe;
  triggerMesh.name = 'TriggerMesh';

  // Fire selector lever
  const fireSelectorMesh = baseRig.selectorLever;
  fireSelectorMesh.name = 'FireSelectorMesh';

  // Post-1975 two-piece angled ChargingHandleMesh emerging from INSIDE the left (-r = +Z) slot
  // Non-reciprocating during live fire; travels s = +194 -> +133 mm ONLY during manual reload/lock-open!
  const cockR = MP5_DIMS.cockingOd * 0.5;
  const slotCenterRad = (15 * Math.PI) / 180;
  const chargingHandleMesh = new THREE.Group();
  chargingHandleMesh.name = 'ChargingHandleMesh';
  const chargingHandleBaseX = sx(MP5_DIMS.chargingHandleRestS);
  const chargingHandleTravel = (MP5_DIMS.chargingHandleRestS - MP5_DIMS.chargingHandleLockS) * MP5_MM;
  const chargingHandleBaseRotX = -(8 * Math.PI) / 180;
  chargingHandleMesh.position.set(
    chargingHandleBaseX,
    MP5_DIMS.cockingCenterU + Math.sin(slotCenterRad) * (cockR - 2.2 * MP5_MM),
    Math.cos(slotCenterRad) * (cockR - 2.2 * MP5_MM),
  );
  chargingHandleMesh.rotation.x = chargingHandleBaseRotX;

  // 1. Machined phosphated steel pivot neck (7.0 mm Ø) emerging from dark inner cocking tube
  const stemGeo = trackGeo(new THREE.CylinderGeometry(3.5 * MP5_MM, 3.5 * MP5_MM, 10.0 * MP5_MM, 14));
  normalizeBoxUVs(stemGeo, MP5_TILE_MM.phosphate * MP5_MM, MP5_WEAPON_BASIS.f, MP5_WEAPON_BASIS.u, MP5_WEAPON_BASIS.r);
  const handleStem = new THREE.Mesh(stemGeo, mats.hkPhosphateSteel);
  handleStem.rotation.x = Math.PI * 0.5;
  handleStem.position.z = 5.0 * MP5_MM;
  chargingHandleMesh.add(handleStem);

  // 2. Angled stepped vulcanized rubber grip paddle/knob (28 mm long x 10.5 mm Ø, 16° rearward -f, ~12° total upward cant)
  const knobPivot = new THREE.Group();
  knobPivot.position.set(0, 0, 8.8 * MP5_MM);
  knobPivot.rotation.order = 'YXZ';
  knobPivot.rotation.y = (16 * Math.PI) / 180; // tilt rearward (+X = -f) along outward +Z
  knobPivot.rotation.x = -(4 * Math.PI) / 180; // subtle +4° upward (+Y = +u) -> ~12° total cant

  const knobGeo = trackGeo(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(4.2 * MP5_MM, 0.0),
        new THREE.Vector2(5.25 * MP5_MM, 3.5 * MP5_MM),
        new THREE.Vector2(5.25 * MP5_MM, 23.0 * MP5_MM),
        new THREE.Vector2(6.1 * MP5_MM, 25.0 * MP5_MM), // flared tip collar
        new THREE.Vector2(5.8 * MP5_MM, 27.2 * MP5_MM),
        new THREE.Vector2(0.0, 28.0 * MP5_MM),
      ],
      18,
    ),
  );
  normalizeBoxUVs(knobGeo, MP5_TILE_MM.rubber * MP5_MM, MP5_WEAPON_BASIS.f, MP5_WEAPON_BASIS.u, MP5_WEAPON_BASIS.r);
  const handleKnob = new THREE.Mesh(knobGeo, mats.hkRubberPad);
  handleKnob.rotation.x = Math.PI * 0.5;
  knobPivot.add(handleKnob);

  // 5 subtle circumferential grip ribs along paddle cylinder
  const chRibGeo = trackGeo(new THREE.TorusGeometry(5.3 * MP5_MM, 0.45 * MP5_MM, 8, 16));
  for (let i = 0; i < 5; i++) {
    const rib = new THREE.Mesh(chRibGeo, mats.hkCavityDark);
    rib.position.z = (7.0 + i * 3.4) * MP5_MM;
    knobPivot.add(rib);
  }
  chargingHandleMesh.add(knobPivot);

  rp.add(chargingHandleMesh);

  // ---------------------------------------------------------------------------
  // 3. STANDARDIZED LOCAL TRANSFORM SOCKETS (Single Source of Truth!)
  // ---------------------------------------------------------------------------
  const makeSocket = (name: string, x: number, y: number, z: number, parent: THREE.Object3D = baseRig.root) => {
    const s = new THREE.Object3D();
    s.name = name;
    s.position.set(x, y, z);
    parent.add(s);
    return s;
  };

  const droppedMagSource = buildMp5CurvedMagGeometry();
  const magVisualCenterLocal = droppedMagSource.magVisualCenterLocal.clone();

  const sockets: WeaponRigSockets = {
    muzzle: makeSocket('MuzzleSocket', sx(MP5_DIMS.muzzleS), 0.0, 0.0),
    ejectionPort: makeSocket('EjectionPortSocket', sx(-50), 5.5 * MP5_MM, -16.5 * MP5_MM),
    sightLine: makeSocket('SightLineSocket', PTR_REAR_SIGHT_X, PTR_SIGHT_LINE_Y, 0.0),
    rightGrip: makeSocket('RightGripSocket', sx(-114), -76 * MP5_MM, 2 * MP5_MM),
    leftHandguard: makeSocket('LeftHandguardSocket', sx(130), -16 * MP5_MM, 14 * MP5_MM),
    leftMag: makeSocket('LeftMagSocket', magVisualCenterLocal.x, magVisualCenterLocal.y, 8 * MP5_MM, magazineMesh),
    chargingHandle: makeSocket('ChargingHandleSocket', 9 * MP5_MM, 4 * MP5_MM, 26 * MP5_MM, chargingHandleMesh),
    shoulderButt: makeSocket('ShoulderButtSocket', sx(MP5_DIMS.buttpadRearExtendedS), -42 * MP5_MM, 0.0, baseRig.stockSlide),
  };

  // Measure actual geometry bounds for dynamic ADS alignment, recoil clamp & buttpad clearance
  baseRig.rearCapGroup.updateMatrixWorld(true);
  const rearCapBox = new THREE.Box3().setFromObject(baseRig.rearCapGroup);
  const rearCapMaxX = Number.isFinite(rearCapBox.max.x) ? rearCapBox.max.x : PTR_REAR_ENDCAP_MAX_X;
  const rearCapDistBehindSight = Math.max(0.02, (rearCapMaxX - PTR_REAR_SIGHT_X) * CH5_WEAPON_SCALE);

  baseRig.buttpadGroup.updateMatrixWorld(true);
  const buttpadBox = new THREE.Box3().setFromObject(baseRig.buttpadGroup);
  const buttpadFrontX = Number.isFinite(buttpadBox.min.x) ? buttpadBox.min.x : sx(MP5_DIMS.buttpadRearExtendedS + 25);
  const buttpadBackX = Number.isFinite(buttpadBox.max.x) ? buttpadBox.max.x : sx(MP5_DIMS.buttpadRearExtendedS);

  const rearCapProbe = makeSocket('RearCapProbe', rearCapMaxX, 20 * MP5_MM, 0.0, baseRig.root);
  const buttpadFrontProbe = makeSocket('ButtpadFrontProbe', buttpadFrontX, -42 * MP5_MM, 0.0, baseRig.stockSlide);
  const buttpadBackProbe = makeSocket('ButtpadBackProbe', buttpadBackX, -42 * MP5_MM, 0.0, baseRig.stockSlide);

  const sightHeightMeters = PTR_SIGHT_LINE_Y * CH5_WEAPON_SCALE;
  const sightZOffsetMeters = PTR_REAR_SIGHT_X * CH5_WEAPON_SCALE;
  const combatZeroAngleRad = Math.atan2(sightHeightMeters, 20.0);

  // Align socket local -Z strictly forward along rifle-local -X (barrel downrange axis)
  sockets.muzzle.rotation.order = 'YXZ';
  sockets.muzzle.rotation.set(combatZeroAngleRad, Math.PI * 0.5, 0);
  sockets.sightLine.rotation.order = 'YXZ';
  sockets.sightLine.rotation.y = Math.PI * 0.5;

  const setStockCollapse = (collapse: number) => {
    const c = Math.max(0, Math.min(1, Number.isFinite(collapse) ? collapse : 0));
    baseRig.stockSlide.position.x = -c * PTR_STOCK_COLLAPSE_TRAVEL;
  };

  // Orient root so barrel (-X local) points straight down ViewmodelRoot -Z
  baseRig.root.scale.setScalar(CH5_WEAPON_SCALE);
  baseRig.root.rotation.y = -Math.PI * 0.5;

  const magRestPos = magazineMesh.position.clone();

  // Reusable visual factory for dropped empty magazines in cannon-es physics
  const dropMagBodyGeo = trackGeo(droppedMagSource.bodyGeo);
  const dropMagFlutesGeo = trackGeo(droppedMagSource.flutesGeo);
  dropMagBodyGeo.translate(-magVisualCenterLocal.x, -magVisualCenterLocal.y, -magVisualCenterLocal.z);
  dropMagBodyGeo.scale(CH5_WEAPON_SCALE, CH5_WEAPON_SCALE, CH5_WEAPON_SCALE);
  dropMagBodyGeo.rotateY(-Math.PI * 0.5);
  dropMagFlutesGeo.translate(-magVisualCenterLocal.x, -magVisualCenterLocal.y, -magVisualCenterLocal.z);
  dropMagFlutesGeo.scale(CH5_WEAPON_SCALE, CH5_WEAPON_SCALE, CH5_WEAPON_SCALE);
  dropMagFlutesGeo.rotateY(-Math.PI * 0.5);

  const dropBaseGeo = trackGeo(
    new THREE.BoxGeometry(25 * MP5_MM * CH5_WEAPON_SCALE, 6.2 * MP5_MM * CH5_WEAPON_SCALE, 35.5 * MP5_MM * CH5_WEAPON_SCALE),
  );
  const bpLocal = droppedMagSource.floorplateCenter.clone().sub(magVisualCenterLocal);

  const createDroppedMagVisual = (): THREE.Group => {
    const grp = new THREE.Group();
    grp.name = 'DroppedMagVisual';
    const body = new THREE.Mesh(dropMagBodyGeo, mats.hkMagSteel);
    body.castShadow = !isSoftwareGl;
    body.receiveShadow = !isSoftwareGl;
    grp.add(body);

    const flutes = new THREE.Mesh(dropMagFlutesGeo, mats.hkMagSteel);
    grp.add(flutes);

    const plate = new THREE.Mesh(dropBaseGeo, mats.hkPhosphateSteel);
    // rotateY(-PI/2) maps rifle +X -> +Z, -Z -> +X so rifle rotZ(-theta) becomes rotX(+theta)
    plate.position.set(0, bpLocal.y * CH5_WEAPON_SCALE, bpLocal.x * CH5_WEAPON_SCALE);
    plate.rotation.x = droppedMagSource.floorplateRotZ;
    grp.add(plate);
    return grp;
  };

  return {
    root: baseRig.root,
    baseRig,
    magazineMesh,
    magTopRoundMesh,
    boltCarrierMesh,
    chamberRoundMesh,
    chargingHandleMesh,
    triggerMesh,
    fireSelectorMesh,
    buttpadGroup: baseRig.buttpadGroup,
    rearCapProbe,
    buttpadFrontProbe,
    buttpadBackProbe,
    sockets,
    magRestPos,
    magVisualCenterLocal,
    boltBaseX,
    chargingHandleBaseX,
    chargingHandleBaseRotX,
    sightHeightMeters,
    sightZOffsetMeters,
    rearCapDistBehindSight,
    combatZeroAngleRad,
    setStockCollapse,
    setRearApertureWidth: baseRig.setRearApertureWidth,
    createDroppedMagVisual,
    applyMechanicalState: (s) => {
      boltCarrierMesh.position.x = boltBaseX + s.boltStroke * BOLT_MAX_STROKE;
      // Charging handle rides back along cocking tube slot and rotates UP into angled lock notch when empty
      chargingHandleMesh.position.x = chargingHandleBaseX + s.chargingHandlePull * chargingHandleTravel;
      chargingHandleMesh.rotation.x = chargingHandleBaseRotX - s.chargingHandleLockUp * 0.72;
      triggerMesh.rotation.z = s.triggerPull * 0.28;
      fireSelectorMesh.rotation.z = s.selectorAngleZ;
      magazineMesh.visible = s.magVisible;
      magazineMesh.position.set(
        magRestPos.x + s.magOffsetX,
        magRestPos.y + s.magOffsetY,
        magRestPos.z + s.magOffsetZ,
      );
      magTopRoundMesh.visible = s.magVisible && s.magHasTopRound;
      chamberRoundMesh.visible = s.chamberRoundVisible;
      // Solid stamped-steel MP5A3 magazine has no translucent witness strip (magWitnessLevel retained for API compat)
      void s.magWitnessLevel;
    },
    dispose: () => {
      baseRig.dispose();
      extraGeos.forEach((g) => g.dispose());
      extraMats.forEach((m) => m.dispose());
      extraTextures.forEach((t) => t.dispose());
    },
  };
}
