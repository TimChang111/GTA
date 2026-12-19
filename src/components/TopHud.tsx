import { Camera, Compass, Eye, MapPin, Pause, RotateCcw, SlidersHorizontal, Volume2, VolumeX } from 'lucide-react';
import type { CameraMode } from '../core/types';
import type { DrivingTelemetry } from '../scene/CityViewport';

interface TopHudProps {
  cityName: string;
  roadCount: number;
  buildingCount: number;
  telemetry: DrivingTelemetry;
  cameraMode: CameraMode;
  drawerOpen: boolean;
  muted: boolean;
  loading: boolean;
  loadingMessage: string;
  notice: string | null;
  onToggleDrawer: () => void;
  onSetCameraMode: (mode: CameraMode) => void;
  onRespawn: () => void;
  onToggleMute: () => void;
  onPause: () => void;
  onDismissNotice: () => void;
}

export function TopHud({
  cityName,
  roadCount,
  buildingCount,
  telemetry,
  cameraMode,
  drawerOpen,
  muted,
  loading,
  loadingMessage,
  notice,
  onToggleDrawer,
  onSetCameraMode,
  onRespawn,
  onToggleMute,
  onPause,
  onDismissNotice,
}: TopHudProps) {
  return (
    <div className="fixed top-0 left-0 right-0 z-20 p-3 md:p-4 pointer-events-none flex flex-col gap-2">
      {/* Main Top Perimeter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 md:gap-3">
        {/* Left: Drawer Trigger + City Name & Counts */}
        <div className="pointer-events-auto flex items-center gap-2 bg-[#f8fafc]/95 border border-slate-300/90 rounded-lg px-2 py-1.5 md:px-2.5 md:py-2 shadow-sm min-w-0">
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleDrawer();
            }}
            aria-expanded={drawerOpen}
            aria-label="開啟或收合地圖與座標側邊欄"
            className={`flex items-center gap-1.5 px-2 py-1.5 md:px-2.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              drawerOpen
                ? 'bg-slate-900 text-white'
                : 'bg-slate-200/80 text-slate-800 hover:bg-slate-300/80'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">地圖與座標</span>
          </button>

          <div className="min-w-0 pr-0.5">
            <div className="flex items-center gap-1 text-xs md:text-sm font-bold text-slate-900 truncate">
              <MapPin className="w-3.5 h-3.5 text-[#d9532f] shrink-0" aria-hidden="true" />
              <span data-testid="hud-city-name" className="truncate">
                {cityName}
              </span>
            </div>
            <div
              data-testid="hud-counts"
              className="text-[10px] md:text-[11px] text-slate-600 font-telemetry whitespace-nowrap"
            >
              道路 {roadCount.toLocaleString()} · 建築 {buildingCount.toLocaleString()}
              {telemetry.fps ? ` · ${telemetry.fps} FPS` : ''}
            </div>
          </div>
        </div>

        {/* Center: Authentic Mainland Street Nameplate Sign */}
        <div
          className="pointer-events-auto order-3 md:order-2 w-full md:w-auto flex items-center justify-center"
          aria-live="polite"
        >
          <div className="flex items-center gap-2.5 bg-[#1e293b] text-white border border-slate-700 rounded-lg px-3 py-1.5 md:px-4 md:py-2 shadow-md max-w-full">
            <Compass className="w-3.5 h-3.5 md:w-4 md:h-4 text-[#f4c542] shrink-0" aria-hidden="true" />
            <div className="flex items-baseline gap-2 min-w-0">
              <span
                data-testid="hud-road-name"
                className="text-sm md:text-lg font-bold tracking-wide truncate"
              >
                {loading ? '載入路網中...' : telemetry.road.name}
              </span>
              {!loading && (
                <span className="text-[11px] md:text-xs text-slate-300 font-telemetry whitespace-nowrap shrink-0">
                  {telemetry.road.tierLabelZh}
                  {telemetry.road.distance > 0 ? ` · ${telemetry.road.distance}m` : ''}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Right: 3-Mode Camera Switch (V cycles chase → hood → god; hold C look-back) */}
        <div className="pointer-events-auto order-2 md:order-3 flex items-center gap-1 md:gap-1.5">
          <div
            role="group"
            aria-label="視角切換"
            className="flex items-center bg-[#f8fafc]/95 border border-slate-300/90 rounded-lg p-0.5 md:p-1 shadow-sm"
          >
            <button
              type="button"
              tabIndex={-1}
              aria-pressed={cameraMode === 'chase'}
              title="第三人稱追尾 (V 切換 / 按住 C 回頭看)"
              onClick={(e) => {
                e.currentTarget.blur();
                onSetCameraMode('chase');
              }}
              className={`flex items-center gap-1 px-2 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                cameraMode === 'chase'
                  ? 'bg-[#d9532f] text-white'
                  : 'text-slate-700 hover:bg-slate-200/70'
              }`}
            >
              <Camera className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden md:inline">追尾</span>
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-pressed={cameraMode === 'hood'}
              title="第一人稱車頭駕駛視角 (V 切換)"
              onClick={(e) => {
                e.currentTarget.blur();
                onSetCameraMode('hood');
              }}
              className={`flex items-center gap-1 px-2 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                cameraMode === 'hood'
                  ? 'bg-[#d9532f] text-white'
                  : 'text-slate-700 hover:bg-slate-200/70'
              }`}
            >
              <Compass className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden md:inline">車頭</span>
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-pressed={cameraMode === 'god'}
              title="上帝鳥瞰視角 (V 切換)"
              onClick={(e) => {
                e.currentTarget.blur();
                onSetCameraMode('god');
              }}
              className={`flex items-center gap-1 px-2 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                cameraMode === 'god'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-700 hover:bg-slate-200/70'
              }`}
            >
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden md:inline">鳥瞰</span>
            </button>
          </div>

          {/* Utility Square Buttons */}
          <button
            type="button"
            tabIndex={-1}
            aria-label="重置小車回中心主幹道"
            title="重回中心主幹道 (R)"
            onClick={(e) => {
              e.currentTarget.blur();
              onRespawn();
            }}
            className="hidden sm:flex w-9 h-9 items-center justify-center rounded-lg bg-[#f8fafc]/95 border border-slate-300/90 text-slate-700 hover:bg-slate-200 transition-colors shadow-sm cursor-pointer shrink-0"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            tabIndex={-1}
            aria-label={muted ? '開啟音效' : '靜音'}
            title={muted ? '開啟音效 (M)' : '靜音 (M)'}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            className="hidden sm:flex w-9 h-9 items-center justify-center rounded-lg bg-[#f8fafc]/95 border border-slate-300/90 text-slate-700 hover:bg-slate-200 transition-colors shadow-sm cursor-pointer shrink-0"
          >
            {muted ? (
              <VolumeX className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Volume2 className="w-4 h-4" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            tabIndex={-1}
            aria-label="暫停"
            title="暫停 (Esc)"
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            className="w-8 h-8 md:w-9 md:h-9 flex items-center justify-center rounded-lg bg-[#f8fafc]/95 border border-slate-300/90 text-slate-700 hover:bg-slate-200 transition-colors shadow-sm cursor-pointer shrink-0"
          >
            <Pause className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Loading Progress Banner (non-blocking) */}
      {!drawerOpen && loading && (
        <div
          data-testid="hud-loading-status"
          className="self-center pointer-events-auto bg-[#f8fafc]/95 border border-slate-300 rounded-lg px-4 py-1.5 text-xs text-slate-700 shadow-sm max-w-2xl text-center leading-relaxed break-words"
        >
          {loadingMessage || '正在從 Overpass API 載入真實路網與建築...'}
        </div>
      )}

      {/* Subtle Dismissible Notice (e.g. Offline sample fallback diagnostics or import confirmation) */}
      {!drawerOpen && !loading && notice && (
        <div
          data-testid="hud-notice"
          className="self-center pointer-events-auto flex items-start gap-3 bg-[#fffbeb] border border-amber-300 text-amber-950 rounded-lg px-3.5 py-2 text-xs shadow-sm max-w-2xl leading-relaxed"
        >
          <span className="break-words">{notice}</span>
          <button
            type="button"
            onClick={onDismissNotice}
            aria-label="關閉提示"
            className="font-semibold text-amber-800 hover:text-amber-950 whitespace-nowrap shrink-0 cursor-pointer"
          >
            知道了
          </button>
        </div>
      )}
    </div>
  );
}
