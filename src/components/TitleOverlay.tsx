import type { CityPreset, DataSourceKind } from '../core/types';

interface TitleOverlayProps {
  activeCity: CityPreset;
  roadCount: number;
  buildingCount: number;
  loading: boolean;
  loadingMessage: string;
  source: DataSourceKind | null;
  onStart: () => void;
}

export function TitleOverlay({
  activeCity,
  roadCount,
  buildingCount,
  loading,
  loadingMessage,
  source,
  onStart,
}: TitleOverlayProps) {
  return (
    <div
      className="fixed inset-0 z-20 flex flex-col justify-between p-6 md:p-12 pointer-events-none"
      style={{
        background:
          'linear-gradient(90deg, rgba(230,236,242,0.92) 0%, rgba(230,236,242,0.72) 34%, rgba(230,236,242,0.08) 68%, rgba(230,236,242,0) 100%)',
      }}
    >
      {/* Top quiet district coordinate label */}
      <div className="flex items-center gap-3 text-xs text-slate-600 font-telemetry">
        <span>{activeCity.name}</span>
        <span aria-hidden="true">·</span>
        <span>
          {activeCity.lat.toFixed(4)}°N, {activeCity.lon.toFixed(4)}°E
        </span>
      </div>

      {/* Main Left-Third Title Lockup */}
      <div className="max-w-md pointer-events-auto">
        {/* Bespoke inline SVG Architectural Road-Grid Emblem */}
        <svg
          width="52"
          height="52"
          viewBox="0 0 52 52"
          fill="none"
          aria-hidden="true"
          className="mb-5"
        >
          <rect x="2" y="2" width="48" height="48" rx="10" fill="#1e293b" />
          <path d="M12 36L24 14L40 36" stroke="#e2e8f0" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M16 29H36" stroke="#f4c542" strokeWidth="2.2" strokeDasharray="3 3" strokeLinecap="round" />
          <circle cx="24" cy="14" r="3.5" fill="#d9532f" />
          <rect x="33" y="13" width="7" height="11" rx="1" fill="#94a3b8" fillOpacity="0.5" />
          <rect x="11" y="15" width="6" height="8" rx="1" fill="#94a3b8" fillOpacity="0.4" />
        </svg>

        <h1 className="text-4xl md:text-5xl font-bold tracking-tight text-slate-900 leading-tight [text-wrap:balance]">
          華夏路網 3D
        </h1>
        <p className="mt-3 text-base text-slate-700 leading-relaxed">
          大陸真實 OpenStreetMap 路網與建築輪廓載入原型。即時投影街道、建築高度與水系，並於中心主幹道展開 3D 試駕驗證。
        </p>

        {/* Quiet live stats / loading line */}
        <div className="mt-5 text-xs text-slate-600 font-telemetry">
          {loading ? (
            <span>{loadingMessage || '正在抓取 OpenStreetMap 路網...'}</span>
          ) : (
            <span>
              已載入道路 {roadCount} 條 · 建築 {buildingCount} 棟
              {source === 'cache' ? ' · 本機快取' : source === 'live' ? ' · Overpass 即時' : ''}
            </span>
          )}
        </div>

        <div className="mt-7 flex items-center gap-3">
          <button
            type="button"
            data-start="true"
            onClick={(e) => {
              e.currentTarget.blur();
              onStart();
            }}
            className="px-7 py-3.5 rounded-lg bg-[#d9532f] hover:bg-[#c24523] active:scale-[0.98] text-white font-semibold text-base shadow-md transition-all cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          >
            開始試駕
          </button>
        </div>
      </div>

      {/* Single flat control hint line */}
      <div className="text-xs text-slate-600">
        WASD / 方向鍵 駕駛 · Space 煞車 · V 切換視角 · R 重回主幹道 · Esc 暫停
      </div>
    </div>
  );
}
