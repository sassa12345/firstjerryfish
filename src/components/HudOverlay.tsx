import React, { useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  Minus,
  Move,
  Plus,
  RotateCcw,
  Skull,
  SlidersHorizontal,
  Star,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { MAX_ACTIVE_FOOD } from '../aquarium/simulation';
import { computeElapsedDays, exportStateAsJson, sanitizePersistedState } from '../aquarium/storage';
import {
  CREATURE_PALETTES,
  GROWTH_STAGE_LABELS,
  TIME_THEMES,
  resolveTimePeriod,
} from '../aquarium/themes';
import {
  AquariumSettings,
  AutoReloadMinutes,
  CreaturePaletteId,
  DeathCause,
  PersistedCorpseSnapshot,
  PersistedJellyfishSnapshot,
  PersistedState,
  TankExpansion,
  TimeMode,
  WaterTempStatus,
} from '../aquarium/types';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { PWAInstallButton } from './PWAInstallButton';

interface HudOverlayProps {
  persisted: PersistedState;
  hudVisible: boolean;
  drawerOpen: boolean;
  isFullscreen: boolean;
  zoom: number;
  panMode: boolean;
  activeFoodCount: number;
  wakeLockStatus: 'active' | 'inactive' | 'unsupported';
  hudShift: { x: number; y: number };
  pendingCorpseRemoval: PersistedCorpseSnapshot | null;
  pendingKillJellyfish: PersistedJellyfishSnapshot | null;
  inspectedJellyfish: PersistedJellyfishSnapshot | null;
  focusedJellyfish: PersistedJellyfishSnapshot | null;
  serverSyncState: 'connecting' | 'live' | 'offline';
  onToggleHud: () => void;
  onOpenDrawer: () => void;
  onCloseDrawer: () => void;
  onFeed: () => void;
  onFeedTarget: (jellyfishId: number) => void;
  onAdoptJellyfish: () => void;
  onZoomStep: (nextZoom: number) => void;
  onTogglePanMode: () => void;
  onToggleSound: () => void;
  onToggleFullscreen: () => void;
  onUpdateSettings: (patch: Partial<AquariumSettings>) => void;
  onUpdateJellyfish: (
    id: number,
    patch: { name?: string; paletteId?: CreaturePaletteId; isFavorite?: boolean }
  ) => void;
  onInspectJellyfish: (jellyfishId: number | null) => void;
  onFocusJellyfish: (jellyfishId: number | null) => void;
  onImportState: (next: PersistedState) => void;
  onResetTank: () => void;
  onTriggerRestart: () => void;
  onRequestRemoveCorpse: (corpse: PersistedCorpseSnapshot) => void;
  onConfirmRemoveCorpse: (corpseId: number) => void;
  onCancelRemoveCorpse: () => void;
  onRequestKillJellyfish: (jellyfish: PersistedJellyfishSnapshot) => void;
  onConfirmKillJellyfish: (jellyfishId: number) => void;
  onCancelKillJellyfish: () => void;
}

const TIME_MODE_OPTIONS: { id: TimeMode; label: string }[] = [
  { id: 'auto', label: '自動' },
  { id: 'morning', label: '朝' },
  { id: 'noon', label: '昼' },
  { id: 'dusk', label: '夕方' },
  { id: 'night', label: '深夜' },
];

const EXPANSION_OPTIONS: { value: TankExpansion; label: string }[] = [
  { value: 0.75, label: '小さめ (0.75x)' },
  { value: 1, label: '標準 (1.0x)' },
  { value: 1.6, label: '広め (1.6x)' },
  { value: 2.4, label: '大深海 (2.4x)' },
];

const PALETTE_OPTIONS: CreaturePaletteId[] = ['cyan', 'mint', 'lavender', 'gold'];

const AUTO_RELOAD_OPTIONS: { value: AutoReloadMinutes; label: string }[] = [
  { value: 15, label: '15分' },
  { value: 30, label: '30分' },
  { value: 60, label: '60分' },
  { value: 0, label: 'オフ' },
];

function formatDeathCause(cause: DeathCause): string {
  if (cause === 'lifespan') return '寿命';
  if (cause === 'culled') return '見送り';
  if (cause === 'stress') return '過負荷';
  if (cause === 'temperature') return '不適水温';
  return '飢餓';
}

function formatTempStatus(status: WaterTempStatus): {
  label: string;
  glyph: string;
  textClass: string;
} {
  if (status === 'cold') {
    return { label: '低温注意', glyph: '▲', textClass: 'text-sky-300' };
  }
  if (status === 'warm') {
    return { label: '高温注意', glyph: '▲', textClass: 'text-amber-300' };
  }
  return { label: '適温', glyph: '●', textClass: 'text-[#64f5c8]' };
}

function getFullnessStatus(fullness: number): {
  label: string;
  barClass: string;
  textClass: string;
} {
  if (fullness >= 80) {
    return { label: '満腹', barClass: 'bg-[#64f5c8]/85', textClass: 'text-[#64f5c8]' };
  }
  if (fullness >= 45) {
    return { label: '良好', barClass: 'bg-[#38f2ff]/80', textClass: 'text-[#8ceeff]' };
  }
  if (fullness >= 20) {
    return { label: '空腹', barClass: 'bg-amber-300/85', textClass: 'text-amber-200' };
  }
  return { label: '飢餓注意', barClass: 'bg-rose-400/90', textClass: 'text-rose-200' };
}

export const HudOverlay: React.FC<HudOverlayProps> = ({
  persisted,
  hudVisible,
  drawerOpen,
  isFullscreen,
  zoom,
  panMode,
  activeFoodCount,
  wakeLockStatus,
  hudShift,
  pendingCorpseRemoval,
  pendingKillJellyfish,
  inspectedJellyfish,
  focusedJellyfish,
  serverSyncState,
  onToggleHud,
  onOpenDrawer,
  onCloseDrawer,
  onFeed,
  onFeedTarget,
  onAdoptJellyfish,
  onZoomStep,
  onTogglePanMode,
  onToggleSound,
  onToggleFullscreen,
  onUpdateSettings,
  onUpdateJellyfish,
  onInspectJellyfish,
  onFocusJellyfish,
  onImportState,
  onResetTank,
  onTriggerRestart,
  onRequestRemoveCorpse,
  onConfirmRemoveCorpse,
  onCancelRemoveCorpse,
  onRequestKillJellyfish,
  onConfirmKillJellyfish,
  onCancelKillJellyfish,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const isOnline = useOnlineStatus();

  const elapsedDays = computeElapsedDays(persisted.createdAt);
  const favorite =
    persisted.jellyfish.find((j) => j.isFavorite) ?? persisted.jellyfish[0] ?? null;
  const totalCount = persisted.jellyfish.length;
  const babyCount = persisted.jellyfish.filter((j) => j.isBaby).length;

  const resolvedPeriod = resolveTimePeriod(persisted.settings.timeMode);
  const periodLabel = TIME_THEMES[resolvedPeriod].labelJa;
  const env = persisted.environment;
  const tempInfo = formatTempStatus(env.waterTempStatus);
  const zoomPct = Math.round(zoom * 100);
  const isFoodFull = activeFoodCount >= MAX_ACTIVE_FOOD;
  const topLeftCardOpen =
    Boolean(inspectedJellyfish || focusedJellyfish) && !drawerOpen && !pendingKillJellyfish;

  const cycleFocusedJellyfish = (direction: -1 | 1) => {
    if (!focusedJellyfish || persisted.jellyfish.length === 0) return;
    const idx = persisted.jellyfish.findIndex((j) => j.id === focusedJellyfish.id);
    const nextIdx =
      idx === -1
        ? 0
        : (idx + direction + persisted.jellyfish.length) % persisted.jellyfish.length;
    onFocusJellyfish(persisted.jellyfish[nextIdx].id);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const next = sanitizePersistedState(parsed);
      onImportState(next);
      setImportNotice('記録を読み込みました');
    } catch {
      setImportNotice('JSON形式の読み込みに失敗しました');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <>
      {/* Main HUD layer (hidden by default, toggled by bottom-right UI button) */}
      <div
        style={{ transform: `translate3d(${hudShift.x}px, ${hudShift.y}px, 0)` }}
        className={`pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-5 sm:p-7 transition-opacity duration-400 ease-out ${
          hudVisible || drawerOpen ? 'opacity-100' : 'opacity-0'
        }`}
      >
        {/* Top Row */}
        <div className="flex items-start justify-between gap-4">
          {favorite ? (
            <div
              className={`space-y-1.5 text-[#d8ecfa]/85 transition-opacity duration-200 ${
                topLeftCardOpen ? 'opacity-0' : 'opacity-100'
              }`}
            >
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 text-sm">
                <span className="font-semibold tracking-wide text-[#eef8ff]">
                  {favorite.isFavorite ? `★ ${favorite.name}` : favorite.name}
                </span>
                <span aria-hidden="true" className="text-[#7da3c2]/60">
                  ·
                </span>
                <span className="font-mono-aa text-xs text-[#9ec4df] tabular-nums">
                  Day {elapsedDays}
                </span>
                <span aria-hidden="true" className="text-[#7da3c2]/60">
                  ·
                </span>
                <span className="text-xs text-[#9ec4df]">
                  {GROWTH_STAGE_LABELS[favorite.stage]}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#88aecb]">
                <span>満腹</span>
                <div className="w-20 h-1 bg-[#122a42] rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-300 ${
                      favorite.fullness < 20 ? 'bg-amber-400/85' : 'bg-[#64f5c8]/85'
                    }`}
                    style={{ width: `${Math.max(0, Math.min(100, favorite.fullness)).toFixed(1)}%` }}
                  />
                </div>
                <span className="font-mono-aa tabular-nums text-[#b5d7ef]">
                  {favorite.fullness.toFixed(1)}%
                </span>
                <span aria-hidden="true" className="text-[#7da3c2]/60">
                  ·
                </span>
                <span className="font-mono-aa tabular-nums text-[#9ec4df]">
                  全 {totalCount} 匹 (こども {babyCount})
                </span>
                <span aria-hidden="true" className="text-[#7da3c2]/60">
                  ·
                </span>
                <span>{periodLabel}</span>
                <span aria-hidden="true" className="text-[#7da3c2]/60">
                  ·
                </span>
                <span className="font-mono-aa tabular-nums text-[#b5d7ef]">
                  水温 {env.waterTempC.toFixed(1)}°C
                </span>
                <span className={`text-[11px] font-medium ${tempInfo.textClass}`}>
                  {tempInfo.glyph} {tempInfo.label}
                </span>
              </div>

              {env.waterTempStatus !== 'optimal' && (
                <p className={`text-[11px] font-mono-aa tabular-nums ${tempInfo.textClass}`}>
                  ▲ 不適水温（{env.waterTempC.toFixed(1)}°C）— クラゲに負担がかかっています
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-1.5">
              <div
                className={`flex items-center gap-3 text-xs text-[#a5c5df] ${
                  hudVisible || drawerOpen ? 'pointer-events-auto' : 'pointer-events-none'
                }`}
              >
                <span>水槽にクラゲがいません</span>
                <span aria-hidden="true" className="text-[#7da3c2]/60">
                  ·
                </span>
                <span className="font-mono-aa tabular-nums text-[#b5d7ef]">
                  水温 {env.waterTempC.toFixed(1)}°C
                </span>
                <span className={`text-[11px] font-medium ${tempInfo.textClass}`}>
                  {tempInfo.glyph} {tempInfo.label}
                </span>
                <button
                  type="button"
                  onClick={onAdoptJellyfish}
                  className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#0b233b]/85 border border-[#38f2ff]/30 text-[#7ff6ff] hover:bg-[#103052] transition-colors"
                >
                  + 新しいクラゲをお迎え
                </button>
              </div>
              {env.waterTempStatus !== 'optimal' && (
                <p className={`text-[11px] font-mono-aa tabular-nums ${tempInfo.textClass}`}>
                  ▲ 不適水温（{env.waterTempC.toFixed(1)}°C）— クラゲに負担がかかっています
                </p>
              )}
            </div>
          )}

          <p className="hidden md:block text-xs text-[#7fa4c4]/70 tracking-wide text-right">
            クラゲタップで空腹確認 · 水中タップで給餌 · ドラッグで水流
          </p>
        </div>

        {/* Bottom Control Bar */}
        <div
          className={`flex justify-center pr-14 sm:pr-0 transition-transform duration-300 ${
            hudVisible || drawerOpen ? 'translate-y-0' : 'translate-y-2'
          }`}
        >
          <div
            className={`flex items-center gap-1 px-2 py-1.5 rounded-xl bg-[#040e1c]/82 backdrop-blur-md border border-[#38f2ff]/15 shadow-lg shadow-black/40 overflow-x-auto max-w-full ${
              hudVisible || drawerOpen ? 'pointer-events-auto' : 'pointer-events-none'
            }`}
          >
            <button
              type="button"
              onClick={onFeed}
              disabled={isFoodFull}
              className="min-h-[44px] px-3.5 py-2 rounded-lg text-xs font-medium text-[#7ff6ff] hover:bg-[#38f2ff]/12 active:scale-[0.97] disabled:opacity-45 transition-all flex items-center gap-2 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38f2ff]/60"
            >
              <span aria-hidden="true" className="font-mono-aa text-sm leading-none">
                ✦
              </span>
              <span>{isFoodFull ? '散布上限' : '餌をまく'}</span>
              <span className="font-mono-aa text-[11px] tabular-nums text-[#7fa4c4]">
                {activeFoodCount}/{MAX_ACTIVE_FOOD}
              </span>
            </button>

            <div className="w-px h-5 bg-[#38f2ff]/12 shrink-0" aria-hidden="true" />

            {/* Zoom controls */}
            <button
              type="button"
              onClick={() => onZoomStep(Math.max(0.45, zoom - 0.18))}
              className="min-h-[44px] min-w-[40px] px-2 py-2 rounded-lg text-[#c2ddf0] hover:text-white hover:bg-white/8 transition-colors flex items-center justify-center shrink-0"
              aria-label="縮小"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onZoomStep(1.0)}
              className="min-h-[44px] px-2 py-2 rounded-lg font-mono-aa text-xs tabular-nums text-[#a8cce6] hover:text-white hover:bg-white/8 transition-colors whitespace-nowrap shrink-0"
              aria-label="拡大率を100%に戻す"
            >
              {zoomPct}%
            </button>
            <button
              type="button"
              onClick={() => onZoomStep(Math.min(2.4, zoom + 0.18))}
              className="min-h-[44px] min-w-[40px] px-2 py-2 rounded-lg text-[#c2ddf0] hover:text-white hover:bg-white/8 transition-colors flex items-center justify-center shrink-0"
              aria-label="拡大"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={onTogglePanMode}
              className={`min-h-[44px] min-w-[44px] px-2.5 py-2 rounded-lg text-xs font-medium transition-all flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 ${
                panMode
                  ? 'bg-[#38f2ff]/18 text-[#7ff6ff]'
                  : 'text-[#c2ddf0] hover:text-white hover:bg-white/8'
              }`}
              aria-label="視点移動モード切替"
            >
              <Move className="w-4 h-4" />
              <span className="hidden sm:inline">移動</span>
            </button>

            <div className="w-px h-5 bg-[#38f2ff]/12 shrink-0" aria-hidden="true" />

            <button
              type="button"
              onClick={onToggleSound}
              className="min-h-[44px] min-w-[44px] px-2.5 py-2 rounded-lg text-xs font-medium text-[#c2ddf0] hover:text-white hover:bg-white/8 active:scale-[0.97] transition-all flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
              aria-label={persisted.settings.soundEnabled ? '環境音をミュート' : '環境音を再生'}
            >
              {persisted.settings.soundEnabled ? (
                <Volume2 className="w-4 h-4 text-[#64f5c8]" />
              ) : (
                <VolumeX className="w-4 h-4 text-[#7fa4c4]" />
              )}
            </button>

            <button
              type="button"
              onClick={onToggleFullscreen}
              className="min-h-[44px] min-w-[44px] px-2.5 py-2 rounded-lg text-xs font-medium text-[#c2ddf0] hover:text-white hover:bg-white/8 active:scale-[0.97] transition-all flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
              aria-label={isFullscreen ? '全画面を終了' : '全画面表示'}
            >
              {isFullscreen ? (
                <Minimize2 className="w-4 h-4 text-[#7ff6ff]" />
              ) : (
                <Maximize2 className="w-4 h-4 text-[#7fa4c4]" />
              )}
            </button>

            <PWAInstallButton variant="toolbar" />

            <button
              type="button"
              onClick={onOpenDrawer}
              className="min-h-[44px] min-w-[44px] px-3 py-2 rounded-lg text-xs font-medium text-[#c2ddf0] hover:text-white hover:bg-white/8 active:scale-[0.97] transition-all flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
              aria-label="設定と飼育管理を開く"
            >
              <SlidersHorizontal className="w-4 h-4 text-[#7fa4c4]" />
              <span className="hidden sm:inline">設定</span>
            </button>
          </div>
        </div>
      </div>

      {!isOnline && (
        <div
          style={{ transform: `translate3d(${hudShift.x}px, ${hudShift.y}px, 0)` }}
          className="pointer-events-none fixed bottom-5 left-5 sm:bottom-7 sm:left-7 z-20 px-3 py-1.5 rounded-lg bg-[#040e1c]/85 border border-amber-400/25 text-[11px] text-amber-200/90 backdrop-blur-md"
        >
          オフライン — ローカルキャッシュで動作中
        </div>
      )}

      {/* Tapped Jellyfish Hunger Gauge Card (works even when main HUD is hidden) */}
      {inspectedJellyfish && !drawerOpen && !pendingKillJellyfish && (() => {
        const fullnessPct = Math.max(0, Math.min(100, inspectedJellyfish.fullness));
        const vitalityPct = Math.max(0, Math.min(100, Math.round(inspectedJellyfish.vitality)));
        const ageDays = Math.floor(inspectedJellyfish.ageSeconds / 86400);
        const maxDays = Math.round(inspectedJellyfish.maxLifespanDays);
        const status = getFullnessStatus(inspectedJellyfish.fullness);
        const isFocused = focusedJellyfish?.id === inspectedJellyfish.id;
        const pal = CREATURE_PALETTES[inspectedJellyfish.paletteId];

        return (
          <div
            style={{ transform: `translate3d(${hudShift.x}px, ${hudShift.y}px, 0)` }}
            className="fixed top-4 left-4 sm:top-6 sm:left-6 z-30 w-[min(90vw,20.5rem)] rounded-xl bg-[#040e1c]/88 backdrop-blur-md border border-[#38f2ff]/25 shadow-xl shadow-black/50 p-3.5 text-[#dcecf8] space-y-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: pal.primary, boxShadow: `0 0 8px ${pal.glow}` }}
                  />
                  <span className="text-sm font-semibold text-[#eef8ff] truncate">
                    {inspectedJellyfish.isFavorite ? `★ ${inspectedJellyfish.name}` : inspectedJellyfish.name}
                  </span>
                </div>
                <div className="text-[11px] text-[#88aecb] font-mono-aa tabular-nums">
                  {inspectedJellyfish.isBaby ? 'こども' : GROWTH_STAGE_LABELS[inspectedJellyfish.stage]} ·{' '}
                  {ageDays}/{maxDays}日 · 元気 {vitalityPct}%
                </div>
              </div>
              <button
                type="button"
                onClick={() => onInspectJellyfish(null)}
                className="min-h-[36px] min-w-[36px] -mr-1 -mt-1 flex items-center justify-center rounded-lg text-[#7fa4c4] hover:text-white hover:bg-white/8 transition-colors"
                aria-label="個体ゲージを閉じる"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#9dc2de]">空腹ゲージ</span>
                <div className="flex items-center gap-2 font-mono-aa tabular-nums">
                  <span className={status.textClass}>{status.label}</span>
                  <span className="text-[#eef8ff] font-medium">{fullnessPct.toFixed(1)}%</span>
                </div>
              </div>
              <div className="w-full h-2 rounded-full bg-[#0d2238] overflow-hidden border border-white/6">
                <div
                  className={`h-full transition-all duration-300 ${status.barClass}`}
                  style={{ width: `${fullnessPct.toFixed(1)}%` }}
                />
              </div>
              <p className="text-[11px] text-[#7397b5]">
                常時シミュレーション中 · 3日間（72時間）で0%まで減少
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={() => onFocusJellyfish(isFocused ? null : inspectedJellyfish.id)}
                className={`min-h-[40px] px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                  isFocused
                    ? 'bg-[#103052] border-[#38f2ff]/45 text-[#9ef6ff]'
                    : 'bg-[#071629] border-white/10 text-[#cbe3f6] hover:border-[#38f2ff]/35 hover:text-white'
                }`}
              >
                <Crosshair className="w-3.5 h-3.5" />
                <span>{isFocused ? 'フォーカス解除' : 'フォーカス'}</span>
              </button>

              <button
                type="button"
                onClick={() => onFeedTarget(inspectedJellyfish.id)}
                disabled={isFoodFull}
                className="min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-medium bg-[#082238] border border-[#38f2ff]/30 text-[#7ff6ff] hover:bg-[#0d304d] disabled:opacity-40 transition-colors whitespace-nowrap"
              >
                餌
              </button>

              {!inspectedJellyfish.isFavorite && (
                <button
                  type="button"
                  onClick={() => onUpdateJellyfish(inspectedJellyfish.id, { isFavorite: true })}
                  className="min-h-[40px] px-2.5 py-1.5 rounded-lg text-xs bg-[#071629] border border-white/10 text-[#ffe38f] hover:border-[#ffe38f]/40 transition-colors flex items-center gap-1 whitespace-nowrap"
                >
                  <Star className="w-3.5 h-3.5" />
                  <span>お気に入り</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => onRequestKillJellyfish(inspectedJellyfish)}
                className="min-h-[40px] px-2.5 py-1.5 rounded-lg text-xs bg-[#071629] border border-white/8 text-[#91b1cc] hover:border-rose-400/35 hover:text-rose-200 transition-colors flex items-center gap-1 whitespace-nowrap ml-auto"
              >
                <Skull className="w-3.5 h-3.5" />
                <span>見送る</span>
              </button>
            </div>
          </div>
        );
      })()}

      {/* Minimal Focus Camera Control Bar */}
      {focusedJellyfish && !inspectedJellyfish && !drawerOpen && !pendingKillJellyfish && (() => {
        const fullnessPct = Math.max(0, Math.min(100, focusedJellyfish.fullness));
        const status = getFullnessStatus(focusedJellyfish.fullness);
        return (
          <div
            style={{ transform: `translate3d(${hudShift.x}px, ${hudShift.y}px, 0)` }}
            className="fixed top-4 left-4 sm:top-6 sm:left-6 z-30 max-w-[92vw] rounded-xl bg-[#040e1c]/82 backdrop-blur-md border border-[#38f2ff]/22 shadow-lg shadow-black/45 px-2.5 py-1.5 flex items-center gap-2 text-xs text-[#dcecf8]"
          >
            <button
              type="button"
              onClick={() => cycleFocusedJellyfish(-1)}
              className="min-h-[38px] min-w-[36px] flex items-center justify-center rounded-lg text-[#9ec4df] hover:text-white hover:bg-white/8 transition-colors shrink-0"
              aria-label="前のクラゲにフォーカス"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => onInspectJellyfish(focusedJellyfish.id)}
              className="min-h-[38px] px-1.5 flex items-center gap-2.5 rounded-lg hover:bg-white/6 transition-colors min-w-0"
            >
              <span className="font-medium text-[#eef8ff] truncate max-w-[8rem] sm:max-w-[11rem]">
                {focusedJellyfish.name}
              </span>
              <span className="w-12 h-1.5 rounded-full bg-[#0d2238] overflow-hidden shrink-0">
                <span
                  className={`block h-full ${status.barClass}`}
                  style={{ width: `${fullnessPct.toFixed(1)}%` }}
                />
              </span>
              <span className="font-mono-aa tabular-nums text-[11px] text-[#9ec4df] shrink-0">
                {fullnessPct.toFixed(1)}%
              </span>
            </button>

            <button
              type="button"
              onClick={() => cycleFocusedJellyfish(1)}
              className="min-h-[38px] min-w-[36px] flex items-center justify-center rounded-lg text-[#9ec4df] hover:text-white hover:bg-white/8 transition-colors shrink-0"
              aria-label="次のクラゲにフォーカス"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            <div className="w-px h-4 bg-[#38f2ff]/15 shrink-0" aria-hidden="true" />

            <button
              type="button"
              onClick={() => onFocusJellyfish(null)}
              className="min-h-[38px] px-2.5 py-1 rounded-lg text-xs text-[#7ff6ff] hover:bg-[#38f2ff]/12 transition-colors whitespace-nowrap shrink-0"
            >
              フォーカス解除
            </button>
          </div>
        );
      })()}

      {/* Persistent discreet bottom-right UI show/hide toggle button */}
      {!drawerOpen && (
        <button
          type="button"
          onClick={onToggleHud}
          style={{ transform: `translate3d(${hudShift.x}px, ${hudShift.y}px, 0)` }}
          className={`fixed bottom-5 right-5 sm:bottom-7 sm:right-7 z-30 min-h-[44px] min-w-[44px] px-3 py-2 rounded-xl backdrop-blur-md border transition-all flex items-center justify-center gap-1.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38f2ff]/60 ${
            hudVisible
              ? 'bg-[#08192e]/85 border-[#38f2ff]/35 text-[#7ff6ff] opacity-95'
              : 'bg-[#040e1c]/45 border-white/10 text-[#9ec4df]/75 opacity-55 hover:opacity-100 hover:border-[#38f2ff]/30 hover:text-[#eef8ff]'
          }`}
          aria-label={hudVisible ? 'UIを非表示にする' : 'UIを表示する'}
        >
          {hudVisible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          <span className="hidden sm:inline">{hudVisible ? '隠す' : 'UI'}</span>
        </button>
      )}

      {/* Settings & Breeding Roster Drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-30 flex justify-end bg-[#01040b]/55 backdrop-blur-xs"
          onClick={onCloseDrawer}
        >
          <aside
            className="w-full max-w-md h-full bg-[#040c18]/95 border-l border-[#38f2ff]/15 text-[#dcecf8] flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
            aria-label="水槽の設定と飼育記録"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-white/8">
              <h2 className="text-base font-semibold tracking-wide text-[#eef8ff]">
                飼育管理・水槽設定
              </h2>
              <button
                type="button"
                onClick={onCloseDrawer}
                className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-lg text-[#8fb4d1] hover:text-white hover:bg-white/8 transition-colors"
                aria-label="閉じる"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto drawer-scroll px-6 py-5 space-y-6">
              {/* Daily Water Temperature & Environment */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-medium text-[#8ab0ce]">本日の水温・水質環境</h3>
                  <span className={`text-xs font-medium ${tempInfo.textClass}`}>
                    {tempInfo.glyph} {tempInfo.label}
                  </span>
                </div>
                <div className="flex items-baseline justify-between px-3.5 py-2.5 rounded-lg bg-[#071424] border border-white/8">
                  <span className="text-xs text-[#8ab0ce] font-mono-aa tabular-nums">
                    現在の水温（{env.dayKey}）
                  </span>
                  <span className="font-mono-aa text-base font-medium tabular-nums text-[#eef8ff]">
                    {env.waterTempC.toFixed(1)}°C
                  </span>
                </div>
                {env.waterTempStatus !== 'optimal' && (
                  <p className={`text-xs leading-relaxed ${tempInfo.textClass}`}>
                    {env.waterTempStatus === 'cold' ? '低温' : '高温'}
                    の日です。まれに体調を崩す個体が現れることがあります。
                  </p>
                )}
                <p className="text-xs text-[#6f93b0] leading-relaxed">
                  水温は日ごとに確率で変化し、約15%の確率で不適水温になります。外洋からはウミガメなどの来訪者も時折泳いできます。
                </p>
              </section>

              {/* Tank Expansion & Zoom */}
              <section className="space-y-3 pt-2 border-t border-white/8">
                <h3 className="text-xs font-medium text-[#8ab0ce]">水槽の広さ</h3>
                <div className="grid grid-cols-2 gap-2">
                  {EXPANSION_OPTIONS.map((opt) => {
                    const active = persisted.settings.tankExpansion === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => onUpdateSettings({ tankExpansion: opt.value })}
                        className={`min-h-[42px] px-2.5 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-[#0b223a] border-[#38f2ff]/45 text-white'
                            : 'bg-[#071424] border-white/8 text-[#9bbdd9] hover:border-white/20'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                <p className="text-xs text-[#6f93b0] leading-relaxed">
                  水槽のサイズを切り替えると遊泳エリアや生息バランスが変わります。拡大・縮小や視点移動もできます。
                </p>
              </section>

              {/* Favorite Settings */}
              {favorite && (
                <section className="space-y-3 pt-2 border-t border-white/8">
                  <h3 className="text-xs font-medium text-[#8ab0ce]">
                    お気に入り個体 ({favorite.name})
                  </h3>
                  <input
                    type="text"
                    maxLength={24}
                    value={favorite.name}
                    onChange={(e) => onUpdateJellyfish(favorite.id, { name: e.target.value })}
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-lg bg-[#08172b] border border-white/10 text-sm text-[#eef8ff] focus:outline-none focus:border-[#38f2ff]/50"
                  />

                  <div className="grid grid-cols-2 gap-2">
                    {PALETTE_OPTIONS.map((pid) => {
                      const p = CREATURE_PALETTES[pid];
                      const active = favorite.paletteId === pid;
                      return (
                        <button
                          key={pid}
                          type="button"
                          onClick={() => {
                            onUpdateJellyfish(favorite.id, { paletteId: pid });
                            onUpdateSettings({ palette: pid });
                          }}
                          className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-2 border transition-colors ${
                            active
                              ? 'bg-[#0b223a] border-[#38f2ff]/45 text-white'
                              : 'bg-[#071424] border-white/8 text-[#9bbdd9] hover:border-white/20'
                          }`}
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{
                              backgroundColor: p.primary,
                              boxShadow: `0 0 8px ${p.glow}`,
                            }}
                          />
                          <span className="truncate">{p.labelJa}</span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Living Jellyfish Roster */}
              <section className="space-y-3 pt-2 border-t border-white/8">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-medium text-[#8ab0ce]">
                    飼育中のクラゲ ({totalCount}/18)
                  </h3>
                  <button
                    type="button"
                    onClick={onAdoptJellyfish}
                    disabled={totalCount >= 18}
                    className="min-h-[36px] px-3 py-1 rounded-lg bg-[#092038] border border-[#38f2ff]/30 text-xs text-[#7ff6ff] hover:bg-[#0e2d4d] disabled:opacity-40 transition-colors"
                  >
                    + お迎え
                  </button>
                </div>

                <div className="space-y-2 max-h-56 overflow-y-auto drawer-scroll pr-1">
                  {persisted.jellyfish.map((j) => {
                    const pal = CREATURE_PALETTES[j.paletteId];
                    const roleText = j.isFavorite
                      ? 'お気に入り'
                      : j.isBaby
                      ? 'こども · mob'
                      : 'mob';
                    const ageDays = Math.floor(j.ageSeconds / 86400);
                    return (
                      <div
                        key={j.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#071322] border border-white/6 text-xs"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: pal.primary }}
                            />
                            <span className="font-medium text-[#eef8ff] truncate">{j.name}</span>
                            <span className="text-[#7397b5] shrink-0">{roleText}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[#88aecb] font-mono-aa tabular-nums">
                            <span>満腹 {j.fullness.toFixed(1)}%</span>
                            <span>元気 {Math.round(j.vitality)}%</span>
                            <span>{GROWTH_STAGE_LABELS[j.stage].split(' ')[0]}</span>
                            <span>
                              {ageDays}/{Math.round(j.maxLifespanDays)}日
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              const nextId = focusedJellyfish?.id === j.id ? null : j.id;
                              onFocusJellyfish(nextId);
                              if (nextId !== null) onCloseDrawer();
                            }}
                            className={`min-h-[34px] min-w-[34px] flex items-center justify-center rounded-md transition-colors ${
                              focusedJellyfish?.id === j.id
                                ? 'text-[#7ff6ff] bg-[#38f2ff]/12'
                                : 'text-[#5b7e99] hover:text-[#9ef6ff]'
                            }`}
                            aria-label={`${j.name}にカメラをフォーカス`}
                          >
                            <Crosshair className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onUpdateJellyfish(j.id, { isFavorite: true })}
                            className={`min-h-[34px] min-w-[34px] flex items-center justify-center rounded-md transition-colors ${
                              j.isFavorite
                                ? 'text-[#ffe38f]'
                                : 'text-[#5b7e99] hover:text-[#b5d7ef]'
                            }`}
                            aria-label={`${j.name}をお気に入りにする`}
                          >
                            <Star
                              className="w-4 h-4"
                              fill={j.isFavorite ? 'currentColor' : 'none'}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => onRequestKillJellyfish(j)}
                            className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-md text-[#6b869e] hover:text-rose-300 hover:bg-rose-500/10 transition-colors"
                            aria-label={`${j.name}の命を絶つ`}
                          >
                            <Skull className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  {persisted.jellyfish.length === 0 && (
                    <p className="text-xs text-[#7397b5] py-2">
                      現在クラゲがいません。「+ お迎え」から新しく育て始められます。
                    </p>
                  )}
                </div>

                {persisted.corpses.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-white/6">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-[#7fa3c0]">
                        海底の亡骸 ({persisted.corpses.length})
                      </span>
                      <span className="text-[11px] text-[#5e7f9c]">
                        任意で撤去できます
                      </span>
                    </div>
                    <div className="space-y-1.5 max-h-36 overflow-y-auto drawer-scroll pr-1">
                      {persisted.corpses.map((c) => (
                        <div
                          key={`${c.id}-${c.diedAt}`}
                          className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[#06101d] border border-white/5 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="text-[#b8cfe3] truncate">{c.name}</div>
                            <div className="text-[11px] text-[#6d8da8] font-mono-aa tabular-nums">
                              {c.ageDays}日 · {formatDeathCause(c.cause)}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onRequestRemoveCorpse(c)}
                            className="min-h-[34px] px-2.5 py-1 rounded-md border border-white/8 hover:border-rose-400/35 text-[11px] text-[#9ab7cf] hover:text-rose-200 flex items-center gap-1 transition-colors shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>撤去</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between text-xs text-[#7397b5] font-mono-aa tabular-nums pt-1">
                  <span>誕生 {persisted.totalBornCount}</span>
                  <span>旅立ち {persisted.totalDiedCount}</span>
                  <span>給餌 {persisted.totalFedCount}</span>
                </div>
              </section>

              {/* Time of Day Mode */}
              <section className="space-y-2.5 pt-2 border-t border-white/8">
                <h3 className="text-xs font-medium text-[#8ab0ce]">時間帯の色調</h3>
                <div className="grid grid-cols-5 gap-1 p-1 rounded-lg bg-[#071424] border border-white/8">
                  {TIME_MODE_OPTIONS.map((opt) => {
                    const active = persisted.settings.timeMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onUpdateSettings({ timeMode: opt.id })}
                        className={`min-h-[40px] px-1.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-[#12304f] text-[#eef8ff]'
                            : 'text-[#84a8c7] hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Always-On Tablet Features */}
              <section className="space-y-3 pt-2 border-t border-white/8">
                <h3 className="text-xs font-medium text-[#8ab0ce]">常時表示対策</h3>

                <label className="flex items-center justify-between gap-3 min-h-[42px] cursor-pointer">
                  <div>
                    <div className="text-sm text-[#dcecf8]">画面スリープ防止</div>
                    <div className="text-xs text-[#7397b5]">
                      {wakeLockStatus === 'unsupported'
                        ? 'この環境では非対応です'
                        : wakeLockStatus === 'active'
                        ? 'Wake Lock 有効中'
                        : '待機中'}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={persisted.settings.wakeLockEnabled}
                    onChange={(e) => onUpdateSettings({ wakeLockEnabled: e.target.checked })}
                    className="w-5 h-5 accent-[#38f2ff] rounded cursor-pointer"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 min-h-[42px] cursor-pointer">
                  <div>
                    <div className="text-sm text-[#dcecf8]">焼き付き防止シフト</div>
                    <div className="text-xs text-[#7397b5]">
                      画面全体を数ピクセルずつ緩やかに移動
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={persisted.settings.burnInShiftEnabled}
                    onChange={(e) => onUpdateSettings({ burnInShiftEnabled: e.target.checked })}
                    className="w-5 h-5 accent-[#38f2ff] rounded cursor-pointer"
                  />
                </label>

                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm text-[#dcecf8]">定期自動リフレッシュ</span>
                    <button
                      type="button"
                      onClick={onTriggerRestart}
                      className="text-[11px] text-[#7ff6ff] hover:text-white transition-colors whitespace-nowrap"
                    >
                      今すぐ再読み込み
                    </button>
                  </div>
                  <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-[#071424] border border-white/8">
                    {AUTO_RELOAD_OPTIONS.map((opt) => {
                      const active = persisted.settings.autoReloadMinutes === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => onUpdateSettings({ autoReloadMinutes: opt.value })}
                          className={`min-h-[38px] px-1.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-[#12304f] text-[#eef8ff]'
                              : 'text-[#84a8c7] hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-[#7397b5] leading-relaxed">
                    長時間放置によるブラウザ落ちを防ぐため、設定間隔ごとにメモリを解放して自動で再読み込みします（操作中は自動延期）。
                  </p>
                </div>
              </section>

              <PWAInstallButton variant="drawer" />

              {/* Server Sync, JSON Backup & Reset */}
              <section className="space-y-3 pt-2 border-t border-white/8">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-medium text-[#8ab0ce]">データ保存・引き継ぎ</h3>
                  <span className="text-[11px] text-[#7fa3c0]">
                    {serverSyncState === 'live'
                      ? 'サーバー連続シミュレーション稼働中'
                      : serverSyncState === 'connecting'
                      ? 'サーバー接続中...'
                      : 'オフライン一時モード'}
                  </span>
                </div>
                <p className="text-[11px] text-[#6d91ad] leading-relaxed">
                  自宅PC常時起動: npm run build && npm start（環境変数不要）
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => exportStateAsJson(persisted)}
                    className="min-h-[44px] px-3 py-2 rounded-lg bg-[#071424] border border-white/10 hover:border-[#38f2ff]/40 text-xs font-medium text-[#dcecf8] flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <Download className="w-4 h-4 text-[#7ff6ff]" />
                    <span>JSON書き出し</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-[44px] px-3 py-2 rounded-lg bg-[#071424] border border-white/10 hover:border-[#38f2ff]/40 text-xs font-medium text-[#dcecf8] flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <Upload className="w-4 h-4 text-[#64f5c8]" />
                    <span>JSON読み込み</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/json,.json"
                    onChange={handleImportFile}
                    className="hidden"
                  />
                </div>

                {importNotice && (
                  <p className="text-xs text-[#7ff6ff] pt-0.5">{importNotice}</p>
                )}

                <div className="pt-2">
                  {!confirmReset ? (
                    <button
                      type="button"
                      onClick={() => setConfirmReset(true)}
                      className="min-h-[44px] w-full px-3 py-2 rounded-lg border border-white/8 hover:border-rose-400/35 text-xs text-[#91b1cc] hover:text-rose-200 flex items-center justify-center gap-2 transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>水槽を初期状態に戻す</span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onResetTank();
                          setConfirmReset(false);
                          setImportNotice('水槽を初期化しました');
                        }}
                        className="min-h-[44px] flex-1 px-3 py-2 rounded-lg bg-rose-500/20 border border-rose-400/40 text-xs font-medium text-rose-100 hover:bg-rose-500/30 transition-colors"
                      >
                        本当に初期化する
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmReset(false)}
                        className="min-h-[44px] px-4 py-2 rounded-lg bg-[#071424] border border-white/10 text-xs text-[#b5d3eb] hover:text-white transition-colors"
                      >
                        キャンセル
                      </button>
                    </div>
                  )}
                </div>
              </section>
            </div>
          </aside>
        </div>
      )}

      {/* Living Jellyfish Kill / Euthanize Confirmation Modal */}
      {pendingKillJellyfish && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-[#01040b]/65 backdrop-blur-xs"
          onClick={onCancelKillJellyfish}
        >
          <div
            className="w-full max-w-sm rounded-xl bg-[#05101f]/95 border border-rose-400/25 p-5 text-[#dcecf8] shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="クラゲの見送り確認"
          >
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-[#eef8ff]">
                {pendingKillJellyfish.name} の命を絶つ
              </h3>
              <p className="text-xs text-[#89adc9] font-mono-aa tabular-nums">
                {GROWTH_STAGE_LABELS[pendingKillJellyfish.stage]} · 生存{' '}
                {Math.floor(pendingKillJellyfish.ageSeconds / 86400)}/
                {Math.round(pendingKillJellyfish.maxLifespanDays)}日 · 満腹{' '}
                {Math.round(pendingKillJellyfish.fullness)}%
              </p>
            </div>
            <p className="text-xs text-[#a3c2db] leading-relaxed">
              このクラゲの命を終わらせますか？亡骸はゆっくり海底へ沈みます。
            </p>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => onConfirmKillJellyfish(pendingKillJellyfish.id)}
                className="min-h-[42px] flex-1 px-3 py-2 rounded-lg bg-rose-500/20 border border-rose-400/40 text-xs font-medium text-rose-100 hover:bg-rose-500/30 transition-colors"
              >
                命を絶つ
              </button>
              <button
                type="button"
                onClick={onCancelKillJellyfish}
                className="min-h-[42px] flex-1 px-3 py-2 rounded-lg bg-[#071424] border border-white/10 text-xs text-[#b5d3eb] hover:text-white transition-colors"
              >
                やめる
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Optional Corpse Removal Confirmation Modal */}
      {pendingCorpseRemoval && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-[#01040b]/65 backdrop-blur-xs"
          onClick={onCancelRemoveCorpse}
        >
          <div
            className="w-full max-w-sm rounded-xl bg-[#05101f]/95 border border-[#38f2ff]/20 p-5 text-[#dcecf8] shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="海底の亡骸の確認"
          >
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-[#eef8ff]">
                {pendingCorpseRemoval.name} の亡骸
              </h3>
              <p className="text-xs text-[#89adc9] font-mono-aa tabular-nums">
                生存 {pendingCorpseRemoval.ageDays}日 · {formatDeathCause(pendingCorpseRemoval.cause)}
              </p>
            </div>
            <p className="text-xs text-[#a3c2db] leading-relaxed">
              海底からそっと撤去しますか？撤去せずそのまま残しておくこともできます。
            </p>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => onConfirmRemoveCorpse(pendingCorpseRemoval.id)}
                className="min-h-[42px] flex-1 px-3 py-2 rounded-lg bg-[#0d2842] border border-[#38f2ff]/35 text-xs font-medium text-[#9cf4ff] hover:bg-[#133557] transition-colors"
              >
                撤去する
              </button>
              <button
                type="button"
                onClick={onCancelRemoveCorpse}
                className="min-h-[42px] flex-1 px-3 py-2 rounded-lg bg-[#071424] border border-white/10 text-xs text-[#b5d3eb] hover:text-white transition-colors"
              >
                そのまま残す
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
