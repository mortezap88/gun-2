/**
 * Pure Camera Mode & Object Manager domain logic.
 * Zero Three.js / DOM dependencies so `node:test` runs fast and deterministically.
 */

import type { BodyPart } from '../sim/config';
import type { RecoilPresetId } from '../weapon/recoilSystem';

export type ShootingSampleId =
  | 'chest-single'
  | 'head-single'
  | 'burst-3'
  | 'leg-stumble'
  | 'full-takedown'
  | 'blood-closeup';

export type CameraPresetId =
  | 'free'
  | 'followBullet'
  | 'sideProfile'
  | 'muzzle'
  | 'impact'
  | 'overhead';

export type ObjectManagerTab = 'weapon' | 'character';

export type ShotPhase = 'ready' | 'muzzle' | 'flight' | 'impact' | 'blood' | 'settle';

export interface ShootingSampleSpec {
  id: ShootingSampleId;
  label: string;
  shortLabel: string;
  description: string;
  distanceM: number; // distance from AI shooter muzzle to target Z
  rounds: number;
  intervalS: number; // sim-time spacing between rounds
  aimSequence: Array<{
    part: BodyPart;
    offsetX: number;
    offsetY: number;
    offsetZ: number;
  }>;
  recommendedCaliber: RecoilPresetId;
  defaultSpeed: number; // initial timeScale when launching sample
  defaultCamera: CameraPresetId;
}

export const SHOOTING_SAMPLES: ShootingSampleSpec[] = [
  {
    id: 'chest-single',
    label: 'Chest Shot',
    shortLabel: 'Chest',
    description: 'Single torso impact to study entry mist, stagger, and recoil.',
    distanceM: 7.5,
    rounds: 1,
    intervalS: 0.2,
    aimSequence: [{ part: 'torso', offsetX: 0.02, offsetY: 0.04, offsetZ: 0 }],
    recommendedCaliber: 'mp5',
    defaultSpeed: 0.05,
    defaultCamera: 'sideProfile',
  },
  {
    id: 'head-single',
    label: 'Headshot',
    shortLabel: 'Head',
    description: 'Lethal cranial round showing bullet flight, mist cone, and collapse.',
    distanceM: 7.0,
    rounds: 1,
    intervalS: 0.2,
    aimSequence: [{ part: 'head', offsetX: 0, offsetY: 0.02, offsetZ: 0 }],
    recommendedCaliber: 'mp5',
    defaultSpeed: 0.02,
    defaultCamera: 'followBullet',
  },
  {
    id: 'burst-3',
    label: '3-Round Burst',
    shortLabel: 'Burst',
    description: 'Controlled upper-body burst for casing ejection and stacked reactions.',
    distanceM: 8.0,
    rounds: 3,
    intervalS: 0.14,
    aimSequence: [
      { part: 'torso', offsetX: -0.04, offsetY: 0.0, offsetZ: 0 },
      { part: 'torso', offsetX: 0.03, offsetY: 0.08, offsetZ: 0 },
      { part: 'torso', offsetX: 0.01, offsetY: 0.14, offsetZ: 0 },
    ],
    recommendedCaliber: '556',
    defaultSpeed: 0.05,
    defaultCamera: 'sideProfile',
  },
  {
    id: 'leg-stumble',
    label: 'Leg Stumble',
    shortLabel: 'Leg',
    description: 'Thigh impact isolating knee buckle, limp asymmetry, and blood drip.',
    distanceM: 6.5,
    rounds: 1,
    intervalS: 0.2,
    aimSequence: [{ part: 'thighR', offsetX: 0, offsetY: 0.0, offsetZ: 0 }],
    recommendedCaliber: 'mp5',
    defaultSpeed: 0.05,
    defaultCamera: 'impact',
  },
  {
    id: 'full-takedown',
    label: 'Full Takedown',
    shortLabel: 'Takedown',
    description: 'Five-round sequence through stagger, collapse, and ground pool spread.',
    distanceM: 9.0,
    rounds: 5,
    intervalS: 0.18,
    aimSequence: [
      { part: 'torso', offsetX: -0.05, offsetY: -0.02, offsetZ: 0 },
      { part: 'torso', offsetX: 0.04, offsetY: 0.05, offsetZ: 0 },
      { part: 'thighL', offsetX: 0, offsetY: 0.03, offsetZ: 0 },
      { part: 'torso', offsetX: 0.0, offsetY: 0.1, offsetZ: 0 },
      { part: 'head', offsetX: 0, offsetY: 0.01, offsetZ: 0 },
    ],
    recommendedCaliber: '762',
    defaultSpeed: 0.1,
    defaultCamera: 'sideProfile',
  },
  {
    id: 'blood-closeup',
    label: 'Blood Close-Up',
    shortLabel: 'Close-Up',
    description: 'Short-range 5.56 over-penetration to inspect entry, exit, and splatter.',
    distanceM: 4.5,
    rounds: 1,
    intervalS: 0.2,
    aimSequence: [{ part: 'torso', offsetX: 0.01, offsetY: 0.06, offsetZ: 0 }],
    recommendedCaliber: '556',
    defaultSpeed: 0.01,
    defaultCamera: 'impact',
  },
];

export const CAMERA_PRESETS: Array<{ id: CameraPresetId; label: string }> = [
  { id: 'free', label: 'Free Orbit' },
  { id: 'followBullet', label: 'Follow Bullet' },
  { id: 'sideProfile', label: 'Side' },
  { id: 'muzzle', label: 'Muzzle' },
  { id: 'impact', label: 'Impact' },
  { id: 'overhead', label: 'Top' },
];

export const SPEED_MIN = 0.001;
export const SPEED_MAX = 2.0;

export const SPEED_PRESETS: Array<{ label: string; value: number }> = [
  { label: '0.005×', value: 0.005 },
  { label: '0.02×', value: 0.02 },
  { label: '0.05×', value: 0.05 },
  { label: '0.1×', value: 0.1 },
  { label: '0.25×', value: 0.25 },
  { label: '1×', value: 1.0 },
  { label: '2×', value: 2.0 },
];

export function getSampleById(id: ShootingSampleId): ShootingSampleSpec {
  return SHOOTING_SAMPLES.find((s) => s.id === id) ?? SHOOTING_SAMPLES[0];
}

/**
 * Logarithmic mapping between slider [0..1000] and timeScale [0.001..2.0].
 * Gives ultra-fine precision in the 0.001x..0.05x slow-motion band while still reaching 2.0x.
 */
export function sliderToTimeScale(sliderVal: number): number {
  const t = Math.max(0, Math.min(1, sliderVal / 1000));
  const raw = SPEED_MIN * Math.pow(SPEED_MAX / SPEED_MIN, t);
  if (raw < 0.01) return Math.round(raw * 10000) / 10000;
  if (raw < 0.1) return Math.round(raw * 1000) / 1000;
  if (raw < 1.0) return Math.round(raw * 100) / 100;
  return Math.round(raw * 20) / 20;
}

export function timeScaleToSlider(scale: number): number {
  const clamped = Math.max(SPEED_MIN, Math.min(SPEED_MAX, scale));
  const t = Math.log(clamped / SPEED_MIN) / Math.log(SPEED_MAX / SPEED_MIN);
  return Math.round(Math.max(0, Math.min(1, t)) * 1000);
}

export function formatTimeScale(scale: number, paused = false): string {
  if (paused || scale <= 0) return '0.000×';
  if (scale < 0.01) return `${scale.toFixed(3)}×`;
  if (scale < 0.1) return `${scale.toFixed(3)}×`;
  if (scale < 1.0) return `${scale.toFixed(2)}×`;
  return `${scale.toFixed(1)}×`;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, seconds);
  if (s < 10) return `${s.toFixed(3)}s`;
  return `${s.toFixed(2)}s`;
}

export function formatRecordingTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export interface TimelineInput {
  elapsedSimS: number;
  hasFired: boolean;
  hasActiveBullet: boolean;
  hasHitTarget: boolean;
  targetAlive: boolean;
  firstShotAtS: number;
  firstHitAtS: number;
}

export function computeShotPhase(input: TimelineInput): ShotPhase {
  if (!input.hasFired) return 'ready';
  const sinceShot = input.elapsedSimS - input.firstShotAtS;
  if (sinceShot < 0.006 && !input.hasHitTarget) return 'muzzle';
  if (input.hasActiveBullet && !input.hasHitTarget) return 'flight';
  if (input.hasHitTarget) {
    const sinceHit = input.elapsedSimS - input.firstHitAtS;
    if (sinceHit < 0.08) return 'impact';
    if (sinceHit < 2.2) return 'blood';
    return 'settle';
  }
  return input.targetAlive ? 'flight' : 'settle';
}

export function computeTimelineProgress(input: TimelineInput): number {
  if (!input.hasFired) return 0;
  const totalStudyDuration = Math.max(2.6, (input.firstHitAtS >= 0 ? input.firstHitAtS : 0.05) + 3.2);
  return Math.max(0, Math.min(1, input.elapsedSimS / totalStudyDuration));
}

export function getSampleAimStep(
  sample: ShootingSampleSpec,
  roundIndex: number,
): { part: BodyPart; offsetX: number; offsetY: number; offsetZ: number } {
  const idx = Math.max(0, Math.min(sample.aimSequence.length - 1, roundIndex));
  return sample.aimSequence[idx];
}

export interface CameraModeOverlayState {
  showTrail: boolean;
  showMarkers: boolean;
  showShooterRig: boolean;
  useOptics: boolean;
}

export const DEFAULT_CAMERA_OVERLAYS: CameraModeOverlayState = {
  showTrail: true,
  showMarkers: true,
  showShooterRig: true,
  useOptics: false,
};

export interface CameraModeSnapshot {
  sampleId: ShootingSampleId;
  cameraPreset: CameraPresetId;
  timeScale: number;
  paused: boolean;
  isPlayingSample: boolean;
  roundsFired: number;
  roundsTotal: number;
  elapsedSimS: number;
  phase: ShotPhase;
  progress: number;
  bulletSpeedMps: number;
  bulletActive: boolean;
  lastImpactLabel: string;
  lastImpactVelMps: number;
  lastImpactKePct: number;
  targetAlive: boolean;
  targetHp: number;
  overlays: CameraModeOverlayState;
}
