/**
 * Camera Mode 3D Studio Visuals:
 * - High-detail spinning copper-jacketed bullet mesh + Mach shock cone (synced to real BallisticsPool)
 * - Live trajectory trail ribbons from gun muzzle through flight path to impact/exit
 * - Precision entry & exit impact vector markers on the real target body
 * - World-space AI Shooter rig (real PTR-9CT SBR)
 * - Object Manager hero weapon showcase (real PTR-9CT SBR turntable)
 */

import * as THREE from 'three';
import {
  buildArticulatedWeaponRig,
  CH5_WEAPON_SCALE,
  type ArticulatedWeaponRig,
} from '../weapon/weaponRig';
import { buildGlock19Rig, G19_DIMS, G19_MM } from '../weapon/glock19';
import type { WeaponId } from '../sim/config';
import type { RifleMaterials } from '../three/materials';
import type { BallisticProjectile } from '../weapon/ballistics';
import type { RecoilPresetId } from '../weapon/recoilSystem';

const MAX_BULLET_VISUALS = 16;
const MAX_TRAIL_POINTS = 64;
const MAX_TRAILS = 8;
const MAX_IMPACT_MARKERS = 16;

export interface ImpactMarkerRecord {
  entryPoint: THREE.Vector3;
  entryNormal: THREE.Vector3;
  bulletDir: THREE.Vector3;
  exitPoint: THREE.Vector3 | null;
  partLabel: string;
  isHeadshot: boolean;
  isExit: boolean;
}

interface BulletVisualSlot {
  group: THREE.Group;
  bodyMesh: THREE.Mesh;
  coreMesh: THREE.Mesh;
  coneMesh: THREE.Mesh;
  spinAngle: number;
}

interface TrailSlot {
  line: THREE.Line;
  geo: THREE.BufferGeometry;
  positions: Float32Array;
  count: number;
  active: boolean;
  age: number;
}

interface MarkerSlot {
  group: THREE.Group;
  entryRing: THREE.Mesh;
  axisLine: THREE.Line;
  exitRing: THREE.Mesh;
  active: boolean;
}

/**
 * Builds a LatheGeometry ogive rifle/pistol projectile oriented along -Z (nose at -Z).
 */
function buildBulletGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.0, -0.022), // boat-tail rear center
    new THREE.Vector2(0.0085, -0.021),
    new THREE.Vector2(0.0115, -0.014), // bearing surface rear
    new THREE.Vector2(0.0115, 0.004), // bearing surface front
    new THREE.Vector2(0.0108, 0.011), // ogive curve
    new THREE.Vector2(0.0088, 0.018),
    new THREE.Vector2(0.0056, 0.024),
    new THREE.Vector2(0.0022, 0.0285),
    new THREE.Vector2(0.0, 0.030), // nose tip
  ];
  const geo = new THREE.LatheGeometry(pts, 20);
  // Rotate so nose (+Y from Lathe) points down -Z (Three.js forward / barrel dir)
  geo.rotateX(-Math.PI * 0.5);
  geo.computeVertexNormals();
  return geo;
}

export class CameraModeVisuals {
  public readonly root = new THREE.Group();
  public readonly shooterStandRoot = new THREE.Group();
  public readonly shooterAimPivot = new THREE.Group();
  public readonly mp5ShooterRig: ArticulatedWeaponRig;
  public readonly glockShooterRig: ArticulatedWeaponRig;
  public shooterWeaponRig: ArticulatedWeaponRig;

  public readonly showcaseRoot = new THREE.Group();
  public readonly showcaseWeaponPivot = new THREE.Group();
  public readonly mp5ShowcaseRig: ArticulatedWeaponRig;
  public readonly glockShowcaseRig: ArticulatedWeaponRig;
  public showcaseWeaponRig: ArticulatedWeaponRig;
  private activeWeaponId: WeaponId = 'mp5a3';
  private showcaseSlideTimer = 0;
  private showcaseMagTimer = 0;
  private showcaseLockOpen = false;

  private readonly bulletGeo: THREE.BufferGeometry;
  private readonly bulletMat: THREE.MeshStandardMaterial;
  private readonly coreGeo: THREE.SphereGeometry;
  private readonly coreMat: THREE.MeshBasicMaterial;
  private readonly coneGeo: THREE.ConeGeometry;
  private readonly coneMat: THREE.MeshBasicMaterial;
  private readonly bullets: BulletVisualSlot[] = [];

  private readonly trailMat: THREE.LineBasicMaterial;
  private readonly trails: TrailSlot[] = [];
  private readonly activeTrailByProj = new Int16Array(32).fill(-1);

  private readonly markerRingGeo: THREE.RingGeometry;
  private readonly entryRingMat: THREE.MeshBasicMaterial;
  private readonly exitRingMat: THREE.MeshBasicMaterial;
  private readonly axisMat: THREE.LineBasicMaterial;
  private readonly markers: MarkerSlot[] = [];
  private nextMarkerSlot = 0;
  private nextTrailSlot = 0;

  // Scratch vectors (zero GC per frame)
  private readonly _dir = new THREE.Vector3();
  private readonly _fwd = new THREE.Vector3(0, 0, -1);
  private readonly _quat = new THREE.Quaternion();
  private readonly _endPt = new THREE.Vector3();
  private readonly _zAxis = new THREE.Vector3(0, 0, 1);

  // Recoil & bolt cycle visual animation for the world-space AI shooter gun
  private shooterRecoilZ = 0;
  private shooterRecoilPitch = 0;
  private shooterBoltCycle = 0;
  private lastActiveBulletPos = new THREE.Vector3();
  private lastActiveBulletDir = new THREE.Vector3(0, 0, -1);
  private hasLastBullet = false;

  constructor(scene: THREE.Scene, mats: RifleMaterials, isSoftwareGl: boolean) {
    this.root.name = 'CameraModeVisualsRoot';
    this.root.visible = false;
    scene.add(this.root);

    // 1. Real world-space PTR-9CT SBR AI Shooter Rig
    this.shooterStandRoot.name = 'AiShooterStand';
    this.shooterAimPivot.name = 'AiShooterAimPivot';
    this.shooterAimPivot.position.set(0, 1.38, 0);
    this.shooterAimPivot.rotation.order = 'YXZ';
    this.shooterStandRoot.add(this.shooterAimPivot);

    this.mp5ShooterRig = buildArticulatedWeaponRig(mats, isSoftwareGl);
    // Align barrel straight along -Z from the aim pivot (matches CH5_WEAPON_SCALE)
    this.mp5ShooterRig.root.scale.setScalar(CH5_WEAPON_SCALE * 1.18);
    this.mp5ShooterRig.root.position.set(0, 0.0, 0.05);
    this.mp5ShooterRig.baseRig.muzzleFlashGroup.visible = false;
    this.mp5ShooterRig.baseRig.muzzleLight.intensity = 0;
    this.shooterAimPivot.add(this.mp5ShooterRig.root);

    this.glockShooterRig = buildGlock19Rig(mats, isSoftwareGl);
    this.glockShooterRig.root.scale.setScalar(CH5_WEAPON_SCALE * 1.18);
    this.glockShooterRig.root.position.set(0, 0.0, 0.05);
    this.glockShooterRig.root.visible = false;
    this.shooterAimPivot.add(this.glockShooterRig.root);

    this.shooterWeaponRig = this.mp5ShooterRig;
    this.root.add(this.shooterStandRoot);

    // 2. Object Manager Hero Weapon Showcase Turntable (real MP5A3 & Glock 19 Gen 5 FS)
    this.showcaseRoot.name = 'ObjectManagerWeaponShowcase';
    this.showcaseRoot.visible = false;

    this.showcaseWeaponPivot.name = 'ShowcaseWeaponPivot';
    this.showcaseWeaponPivot.position.set(0, 1.07, 0);
    this.mp5ShowcaseRig = buildArticulatedWeaponRig(mats, isSoftwareGl);
    // Showcase slightly larger for crisp hero inspection in Object Manager
    this.mp5ShowcaseRig.root.scale.setScalar(CH5_WEAPON_SCALE * 1.65);
    this.mp5ShowcaseRig.root.position.set(0, 0.0, 0.0);
    this.mp5ShowcaseRig.baseRig.muzzleFlashGroup.visible = false;
    this.mp5ShowcaseRig.baseRig.muzzleLight.intensity = 0;
    this.showcaseWeaponPivot.add(this.mp5ShowcaseRig.root);

    // Compact 185 mm Glock 19 uses a dedicated heroic turntable scale so both weapons inspect clearly
    this.glockShowcaseRig = buildGlock19Rig(mats, isSoftwareGl);
    this.glockShowcaseRig.root.scale.setScalar(CH5_WEAPON_SCALE * 3.15);
    this.glockShowcaseRig.root.position.set(0, 0.14, 0.0);
    this.glockShowcaseRig.root.visible = false;
    this.showcaseWeaponPivot.add(this.glockShowcaseRig.root);

    this.showcaseWeaponRig = this.mp5ShowcaseRig;
    this.showcaseRoot.add(this.showcaseWeaponPivot);
    scene.add(this.showcaseRoot);

    // 4. High-detail copper-jacketed bullet pool + subtle Mach shock cone
    this.bulletGeo = buildBulletGeometry();
    this.bulletMat = new THREE.MeshStandardMaterial({
      color: 0xd0894a, // rich copper-brass FMJ jacket
      metalness: 0.92,
      roughness: 0.22,
      emissive: 0x421c06,
      emissiveIntensity: 0.35,
    });
    this.coreGeo = new THREE.SphereGeometry(0.011, 10, 8);
    this.coreMat = new THREE.MeshBasicMaterial({
      color: 0xffa64d,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.coneGeo = new THREE.ConeGeometry(0.058, 0.22, 24, 1, true);
    this.coneGeo.rotateX(-Math.PI * 0.5); // apex points toward -Z
    this.coneGeo.translate(0, 0, 0.085); // trail behind bullet nose
    this.coneMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    for (let i = 0; i < MAX_BULLET_VISUALS; i++) {
      const group = new THREE.Group();
      group.visible = false;
      const bodyMesh = new THREE.Mesh(this.bulletGeo, this.bulletMat);
      bodyMesh.scale.setScalar(1.45);
      const coreMesh = new THREE.Mesh(this.coreGeo, this.coreMat);
      coreMesh.position.set(0, 0, 0.03);
      const coneMesh = new THREE.Mesh(this.coneGeo, this.coneMat);
      group.add(bodyMesh, coreMesh, coneMesh);
      this.root.add(group);
      this.bullets.push({
        group,
        bodyMesh,
        coreMesh,
        coneMesh,
        spinAngle: 0,
      });
    }

    // 5. Trajectory ribbon trail pool
    this.trailMat = new THREE.LineBasicMaterial({
      color: 0xc2410c,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    for (let i = 0; i < MAX_TRAILS; i++) {
      const positions = new Float32Array(MAX_TRAIL_POINTS * 3);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geo.setDrawRange(0, 0);
      const line = new THREE.Line(geo, this.trailMat);
      line.frustumCulled = false;
      line.visible = false;
      line.renderOrder = 10;
      this.root.add(line);
      this.trails.push({ line, geo, positions, count: 0, active: false, age: 0 });
    }

    // 6. Entry / Exit impact vector markers
    this.markerRingGeo = new THREE.RingGeometry(0.032, 0.044, 24);
    this.entryRingMat = new THREE.MeshBasicMaterial({
      color: 0xb91c1c,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthTest: false,
    });
    this.exitRingMat = new THREE.MeshBasicMaterial({
      color: 0xd97706,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthTest: false,
    });
    this.axisMat = new THREE.LineBasicMaterial({
      color: 0xb91c1c,
      transparent: true,
      opacity: 0.85,
      depthTest: false,
    });

    for (let i = 0; i < MAX_IMPACT_MARKERS; i++) {
      const group = new THREE.Group();
      group.visible = false;
      const entryRing = new THREE.Mesh(this.markerRingGeo, this.entryRingMat);
      entryRing.renderOrder = 995;
      const exitRing = new THREE.Mesh(this.markerRingGeo, this.exitRingMat);
      exitRing.renderOrder = 995;
      exitRing.visible = false;
      const lineGeo = new THREE.BufferGeometry();
      lineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
      const axisLine = new THREE.Line(lineGeo, this.axisMat);
      axisLine.frustumCulled = false;
      axisLine.renderOrder = 994;
      group.add(entryRing, exitRing, axisLine);
      this.root.add(group);
      this.markers.push({ group, entryRing, exitRing, axisLine, active: false });
    }
  }

  public setShooterPose(
    posX: number,
    posZ: number,
    aimTargetWorld: THREE.Vector3,
    showRig: boolean,
  ): void {
    this.shooterStandRoot.visible = showRig;
    this.shooterStandRoot.position.set(posX, 0, posZ);
    const pivotWorldY = 1.38;
    const dx = aimTargetWorld.x - posX;
    const dy = aimTargetWorld.y - pivotWorldY;
    const dz = aimTargetWorld.z - posZ;
    const horizDist = Math.max(0.001, Math.hypot(dx, dz));
    const yaw = Math.atan2(-dx, -dz);
    const pitch = Math.atan2(dy, horizDist);
    this.shooterAimPivot.rotation.set(pitch + this.shooterRecoilPitch, yaw, 0, 'YXZ');
    this.shooterStandRoot.updateMatrixWorld(true);
  }

  public triggerShooterRecoil(caliber: RecoilPresetId): void {
    const scale = caliber === '762' ? 1.45 : caliber === '556' ? 1.15 : 0.9;
    this.shooterRecoilZ = 0.042 * scale;
    this.shooterRecoilPitch = 0.045 * scale;
    this.shooterBoltCycle = 1.0;
  }

  public setActiveWeapon(id: WeaponId): void {
    this.activeWeaponId = id;
    const isGlock = id === 'glock19';
    this.mp5ShooterRig.root.visible = !isGlock;
    this.glockShooterRig.root.visible = isGlock;
    this.shooterWeaponRig = isGlock ? this.glockShooterRig : this.mp5ShooterRig;
    this.mp5ShowcaseRig.root.visible = !isGlock;
    this.glockShowcaseRig.root.visible = isGlock;
    this.showcaseWeaponRig = isGlock ? this.glockShowcaseRig : this.mp5ShowcaseRig;
    this.showcaseSlideTimer = 0;
    this.showcaseMagTimer = 0;
    this.showcaseLockOpen = false;
  }

  public setShowcaseSlideLock(locked: boolean): void {
    this.showcaseLockOpen = locked;
    if (locked) {
      this.showcaseSlideTimer = 0;
    }
  }

  public triggerShowcaseAction(action: 'bolt' | 'reload'): void {
    if (action === 'bolt') {
      this.showcaseLockOpen = false;
      this.showcaseSlideTimer = 1.0;
    } else {
      this.showcaseMagTimer = 1.0;
    }
  }

  public stepShowcaseAnimation(dt: number): void {
    if (this.showcaseSlideTimer > 0) {
      this.showcaseSlideTimer = Math.max(0, this.showcaseSlideTimer - dt * 2.4);
    }
    if (this.showcaseMagTimer > 0) {
      this.showcaseMagTimer = Math.max(0, this.showcaseMagTimer - dt * 1.15);
    }
    const slidePull = Math.sin(this.showcaseSlideTimer * Math.PI);
    const magDrop = Math.sin(this.showcaseMagTimer * Math.PI);
    if (this.activeWeaponId === 'glock19') {
      const effectiveSlide = this.showcaseLockOpen ? G19_DIMS.slideLockQ : slidePull;
      this.glockShowcaseRig.applyMechanicalState({
        boltStroke: effectiveSlide,
        chargingHandlePull: 0,
        chargingHandleLockUp: 0,
        triggerPull: !this.showcaseLockOpen && slidePull > 0.6 ? 1 : 0,
        selectorAngleZ: 0,
        magOffsetX: 0,
        magOffsetY: -magDrop * 52 * G19_MM,
        magOffsetZ: 0,
        magVisible: true,
        magHasTopRound: !this.showcaseLockOpen && magDrop > 0.12,
        chamberRoundVisible: !this.showcaseLockOpen && slidePull > 0.2,
      });
    } else {
      this.mp5ShowcaseRig.applyMechanicalState({
        boltStroke: slidePull,
        chargingHandlePull: slidePull * 0.85,
        chargingHandleLockUp: 0,
        triggerPull: 0,
        selectorAngleZ: 0,
        magOffsetX: 0,
        magOffsetY: -magDrop * 1.2,
        magOffsetZ: 0,
        magVisible: true,
        magHasTopRound: true,
        chamberRoundVisible: slidePull > 0.25,
      });
    }
  }

  public stepShooterAnimation(dt: number): void {
    const damp = 1 - Math.exp(-18 * dt);
    this.shooterRecoilZ += (0 - this.shooterRecoilZ) * damp;
    this.shooterRecoilPitch += (0 - this.shooterRecoilPitch) * damp;
    this.shooterBoltCycle = Math.max(0, this.shooterBoltCycle - dt * 11.5);
    const boltPull = Math.sin(Math.min(1, this.shooterBoltCycle) * Math.PI);
    this.shooterWeaponRig.root.position.z = 0.05 + this.shooterRecoilZ;
    this.shooterWeaponRig.applyMechanicalState({
      boltStroke: boltPull,
      chargingHandlePull: 0,
      chargingHandleLockUp: 0,
      triggerPull: this.shooterBoltCycle > 0.6 ? 1 : 0,
      selectorAngleZ: 0,
      magOffsetX: 0,
      magOffsetY: 0,
      magOffsetZ: 0,
      magVisible: true,
      magHasTopRound: true,
      magWitnessLevel: 3,
      chamberRoundVisible: boltPull > 0.35,
    });
  }

  public recordShotStart(projIndex: number, muzzlePos: THREE.Vector3): void {
    const slotIdx = this.nextTrailSlot;
    this.nextTrailSlot = (this.nextTrailSlot + 1) % MAX_TRAILS;
    const t = this.trails[slotIdx];
    t.active = true;
    t.age = 0;
    t.count = 1;
    t.positions[0] = muzzlePos.x;
    t.positions[1] = muzzlePos.y;
    t.positions[2] = muzzlePos.z;
    t.geo.setDrawRange(0, 1);
    (t.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    t.line.visible = true;
    if (projIndex >= 0 && projIndex < this.activeTrailByProj.length) {
      this.activeTrailByProj[projIndex] = slotIdx;
    }
    this.lastActiveBulletPos.copy(muzzlePos);
    this.hasLastBullet = true;
  }

  public recordImpactMarker(record: ImpactMarkerRecord): void {
    const m = this.markers[this.nextMarkerSlot];
    this.nextMarkerSlot = (this.nextMarkerSlot + 1) % MAX_IMPACT_MARKERS;
    m.active = true;
    m.group.visible = true;

    m.entryRing.position.copy(record.entryPoint);
    this._quat.setFromUnitVectors(this._zAxis, record.entryNormal);
    m.entryRing.quaternion.copy(this._quat);

    const posAttr = m.axisLine.geometry.attributes.position as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    if (record.exitPoint) {
      this._endPt.copy(record.exitPoint);
      m.exitRing.visible = true;
      m.exitRing.position.copy(record.exitPoint);
      this._quat.setFromUnitVectors(this._zAxis, record.bulletDir);
      m.exitRing.quaternion.copy(this._quat);
    } else {
      this._endPt.copy(record.entryPoint).addScaledVector(record.bulletDir, 0.28);
      m.exitRing.visible = false;
    }
    arr[0] = record.entryPoint.x - record.bulletDir.x * 0.22;
    arr[1] = record.entryPoint.y - record.bulletDir.y * 0.22;
    arr[2] = record.entryPoint.z - record.bulletDir.z * 0.22;
    arr[3] = this._endPt.x;
    arr[4] = this._endPt.y;
    arr[5] = this._endPt.z;
    posAttr.needsUpdate = true;
  }

  public syncProjectiles(
    projs: BallisticProjectile[],
    simDt: number,
    showTrail: boolean,
    showMarkers: boolean,
  ): { activeBullet: boolean; bulletPos: THREE.Vector3; bulletDir: THREE.Vector3; bulletSpeed: number } {
    let slotUsed = 0;
    let foundActive = false;
    let speed = 0;

    for (let i = 0; i < projs.length; i++) {
      const p = projs[i];
      if (!p.active) continue;

      if (slotUsed < MAX_BULLET_VISUALS) {
        const b = this.bullets[slotUsed++];
        b.group.visible = true;
        b.group.position.set(p.posX, p.posY, p.posZ);
        this._dir.set(p.velX, p.velY, p.velZ);
        const curSpeed = this._dir.length();
        if (curSpeed > 0.01) {
          this._dir.divideScalar(curSpeed);
          this._quat.setFromUnitVectors(this._fwd, this._dir);
          b.group.quaternion.copy(this._quat);
        }
        // Authentic rifling spin (~1200 rad/s scaled by simDt so slow-mo shows bullet rotating!)
        b.spinAngle += simDt * 180;
        b.bodyMesh.rotation.z = b.spinAngle;
        const scaleMult = p.caliber === '762' ? 1.75 : p.caliber === '556' ? 1.55 : 1.45;
        b.bodyMesh.scale.setScalar(scaleMult);
        b.coneMesh.visible = curSpeed > 180;

        if (!foundActive) {
          foundActive = true;
          speed = curSpeed;
          this.lastActiveBulletPos.set(p.posX, p.posY, p.posZ);
          this.lastActiveBulletDir.copy(this._dir);
          this.hasLastBullet = true;
        }
      }

      // Append position to projectile's trajectory trail
      const trailIdx = i < this.activeTrailByProj.length ? this.activeTrailByProj[i] : -1;
      if (trailIdx >= 0) {
        const t = this.trails[trailIdx];
        if (t.active && t.count < MAX_TRAIL_POINTS) {
          const lastIdx = (t.count - 1) * 3;
          const distSq =
            (p.posX - t.positions[lastIdx]) ** 2 +
            (p.posY - t.positions[lastIdx + 1]) ** 2 +
            (p.posZ - t.positions[lastIdx + 2]) ** 2;
          if (distSq > 0.0025 || t.count === 1) {
            const wi = t.count * 3;
            t.positions[wi] = p.posX;
            t.positions[wi + 1] = p.posY;
            t.positions[wi + 2] = p.posZ;
            t.count += 1;
            t.geo.setDrawRange(0, t.count);
            (t.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
          }
        }
      }
    }

    for (let i = slotUsed; i < MAX_BULLET_VISUALS; i++) {
      this.bullets[i].group.visible = false;
    }

    for (let i = 0; i < MAX_TRAILS; i++) {
      const t = this.trails[i];
      if (!t.active) {
        t.line.visible = false;
      } else {
        t.age += simDt;
        t.line.visible = showTrail;
      }
    }

    for (let i = 0; i < MAX_IMPACT_MARKERS; i++) {
      const m = this.markers[i];
      m.group.visible = m.active && showMarkers;
    }

    return {
      activeBullet: foundActive,
      bulletPos: this.lastActiveBulletPos,
      bulletDir: this.lastActiveBulletDir,
      bulletSpeed: speed,
    };
  }

  public finalizeTrailAtImpact(projIndex: number, hitPos: THREE.Vector3): void {
    if (projIndex < 0 || projIndex >= this.activeTrailByProj.length) return;
    const trailIdx = this.activeTrailByProj[projIndex];
    if (trailIdx < 0) return;
    const t = this.trails[trailIdx];
    if (t.active && t.count < MAX_TRAIL_POINTS) {
      const wi = t.count * 3;
      t.positions[wi] = hitPos.x;
      t.positions[wi + 1] = hitPos.y;
      t.positions[wi + 2] = hitPos.z;
      t.count += 1;
      t.geo.setDrawRange(0, t.count);
      (t.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
    this.activeTrailByProj[projIndex] = -1;
  }

  public clearSession(): void {
    this.shooterRecoilZ = 0;
    this.shooterRecoilPitch = 0;
    this.shooterBoltCycle = 0;
    this.hasLastBullet = false;
    for (let i = 0; i < this.bullets.length; i++) {
      this.bullets[i].group.visible = false;
    }
    for (let i = 0; i < this.trails.length; i++) {
      const t = this.trails[i];
      t.active = false;
      t.count = 0;
      t.age = 0;
      t.geo.setDrawRange(0, 0);
      t.line.visible = false;
    }
    this.activeTrailByProj.fill(-1);
    for (let i = 0; i < this.markers.length; i++) {
      const m = this.markers[i];
      m.active = false;
      m.group.visible = false;
    }
  }

  public getHasLastBullet(): boolean {
    return this.hasLastBullet;
  }

  public dispose(): void {
    this.bulletGeo.dispose();
    this.bulletMat.dispose();
    this.coreGeo.dispose();
    this.coreMat.dispose();
    this.coneGeo.dispose();
    this.coneMat.dispose();
    this.trailMat.dispose();
    this.markerRingGeo.dispose();
    this.entryRingMat.dispose();
    this.exitRingMat.dispose();
    this.axisMat.dispose();
    for (const t of this.trails) t.geo.dispose();
    for (const m of this.markers) m.axisLine.geometry.dispose();
    this.mp5ShooterRig.dispose();
    this.glockShooterRig.dispose();
    this.mp5ShowcaseRig.dispose();
    this.glockShowcaseRig.dispose();
    this.root.parent?.remove(this.root);
    this.showcaseRoot.parent?.remove(this.showcaseRoot);
  }
}
