import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SHOOTING_SAMPLES,
  SPEED_MAX,
  SPEED_MIN,
  computeShotPhase,
  computeTimelineProgress,
  formatRecordingTime,
  formatTimeScale,
  getSampleAimStep,
  getSampleById,
  sliderToTimeScale,
  timeScaleToSlider,
} from './cameraModeLogic';

test('logarithmic speed slider round-trips accurately from 0.001x to 2.0x', () => {
  assert.equal(sliderToTimeScale(0), SPEED_MIN);
  assert.equal(sliderToTimeScale(1000), SPEED_MAX);

  for (const target of [0.001, 0.005, 0.01, 0.02, 0.05, 0.1, 0.25, 0.5, 1.0, 2.0]) {
    const slider = timeScaleToSlider(target);
    const back = sliderToTimeScale(slider);
    assert.ok(
      Math.abs(back - target) / target < 0.05,
      `Expected round-trip of ${target} to stay within 5%, got ${back} (slider=${slider})`,
    );
  }
});

test('formatTimeScale renders clear precision labels', () => {
  assert.equal(formatTimeScale(0.05, true), '0.000×');
  assert.equal(formatTimeScale(0, false), '0.000×');
  assert.equal(formatTimeScale(0.005, false), '0.005×');
  assert.equal(formatTimeScale(0.02, false), '0.020×');
  assert.equal(formatTimeScale(0.25, false), '0.25×');
  assert.equal(formatTimeScale(1.0, false), '1.0×');
  assert.equal(formatTimeScale(2.0, false), '2.0×');
});

test('formatRecordingTime formats mm:ss with zero padding', () => {
  assert.equal(formatRecordingTime(0), '00:00');
  assert.equal(formatRecordingTime(7.9), '00:07');
  assert.equal(formatRecordingTime(65), '01:05');
});

test('computeShotPhase transitions ready -> muzzle -> flight -> impact -> blood -> settle', () => {
  assert.equal(
    computeShotPhase({
      elapsedSimS: 0,
      hasFired: false,
      hasActiveBullet: false,
      hasHitTarget: false,
      targetAlive: true,
      firstShotAtS: -1,
      firstHitAtS: -1,
    }),
    'ready',
  );
  assert.equal(
    computeShotPhase({
      elapsedSimS: 0.053,
      hasFired: true,
      hasActiveBullet: true,
      hasHitTarget: false,
      targetAlive: true,
      firstShotAtS: 0.05,
      firstHitAtS: -1,
    }),
    'muzzle',
  );
  assert.equal(
    computeShotPhase({
      elapsedSimS: 0.068,
      hasFired: true,
      hasActiveBullet: true,
      hasHitTarget: false,
      targetAlive: true,
      firstShotAtS: 0.05,
      firstHitAtS: -1,
    }),
    'flight',
  );
  assert.equal(
    computeShotPhase({
      elapsedSimS: 0.11,
      hasFired: true,
      hasActiveBullet: false,
      hasHitTarget: true,
      targetAlive: true,
      firstShotAtS: 0.05,
      firstHitAtS: 0.08,
    }),
    'impact',
  );
  assert.equal(
    computeShotPhase({
      elapsedSimS: 0.9,
      hasFired: true,
      hasActiveBullet: false,
      hasHitTarget: true,
      targetAlive: false,
      firstShotAtS: 0.05,
      firstHitAtS: 0.08,
    }),
    'blood',
  );
  assert.equal(
    computeShotPhase({
      elapsedSimS: 3.1,
      hasFired: true,
      hasActiveBullet: false,
      hasHitTarget: true,
      targetAlive: false,
      firstShotAtS: 0.05,
      firstHitAtS: 0.08,
    }),
    'settle',
  );
});

test('computeTimelineProgress clamps smoothly within [0, 1]', () => {
  assert.equal(
    computeTimelineProgress({
      elapsedSimS: 0,
      hasFired: false,
      hasActiveBullet: false,
      hasHitTarget: false,
      targetAlive: true,
      firstShotAtS: -1,
      firstHitAtS: -1,
    }),
    0,
  );
  assert.ok(
    computeTimelineProgress({
      elapsedSimS: 1.5,
      hasFired: true,
      hasActiveBullet: false,
      hasHitTarget: true,
      targetAlive: false,
      firstShotAtS: 0.1,
      firstHitAtS: 0.12,
    }) > 0.3,
  );
  assert.equal(
    computeTimelineProgress({
      elapsedSimS: 99,
      hasFired: true,
      hasActiveBullet: false,
      hasHitTarget: true,
      targetAlive: false,
      firstShotAtS: 0.1,
      firstHitAtS: 0.12,
    }),
    1,
  );
});

test('all shooting samples have valid positive distances, rounds, and aim sequences', () => {
  assert.ok(SHOOTING_SAMPLES.length >= 6);
  for (const s of SHOOTING_SAMPLES) {
    assert.ok(s.distanceM >= 3 && s.distanceM <= 20);
    assert.ok(s.rounds >= 1);
    assert.ok(s.defaultSpeed >= SPEED_MIN && s.defaultSpeed <= SPEED_MAX);
    const step = getSampleAimStep(s, s.rounds + 5);
    assert.ok(step.part.length > 0);
  }
  assert.equal(getSampleById('head-single').aimSequence[0].part, 'head');
});
