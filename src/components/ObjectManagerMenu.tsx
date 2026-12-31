import { Crosshair, Eye, Play, RefreshCw, SlidersHorizontal, User, Video } from 'lucide-react';
import type { FireMode, SimParams, WeaponId } from '../sim/config';
import type { Ch7RecoilConfig, RecoilPresetId } from '../weapon/recoilSystem';
import type { Ch9TargetConfig, ForceAwarenessMode } from '../target/targetLife';
import type { Ch11DeathConfig, DeathProfileId } from '../target/deathProfiles';
import type { Ch12BloodConfig } from '../target/bloodMath';
import type { TestHitZone } from '../target/hitReactions';
import type { ObjectManagerTab } from '../studio/cameraModeLogic';

interface ObjectManagerMenuProps {
  activeTab: ObjectManagerTab;
  onTabChange: (tab: ObjectManagerTab) => void;
  weaponId: WeaponId;
  onWeaponChange: (id: WeaponId) => void;
  params: SimParams;
  fireMode: FireMode;
  ch7Config: Ch7RecoilConfig;
  ch9Config: Ch9TargetConfig;
  ch11Config: Ch11DeathConfig;
  ch12Config: Ch12BloodConfig;
  onParamsChange: (partial: Partial<SimParams>) => void;
  onCaliberPreset: (preset: RecoilPresetId) => void;
  onCh9Change: (partial: Partial<Ch9TargetConfig>) => void;
  onCh11Change: (partial: Partial<Ch11DeathConfig>) => void;
  onCh12Change: (partial: Partial<Ch12BloodConfig>) => void;
  onWeaponPreview: (action: 'bolt' | 'reload') => void;
  glockSlideLocked?: boolean;
  onToggleSlideLock?: () => void;
  onTestHit: (zone: TestHitZone) => void;
  onTestKill: (profile: DeathProfileId) => void;
  onRespawnTarget: () => void;
  onEnterRange: () => void;
  onOpenCameraMode: () => void;
  onOpenDebugLab: () => void;
}

const CALIBER_OPTIONS: Array<{ id: RecoilPresetId; label: string; spec: string }> = [
  { id: 'mp5', label: '9×19mm', spec: '390 m/s' },
  { id: '556', label: '5.56×45', spec: '880 m/s' },
  { id: '762', label: '7.62×51', spec: '820 m/s' },
];

const AWARENESS_OPTIONS: Array<{ id: ForceAwarenessMode; label: string }> = [
  { id: 'auto', label: 'Auto' },
  { id: 'casual', label: 'Casual' },
  { id: 'alert', label: 'Alert' },
  { id: 'threatened', label: 'Tense' },
];

const DEATH_OPTIONS: Array<{ id: DeathProfileId; label: string }> = [
  { id: 'cns', label: 'CNS Drop' },
  { id: 'spinal', label: 'Spinal' },
  { id: 'thoracic', label: 'Thoracic' },
];

const WEAPON_OPTIONS: Array<{ id: WeaponId; label: string; spec: string }> = [
  { id: 'mp5a3', label: 'HK MP5A3', spec: '9×19 · 30 rd' },
  { id: 'glock19', label: 'Glock 19', spec: 'Gen 5 · 15 rd' },
];

export function ObjectManagerMenu({
  activeTab,
  onTabChange,
  weaponId,
  onWeaponChange,
  params,
  fireMode,
  ch7Config,
  ch9Config,
  ch11Config,
  ch12Config,
  onParamsChange,
  onCaliberPreset,
  onCh9Change,
  onCh11Change,
  onCh12Change,
  onWeaponPreview,
  glockSlideLocked = false,
  onToggleSlideLock,
  onTestHit,
  onTestKill,
  onRespawnTarget,
  onEnterRange,
  onOpenCameraMode,
  onOpenDebugLab,
}: ObjectManagerMenuProps) {
  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-5 sm:p-8">
      {/* Left-docked Object Manager leaving the right 65%+ clear for live 3D asset orbit */}
      <aside
        aria-label="Object Manager"
        className="pointer-events-auto flex w-full max-w-[356px] flex-col border border-neutral-300/90 bg-white/95 text-neutral-900 shadow-[0_12px_40px_rgba(15,23,42,0.08)]"
      >
        {/* Title & Quiet Context */}
        <div className="border-b border-neutral-200 px-5 pt-5 pb-4">
          <h1 className="font-display text-4xl font-bold tracking-tight text-neutral-900 leading-none">
            {weaponId === 'glock19' ? 'Glock 19 Gen 5' : 'HK MP5A3'}
          </h1>
          <p className="mt-1.5 text-xs text-neutral-500">
            Object Manager
            <span className="mx-1.5 text-neutral-300" aria-hidden="true">·</span>
            Drag canvas to orbit asset
          </p>
        </div>

        {/* Asset Category Tabs */}
        <div
          role="tablist"
          aria-label="Asset categories"
          className="grid grid-cols-2 border-b border-neutral-200 bg-neutral-50/90"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'weapon'}
            onClick={() => onTabChange('weapon')}
            className={`flex items-center justify-center gap-2 py-2.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'weapon'
                ? 'bg-white text-neutral-900 border-b-2 border-neutral-900'
                : 'text-neutral-500 hover:text-neutral-900 border-b-2 border-transparent'
            }`}
          >
            <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
            Weapon
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'character'}
            onClick={() => onTabChange('character')}
            className={`flex items-center justify-center gap-2 py-2.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'character'
                ? 'bg-white text-neutral-900 border-b-2 border-neutral-900'
                : 'text-neutral-500 hover:text-neutral-900 border-b-2 border-transparent'
            }`}
          >
            <User className="h-3.5 w-3.5" aria-hidden="true" />
            Character
          </button>
        </div>

        {/* Asset Controls */}
        <div className="max-h-[48vh] overflow-y-auto px-5 py-4 space-y-4">
          {activeTab === 'weapon' ? (
            <>
              <div>
                <div className="flex items-baseline justify-between mb-1.5">
                  <span className="text-xs font-medium text-neutral-800">Weapon Platform</span>
                  <span className="font-mono-tech text-[11px] text-neutral-500">
                    {WEAPON_OPTIONS.find((w) => w.id === weaponId)?.spec}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {WEAPON_OPTIONS.map((opt) => {
                    const active = weaponId === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`weapon-select-${opt.id}`}
                        aria-pressed={active}
                        onClick={() => onWeaponChange(opt.id)}
                        className={`py-2 px-2 text-xs font-mono-tech border transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'border-neutral-900 bg-neutral-900 text-white'
                            : 'border-neutral-200 bg-white text-neutral-700 hover:border-neutral-400'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-baseline justify-between mb-1.5">
                  <span className="text-xs font-medium text-neutral-800">Caliber Profile</span>
                  <span className="font-mono-tech text-[11px] text-neutral-500">
                    {CALIBER_OPTIONS.find((c) => c.id === ch7Config.preset)?.spec}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {CALIBER_OPTIONS.map((opt) => {
                    const active = ch7Config.preset === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onCaliberPreset(opt.id)}
                        className={`py-2 px-2 text-xs font-mono-tech border transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'border-neutral-900 bg-neutral-900 text-white'
                            : 'border-neutral-200 bg-white text-neutral-700 hover:border-neutral-400'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-neutral-800 mb-1.5">
                  Fire Selector
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  {(['semi', 'auto'] as FireMode[]).map((fm) => {
                    const active = fireMode === fm;
                    return (
                      <button
                        key={fm}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onParamsChange({ fireMode: fm })}
                        className={`py-2 text-xs font-mono-tech uppercase border transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'border-neutral-900 bg-neutral-900 text-white'
                            : 'border-neutral-200 bg-white text-neutral-700 hover:border-neutral-400'
                        }`}
                      >
                        {fm}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label htmlFor="obj-impulse" className="font-medium text-neutral-800">
                    Bullet Impulse
                  </label>
                  <span className="font-mono-tech text-[11px] text-neutral-600">
                    {params.bulletImpulse.toFixed(1)} N·s
                  </span>
                </div>
                <input
                  id="obj-impulse"
                  type="range"
                  min={4}
                  max={24}
                  step={0.5}
                  value={params.bulletImpulse}
                  onChange={(e) => onParamsChange({ bulletImpulse: Number(e.target.value) })}
                  className="w-full accent-neutral-900 cursor-pointer"
                />
              </div>

              <div className="space-y-1.5 pt-1 border-t border-neutral-100">
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onWeaponPreview('bolt')}
                    className="py-2 text-xs font-medium border border-neutral-200 bg-neutral-50 hover:bg-neutral-100 text-neutral-800 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Cycle Bolt
                  </button>
                  <button
                    type="button"
                    onClick={() => onWeaponPreview('reload')}
                    className="py-2 text-xs font-medium border border-neutral-200 bg-neutral-50 hover:bg-neutral-100 text-neutral-800 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Check Mag
                  </button>
                </div>
                {weaponId === 'glock19' && onToggleSlideLock && (
                  <button
                    type="button"
                    data-testid="glock-slide-lock"
                    aria-pressed={glockSlideLocked}
                    onClick={onToggleSlideLock}
                    className={`w-full py-2 text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                      glockSlideLocked
                        ? 'border-neutral-900 bg-neutral-900 text-white hover:bg-neutral-800'
                        : 'border-neutral-300 bg-white text-neutral-800 hover:bg-neutral-50'
                    }`}
                  >
                    {glockSlideLocked ? 'Release Slide' : 'Lock Open'}
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <div>
                <span className="block text-xs font-medium text-neutral-800 mb-1.5">
                  Stance Awareness
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  {AWARENESS_OPTIONS.map((opt) => {
                    const active = ch9Config.forceAwareness === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onCh9Change({ forceAwareness: opt.id })}
                        className={`py-2 px-2 text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'border-neutral-900 bg-neutral-900 text-white'
                            : 'border-neutral-200 bg-white text-neutral-700 hover:border-neutral-400'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label htmlFor="obj-blood-mist" className="font-medium text-neutral-800">
                    Blood Mist Density
                  </label>
                  <span className="font-mono-tech text-[11px] text-neutral-600">
                    {Math.round(ch12Config.mistDensity * 100)}%
                  </span>
                </div>
                <input
                  id="obj-blood-mist"
                  type="range"
                  min={0.2}
                  max={2.0}
                  step={0.05}
                  value={ch12Config.mistDensity}
                  onChange={(e) => onCh12Change({ mistDensity: Number(e.target.value) })}
                  className="w-full accent-[#b91c1c] cursor-pointer"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label htmlFor="obj-blood-vel" className="font-medium text-neutral-800">
                    Blood Spray Velocity
                  </label>
                  <span className="font-mono-tech text-[11px] text-neutral-600">
                    {Math.round(ch12Config.sprayVelocity * 100)}%
                  </span>
                </div>
                <input
                  id="obj-blood-vel"
                  type="range"
                  min={0.4}
                  max={2.0}
                  step={0.05}
                  value={ch12Config.sprayVelocity}
                  onChange={(e) => onCh12Change({ sprayVelocity: Number(e.target.value) })}
                  className="w-full accent-[#b91c1c] cursor-pointer"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label htmlFor="obj-drop-impulse" className="font-medium text-neutral-800">
                    Fall Impulse Scale
                  </label>
                  <span className="font-mono-tech text-[11px] text-neutral-600">
                    {ch11Config.lethalDropImpulseScale.toFixed(2)}×
                  </span>
                </div>
                <input
                  id="obj-drop-impulse"
                  type="range"
                  min={0.3}
                  max={2.0}
                  step={0.05}
                  value={ch11Config.lethalDropImpulseScale}
                  onChange={(e) =>
                    onCh11Change({ lethalDropImpulseScale: Number(e.target.value) })
                  }
                  className="w-full accent-neutral-900 cursor-pointer"
                />
              </div>

              <div className="space-y-1.5 pt-1 border-t border-neutral-100">
                <div className="text-[11px] font-medium text-neutral-500">Preview Reaction</div>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onTestHit('chest')}
                    className="py-1.5 text-[11px] font-medium border border-neutral-200 bg-neutral-50 hover:bg-neutral-100 text-neutral-800 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Chest Hit
                  </button>
                  <button
                    type="button"
                    onClick={() => onTestHit('kneeL')}
                    className="py-1.5 text-[11px] font-medium border border-neutral-200 bg-neutral-50 hover:bg-neutral-100 text-neutral-800 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Knee Hit
                  </button>
                  <button
                    type="button"
                    onClick={onRespawnTarget}
                    className="flex items-center justify-center gap-1 py-1.5 text-[11px] font-medium border border-neutral-200 bg-neutral-50 hover:bg-neutral-100 text-neutral-800 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw className="h-3 w-3" aria-hidden="true" />
                    Reset
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {DEATH_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onTestKill(opt.id)}
                      className="py-1.5 text-[11px] font-medium border border-neutral-200 bg-white hover:bg-red-50 hover:border-red-300 text-neutral-700 hover:text-[#b91c1c] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Primary Launch Actions */}
        <div className="border-t border-neutral-200 bg-neutral-50/70 p-4 space-y-2">
          <button
            type="button"
            onClick={onOpenCameraMode}
            className="flex w-full items-center justify-center gap-2 bg-[#b91c1c] hover:bg-[#991b1b] py-3 px-4 font-display text-lg font-semibold tracking-wider text-white transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b91c1c]"
          >
            <Video className="h-4 w-4" aria-hidden="true" />
            Camera Mode
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              data-start="true"
              onClick={onEnterRange}
              className="flex items-center justify-center gap-1.5 border border-neutral-900 bg-neutral-900 hover:bg-neutral-800 py-2.5 px-3 text-xs font-medium text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              Enter Range
            </button>
            <button
              type="button"
              onClick={onOpenDebugLab}
              className="flex items-center justify-center gap-1.5 border border-neutral-300 bg-white hover:bg-neutral-100 py-2.5 px-3 text-xs font-medium text-neutral-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              Physics Lab
            </button>
          </div>
        </div>
      </aside>

      {/* Quiet bottom inline hint */}
      <div className="hidden sm:flex items-center justify-between text-xs text-neutral-500">
        <span className="inline-flex items-center gap-1.5">
          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          Drag to orbit · Scroll to zoom · Camera Mode for slow-motion study
        </span>
      </div>
    </div>
  );
}
