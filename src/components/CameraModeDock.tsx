import {
  ArrowLeft,
  Camera,
  ChevronDown,
  ChevronUp,
  CircleDot,
  Crosshair,
  Pause,
  Play,
  RotateCcw,
  Square,
  StepForward,
  Video,
} from 'lucide-react';
import {
  CAMERA_PRESETS,
  SHOOTING_SAMPLES,
  SPEED_PRESETS,
  formatDuration,
  formatRecordingTime,
  formatTimeScale,
  getSampleById,
  sliderToTimeScale,
  timeScaleToSlider,
  type CameraModeOverlayState,
  type CameraModeSnapshot,
  type CameraPresetId,
  type ShootingSampleId,
} from '../studio/cameraModeLogic';
import type { RecordingState } from '../studio/studioRecorder';

interface CameraModeDockProps {
  snapshot: CameraModeSnapshot;
  recording: RecordingState;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onBackToMenu: () => void;
  onEnterRange: () => void;
  onSelectSample: (id: ShootingSampleId) => void;
  onSetSpeed: (scale: number) => void;
  onTogglePause: () => void;
  onStepFrame: () => void;
  onReplay: () => void;
  onFireShot: () => void;
  onSelectCamera: (preset: CameraPresetId) => void;
  onToggleOverlay: (partial: Partial<CameraModeOverlayState>) => void;
  onToggleRecord: () => void;
  onSnapshot: () => void;
}

const PHASE_LABELS: Array<{ id: CameraModeSnapshot['phase']; label: string }> = [
  { id: 'muzzle', label: 'Muzzle' },
  { id: 'flight', label: 'Flight' },
  { id: 'impact', label: 'Impact' },
  { id: 'blood', label: 'Blood & Fall' },
  { id: 'settle', label: 'Settle' },
];

export function CameraModeDock({
  snapshot,
  recording,
  collapsed,
  onToggleCollapsed,
  onBackToMenu,
  onEnterRange,
  onSelectSample,
  onSetSpeed,
  onTogglePause,
  onStepFrame,
  onReplay,
  onFireShot,
  onSelectCamera,
  onToggleOverlay,
  onToggleRecord,
  onSnapshot,
}: CameraModeDockProps) {
  const sample = getSampleById(snapshot.sampleId);
  const sliderVal = timeScaleToSlider(snapshot.timeScale);
  const speedText = formatTimeScale(snapshot.timeScale, snapshot.paused);

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between">
      {/* Minimal Top Bar: Navigation & Live Readout */}
      <div className="flex items-start justify-between gap-4 p-4 sm:p-5">
        <div className="pointer-events-auto flex items-center gap-2 border border-neutral-300 bg-white/95 px-3 py-2 shadow-sm">
          <button
            type="button"
            onClick={onBackToMenu}
            aria-label="Back to Object Manager"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-700 hover:text-neutral-950 transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Objects
          </button>
          <span className="h-3.5 w-px bg-neutral-200" aria-hidden="true" />
          <span className="font-display text-lg font-bold tracking-tight text-neutral-900 leading-none whitespace-nowrap">
            Camera Mode
          </span>
          <span className="hidden sm:inline text-xs text-neutral-500 whitespace-nowrap">
            {sample.label} · {sample.distanceM}m
          </span>
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          {/* Speed & Bullet Readout */}
          <div className="border border-neutral-300 bg-white/95 px-3 py-2 shadow-sm flex items-center gap-3">
            <div className="text-right">
              <div className="font-mono-tech text-sm font-semibold text-neutral-900 leading-none">
                {speedText}
              </div>
              <div className="text-[10px] text-neutral-500 mt-0.5 leading-none">
                Speed
              </div>
            </div>
            <span className="h-5 w-px bg-neutral-200" aria-hidden="true" />
            <div className="text-right hidden sm:block">
              <div className="font-mono-tech text-sm font-medium text-neutral-900 leading-none">
                {snapshot.bulletActive
                  ? `${Math.round(snapshot.bulletSpeedMps)} m/s`
                  : snapshot.lastImpactVelMps > 0
                    ? `${Math.round(snapshot.lastImpactVelMps)} m/s`
                    : 'Ready'}
              </div>
              <div className="text-[10px] text-neutral-500 mt-0.5 leading-none">
                {formatDuration(snapshot.elapsedSimS)}
              </div>
            </div>
          </div>

          {recording.active && (
            <button
              type="button"
              onClick={onToggleRecord}
              className="inline-flex items-center gap-1.5 border border-[#b91c1c] bg-[#b91c1c] px-3 py-2 text-xs font-mono-tech font-medium text-white cursor-pointer whitespace-nowrap"
            >
              <span className="rec-dot-pulse h-2 w-2 rounded-full bg-white" aria-hidden="true" />
              REC {formatRecordingTime(recording.elapsedS)}
            </button>
          )}

          <button
            type="button"
            onClick={onEnterRange}
            className="hidden md:inline-flex items-center border border-neutral-300 bg-white/95 hover:bg-neutral-100 px-3 py-2 text-xs font-medium text-neutral-800 shadow-sm transition-colors cursor-pointer whitespace-nowrap"
          >
            Play Range
          </button>
        </div>
      </div>

      {/* Collapsible Unified Bottom Studio Dock */}
      <div className="flex flex-col items-center px-3 pb-3 sm:px-5 sm:pb-4">
        <button
          type="button"
          onClick={onToggleCollapsed}
          aria-expanded={!collapsed}
          className="pointer-events-auto mb-1 inline-flex items-center gap-1 border border-neutral-300 bg-white/95 hover:bg-neutral-50 px-3 py-1 text-[11px] font-medium text-neutral-700 shadow-sm transition-colors cursor-pointer whitespace-nowrap"
        >
          {collapsed ? (
            <>
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              Show Controls
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              Hide Controls
            </>
          )}
        </button>

        {!collapsed && (
          <section
            aria-label="Camera Mode Controls"
            className="pointer-events-auto w-full max-w-[1060px] border border-neutral-300 bg-white/95 shadow-[0_12px_40px_rgba(15,23,42,0.12)]"
          >
            {/* Shot Timeline Progress Bar */}
            <div className="border-b border-neutral-200 px-4 pt-2.5 pb-2">
              <div className="flex items-center justify-between text-[11px] text-neutral-500 mb-1.5">
                <div className="flex items-center gap-3 overflow-x-auto">
                  {PHASE_LABELS.map((p) => {
                    const active = snapshot.phase === p.id;
                    return (
                      <span
                        key={p.id}
                        className={`whitespace-nowrap ${
                          active ? 'font-semibold text-[#b91c1c]' : 'text-neutral-400'
                        }`}
                      >
                        {p.label}
                      </span>
                    );
                  })}
                </div>
                <span className="font-mono-tech text-[11px] text-neutral-600 whitespace-nowrap shrink-0 ml-2">
                  {snapshot.roundsFired}/{snapshot.roundsTotal} rd ·{' '}
                  {snapshot.targetAlive ? `${snapshot.targetHp} HP` : 'Down'}
                  {snapshot.lastImpactLabel !== '—' && snapshot.lastImpactVelMps > 0
                    ? ` · ${snapshot.lastImpactLabel}`
                    : ''}
                </span>
              </div>
              <div className="h-1 w-full bg-neutral-200 overflow-hidden">
                <div
                  className="h-full bg-[#b91c1c] transition-[width] duration-75"
                  style={{ width: `${Math.round(snapshot.progress * 100)}%` }}
                />
              </div>
            </div>

            {/* Row 1: Shooting Samples + Playback + Record */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 px-4 py-2.5">
              <div className="flex items-center gap-1 overflow-x-auto" role="group" aria-label="Shooting samples">
                {SHOOTING_SAMPLES.map((s) => {
                  const active = snapshot.sampleId === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onSelectSample(s.id)}
                      className={`px-2.5 py-1.5 text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        active
                          ? 'border-neutral-900 bg-neutral-900 text-white'
                          : 'border-neutral-200 bg-neutral-50 text-neutral-700 hover:border-neutral-400 hover:bg-white'
                      }`}
                    >
                      {s.shortLabel}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={onTogglePause}
                  aria-label={snapshot.paused ? 'Play simulation' : 'Pause simulation'}
                  className="inline-flex items-center gap-1 border border-neutral-900 bg-neutral-900 hover:bg-neutral-800 px-2.5 py-1.5 text-xs font-medium text-white cursor-pointer whitespace-nowrap"
                >
                  {snapshot.paused ? (
                    <>
                      <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      Play
                    </>
                  ) : (
                    <>
                      <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                      Pause
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={onStepFrame}
                  aria-label="Step one micro-frame"
                  title="Step Frame (.)"
                  className="inline-flex items-center border border-neutral-300 bg-white hover:bg-neutral-100 p-1.5 text-neutral-800 cursor-pointer"
                >
                  <StepForward className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={onReplay}
                  aria-label="Replay shooting sample"
                  className="inline-flex items-center gap-1 border border-neutral-300 bg-white hover:bg-neutral-100 px-2.5 py-1.5 text-xs font-medium text-neutral-800 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Replay
                </button>
                <button
                  type="button"
                  onClick={onFireShot}
                  aria-label="Fire AI shot now"
                  className="inline-flex items-center gap-1 border border-neutral-300 bg-white hover:bg-neutral-100 px-2.5 py-1.5 text-xs font-medium text-neutral-800 cursor-pointer whitespace-nowrap"
                >
                  <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
                  Fire
                </button>
                <span className="h-4 w-px bg-neutral-200 mx-0.5" aria-hidden="true" />
                <button
                  type="button"
                  onClick={onSnapshot}
                  aria-label="Save PNG snapshot"
                  title="Save PNG Snapshot"
                  className="inline-flex items-center border border-neutral-300 bg-white hover:bg-neutral-100 p-1.5 text-neutral-800 cursor-pointer"
                >
                  <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={onToggleRecord}
                  aria-label={recording.active ? 'Stop recording video' : 'Record WebM video'}
                  className={`inline-flex items-center gap-1 border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    recording.active
                      ? 'border-[#b91c1c] bg-[#b91c1c] text-white'
                      : 'border-neutral-300 bg-white hover:bg-neutral-100 text-[#b91c1c]'
                  }`}
                >
                  {recording.active ? (
                    <>
                      <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                      Stop
                    </>
                  ) : (
                    <>
                      <Video className="h-3.5 w-3.5" aria-hidden="true" />
                      Record
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Row 2: Ultra-Slow Motion Speed Control + Camera Angles + Overlays */}
            <div className="flex flex-wrap xl:flex-nowrap items-center justify-between gap-2 px-4 py-2">
              {/* Logarithmic Ultra-Slow Motion Slider & Quick Stops */}
              <div className="flex items-center gap-1.5 min-w-0 shrink-0">
                <label
                  htmlFor="camera-speed-slider"
                  className="text-[11px] font-medium text-neutral-600 whitespace-nowrap"
                >
                  Speed
                </label>
                <input
                  id="camera-speed-slider"
                  type="range"
                  min={0}
                  max={1000}
                  step={1}
                  value={sliderVal}
                  onChange={(e) => onSetSpeed(sliderToTimeScale(Number(e.target.value)))}
                  className="w-24 sm:w-28 accent-[#b91c1c] cursor-pointer"
                />
                <div className="flex items-center gap-0.5">
                  {SPEED_PRESETS.map((sp) => {
                    const active =
                      !snapshot.paused && Math.abs(snapshot.timeScale - sp.value) / sp.value < 0.08;
                    return (
                      <button
                        key={sp.label}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onSetSpeed(sp.value)}
                        className={`px-1.5 py-1 font-mono-tech text-[10.5px] border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          active
                            ? 'border-[#b91c1c] bg-[#b91c1c] text-white'
                            : 'border-neutral-200 bg-white text-neutral-600 hover:border-neutral-400 hover:text-neutral-900'
                        }`}
                      >
                        {sp.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Camera View Presets & Visual Aids */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-0.5 overflow-x-auto" role="group" aria-label="Camera views">
                  {CAMERA_PRESETS.map((cam) => {
                    const active = snapshot.cameraPreset === cam.id;
                    return (
                      <button
                        key={cam.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onSelectCamera(cam.id)}
                        className={`px-2 py-1 text-[11px] font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          active
                            ? 'border-neutral-900 bg-neutral-900 text-white'
                            : 'border-neutral-200 bg-neutral-50 text-neutral-700 hover:border-neutral-400'
                        }`}
                      >
                        {cam.label}
                      </button>
                    );
                  })}
                </div>

                <span className="h-4 w-px bg-neutral-200 hidden sm:inline-block" aria-hidden="true" />

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-pressed={snapshot.overlays.showTrail}
                    onClick={() => onToggleOverlay({ showTrail: !snapshot.overlays.showTrail })}
                    className={`px-2 py-1 text-[11px] border transition-colors cursor-pointer whitespace-nowrap ${
                      snapshot.overlays.showTrail
                        ? 'border-neutral-900 bg-neutral-100 text-neutral-900 font-medium'
                        : 'border-neutral-200 bg-white text-neutral-500'
                    }`}
                  >
                    Trail
                  </button>
                  <button
                    type="button"
                    aria-pressed={snapshot.overlays.showMarkers}
                    onClick={() => onToggleOverlay({ showMarkers: !snapshot.overlays.showMarkers })}
                    className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] border transition-colors cursor-pointer whitespace-nowrap ${
                      snapshot.overlays.showMarkers
                        ? 'border-neutral-900 bg-neutral-100 text-neutral-900 font-medium'
                        : 'border-neutral-200 bg-white text-neutral-500'
                    }`}
                  >
                    <CircleDot className="h-3 w-3" aria-hidden="true" />
                    Markers
                  </button>
                  <button
                    type="button"
                    aria-pressed={snapshot.overlays.showShooterRig}
                    onClick={() =>
                      onToggleOverlay({ showShooterRig: !snapshot.overlays.showShooterRig })
                    }
                    className={`px-2 py-1 text-[11px] border transition-colors cursor-pointer whitespace-nowrap ${
                      snapshot.overlays.showShooterRig
                        ? 'border-neutral-900 bg-neutral-100 text-neutral-900 font-medium'
                        : 'border-neutral-200 bg-white text-neutral-500'
                    }`}
                  >
                    Gun Rig
                  </button>
                </div>
              </div>
            </div>

            {recording.error && (
              <div className="border-t border-red-200 bg-red-50 px-4 py-1.5 text-[11px] text-red-700">
                {recording.error}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
