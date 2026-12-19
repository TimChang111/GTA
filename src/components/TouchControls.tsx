import { useRef } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Crosshair, Upload } from 'lucide-react';
import type { CameraMode } from '../core/types';
import type { VehicleInput } from '../core/vehicle';
import type { DrivingTelemetry } from '../scene/CityViewport';

interface TouchControlsProps {
  telemetry: DrivingTelemetry;
  cameraMode: CameraMode;
  hideTelemetry?: boolean;
  touchInputRef: React.MutableRefObject<VehicleInput>;
  onFocusCarInGodView: () => void;
  onImportJsonFile: (file: File) => void;
}

export function TouchControls({
  telemetry,
  cameraMode,
  hideTelemetry = false,
  touchInputRef,
  onFocusCarInGodView,
  onImportJsonFile,
}: TouchControlsProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onImportJsonFile(file);
    }
    e.target.value = '';
  };

  const bindHold = (key: keyof VehicleInput) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      touchInputRef.current[key] = true;
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      touchInputRef.current[key] = false;
    },
    onPointerCancel: () => {
      touchInputRef.current[key] = false;
    },
    onLostPointerCapture: () => {
      touchInputRef.current[key] = false;
    },
  });

  return (
    <div className="fixed bottom-0 left-0 right-0 z-20 p-3 md:p-5 pointer-events-none flex items-end justify-between gap-3">
      {/* Bottom-Left: Direct Manual Import Button + Taipei Rush Speedometer / Gear / Drift Status */}
      <div className={`pointer-events-auto flex flex-col gap-2 ${hideTelemetry ? 'invisible' : ''}`}>
        <input
          ref={fileInputRef}
          type="file"
          accept=".geojsonl,.ndjson,.jsonl,.geojson,.json,application/json,application/geo+json,application/x-ndjson"
          onChange={handleFileChange}
          className="hidden"
          data-testid="quick-import-input"
        />

        <div className="flex flex-col items-start gap-1.5">
          {cameraMode === 'god' && (
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onFocusCarInGodView();
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#f8fafc]/95 border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-200 transition-colors shadow-sm cursor-pointer"
            >
              <Crosshair className="w-3.5 h-3.5 text-[#d9532f]" aria-hidden="true" />
              <span>對齊小車位置</span>
            </button>
          )}

          <button
            type="button"
            tabIndex={-1}
            data-testid="quick-import-btn"
            onClick={(e) => {
              e.currentTarget.blur();
              fileInputRef.current?.click();
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#f8fafc]/95 border border-slate-300 hover:border-slate-500 hover:bg-white text-xs font-semibold text-slate-800 transition-colors shadow-sm cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5 text-[#d9532f]" aria-hidden="true" />
            <span>手動匯入大檔 (.geojsonl / .geojson / .json)</span>
          </button>
        </div>

        <div className="bg-[#f8fafc]/95 border border-slate-300/90 rounded-lg px-3 py-2 md:px-3.5 md:py-2.5 shadow-sm min-w-[156px]">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-baseline gap-1.5">
              <span
                data-testid="hud-speed"
                className="text-xl md:text-3xl font-bold text-slate-900 font-telemetry leading-none"
              >
                {telemetry.speedKmh}
              </span>
              <span className="text-xs font-medium text-slate-500">km/h</span>
            </div>

            <div className="flex items-center gap-1.5">
              <span
                data-testid="hud-gear"
                className="px-1.5 py-0.5 rounded bg-slate-900 text-white text-xs font-bold font-telemetry leading-none"
              >
                {telemetry.gear}
              </span>
              {telemetry.drifting && (
                <span
                  data-testid="hud-drift-badge"
                  className="px-1.5 py-0.5 rounded bg-[#f4c542] text-slate-950 text-[10px] font-bold leading-none"
                >
                  DRIFT
                </span>
              )}
              {!telemetry.drifting && telemetry.boosting && (
                <span className="px-1.5 py-0.5 rounded bg-[#d9532f] text-white text-[10px] font-bold leading-none">
                  BOOST
                </span>
              )}
            </div>
          </div>

          <div
            data-testid="hud-coords"
            className="mt-1 text-[11px] text-slate-500 font-telemetry whitespace-nowrap"
          >
            X {telemetry.x}m · Z {telemetry.z}m
          </div>

          <div className="hidden sm:block mt-1 text-[10px] text-slate-500">
            {cameraMode === 'god'
              ? '左鍵拖曳平移 · 右鍵旋轉 · 滾輪縮放 · V 切換視角'
              : 'Space 甩尾 · V 切換視角 · 按住 C 回頭看'}
          </div>
        </div>
      </div>

      {/* Bottom-Right: Ergonomic Mobile/Tablet Controls (左轉 / 右轉 / 油門 / 煞車 / DRIFT) */}
      <div
        role="group"
        aria-label="觸控駕駛與甩尾控制"
        className="pointer-events-auto flex items-end gap-2"
      >
        {/* Left/Right Steering + DRIFT handbrake */}
        <div className="flex flex-col gap-1.5 items-stretch">
          <button
            type="button"
            tabIndex={-1}
            aria-label="手煞車甩尾"
            data-testid="touch-drift-btn"
            {...bindHold('brake')}
            className="h-10 px-3 rounded-lg bg-[#f4c542]/95 active:bg-[#e0b22e] border border-amber-600/40 text-slate-950 text-xs font-extrabold tracking-wide flex items-center justify-center shadow-sm transition-colors cursor-pointer touch-none"
          >
            DRIFT
          </button>
          <div className="flex gap-1.5">
            <button
              type="button"
              tabIndex={-1}
              aria-label="左轉"
              {...bindHold('left')}
              className="w-12 h-12 rounded-lg bg-[#f8fafc]/95 active:bg-slate-900 active:text-white border border-slate-300 text-slate-800 flex items-center justify-center shadow-sm transition-colors cursor-pointer touch-none"
            >
              <ArrowLeft className="w-5 h-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label="右轉"
              {...bindHold('right')}
              className="w-12 h-12 rounded-lg bg-[#f8fafc]/95 active:bg-slate-900 active:text-white border border-slate-300 text-slate-800 flex items-center justify-center shadow-sm transition-colors cursor-pointer touch-none"
            >
              <ArrowRight className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Throttle / Brake pedals */}
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            tabIndex={-1}
            aria-label="油門加速"
            {...bindHold('forward')}
            className="w-13 h-12 rounded-lg bg-[#d9532f] active:bg-[#b83e1f] border border-[#b83e1f] text-white flex flex-col items-center justify-center shadow-sm transition-colors cursor-pointer touch-none"
          >
            <ArrowUp className="w-4 h-4" aria-hidden="true" />
            <span className="text-[9px] font-bold leading-none mt-0.5">油門</span>
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-label="煞車倒車"
            {...bindHold('backward')}
            className="w-13 h-11 rounded-lg bg-[#f8fafc]/95 active:bg-slate-900 active:text-white border border-slate-300 text-slate-800 flex flex-col items-center justify-center shadow-sm transition-colors cursor-pointer touch-none"
          >
            <ArrowDown className="w-4 h-4" aria-hidden="true" />
            <span className="text-[9px] font-bold leading-none mt-0.5">煞車</span>
          </button>
        </div>
      </div>
    </div>
  );
}
