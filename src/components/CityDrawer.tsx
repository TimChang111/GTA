import { useRef, useState } from 'react';
import { Check, RefreshCw, Upload, X } from 'lucide-react';
import { CITY_PRESETS } from '../core/cities';
import type { CityPreset, DataSourceKind, LatLon } from '../core/types';

interface CityDrawerProps {
  open: boolean;
  activeCityId: string;
  currentOrigin: LatLon;
  source: DataSourceKind | null;
  endpointUsed?: string;
  loading: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onSelectCity: (preset: CityPreset) => void;
  onLoadCustomCoords: (lat: number, lon: number, label: string) => void;
  onForceRefresh: () => void;
  onImportJsonFile: (file: File) => void;
}

const SOURCE_LABELS: Record<DataSourceKind, string> = {
  live: 'Overpass API 即時抓取',
  cache: 'localStorage 本機快取',
  imported: '手動匯入 Overpass / GeoJSON',
  'offline-sample': '內建真實座標離線備份',
};

export function CityDrawer({
  open,
  activeCityId,
  currentOrigin,
  source,
  endpointUsed,
  loading,
  errorMessage,
  onClose,
  onSelectCity,
  onLoadCustomCoords,
  onForceRefresh,
  onImportJsonFile,
}: CityDrawerProps) {
  const [latInput, setLatInput] = useState(currentOrigin.lat.toFixed(4));
  const [lonInput, setLonInput] = useState(currentOrigin.lon.toFixed(4));
  const [labelInput, setLabelInput] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const handleSubmitCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const latStr = latInput.trim();
    const lonStr = lonInput.trim();
    if (!latStr || !lonStr) {
      setValidationError('請輸入完整的緯度 (Lat) 與經度 (Lon)。');
      return;
    }
    const lat = Number(latStr);
    const lon = Number(lonStr);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      setValidationError('經緯度必須為有效數字。');
      return;
    }
    if (lat < -85 || lat > 85 || lon < -180 || lon > 180) {
      setValidationError('緯度需介於 -85~85，經度需介於 -180~180。');
      return;
    }
    setValidationError(null);
    const customLabel = labelInput.trim() || `自訂區域 (${lat.toFixed(3)}, ${lon.toFixed(3)})`;
    onLoadCustomCoords(lat, lon, customLabel);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onImportJsonFile(file);
    }
    e.target.value = '';
  };

  return (
    <aside
      aria-label="地圖與座標設定"
      className="fixed top-[72px] left-3 bottom-4 z-30 w-[min(336px,calc(100vw-24px))] bg-[#f8fafc] border border-slate-300 rounded-xl shadow-xl flex flex-col overflow-hidden pointer-events-auto"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
        <h2 className="text-sm font-bold text-slate-900">城市切換與座標載入</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="關閉地圖側邊欄"
          className="w-8 h-8 flex items-center justify-center rounded-md text-slate-600 hover:bg-slate-200 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Scrollable body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {/* Error alert */}
        {errorMessage && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 leading-relaxed"
          >
            {errorMessage}
          </div>
        )}

        {/* Section 1: 4 Built-in Mainland Cities */}
        <section>
          <h3 className="text-xs font-semibold text-slate-500 mb-2.5">內建大陸核心區（±0.0045° 約 900m）</h3>
          <div className="space-y-1.5">
            {CITY_PRESETS.map((city) => {
              const isActive = activeCityId === city.id;
              return (
                <button
                  key={city.id}
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setLatInput(city.lat.toFixed(4));
                    setLonInput(city.lon.toFixed(4));
                    setValidationError(null);
                    onSelectCity(city);
                  }}
                  className={`w-full text-left px-3 py-2.5 rounded-lg border transition-colors cursor-pointer disabled:opacity-60 ${
                    isActive
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-900 border-slate-200 hover:border-slate-400 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">{city.name}</span>
                    {isActive && <Check className="w-4 h-4 text-[#f4c542] shrink-0" aria-hidden="true" />}
                  </div>
                  <div
                    className={`mt-0.5 text-[11px] ${
                      isActive ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    {city.subtitle}
                  </div>
                  <div
                    className={`mt-1 text-[11px] font-telemetry ${
                      isActive ? 'text-slate-400' : 'text-slate-400'
                    }`}
                  >
                    {city.lat.toFixed(4)}, {city.lon.toFixed(4)}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <hr className="border-slate-200" />

        {/* Section 2: Custom Lat/Lon Loader */}
        <section>
          <h3 className="text-xs font-semibold text-slate-500 mb-2.5">輸入任意大陸經緯度載入</h3>
          <form onSubmit={handleSubmitCustom} className="space-y-2.5" noValidate>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="custom-lat" className="block text-[11px] font-medium text-slate-700 mb-1">
                  緯度 (Lat)
                </label>
                <input
                  id="custom-lat"
                  type="text"
                  inputMode="decimal"
                  value={latInput}
                  onChange={(e) => setLatInput(e.target.value)}
                  placeholder="例：22.5431"
                  className="w-full px-2.5 py-2 text-xs font-telemetry bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-slate-900"
                />
              </div>
              <div>
                <label htmlFor="custom-lon" className="block text-[11px] font-medium text-slate-700 mb-1">
                  經度 (Lon)
                </label>
                <input
                  id="custom-lon"
                  type="text"
                  inputMode="decimal"
                  value={lonInput}
                  onChange={(e) => setLonInput(e.target.value)}
                  placeholder="例：114.0579"
                  className="w-full px-2.5 py-2 text-xs font-telemetry bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-slate-900"
                />
              </div>
            </div>

            <div>
              <label htmlFor="custom-label" className="block text-[11px] font-medium text-slate-700 mb-1">
                區域名稱（選填）
              </label>
              <input
                id="custom-label"
                type="text"
                value={labelInput}
                onChange={(e) => setLabelInput(e.target.value)}
                placeholder="例：深圳福田中心 / 杭州西湖"
                className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:border-slate-900"
              />
            </div>

            {validationError && (
              <p role="alert" className="text-xs text-red-700">
                {validationError}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2 px-4 rounded-lg bg-[#d9532f] hover:bg-[#c24523] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
            >
              載入自訂座標路網
            </button>
          </form>
        </section>

        <hr className="border-slate-200" />

        {/* Section 3: Offline JSON Import & Cache Management */}
        <section className="space-y-2.5">
          <h3 className="text-xs font-semibold text-slate-500">離線備案與快取管理</h3>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.geojson,application/json,application/geo+json"
            onChange={handleFileChange}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-white border border-slate-300 hover:border-slate-500 text-slate-800 text-xs font-semibold transition-colors cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>手動匯入 Overpass JSON / GeoJSON</span>
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={onForceRefresh}
            className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-slate-200/80 hover:bg-slate-300/80 text-slate-800 text-xs font-medium transition-colors cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>強制重新抓取 API（清除本區快取）</span>
          </button>

          <div className="pt-1 text-[11px] text-slate-500 space-y-1 leading-relaxed">
            <div>
              資料來源：{source ? SOURCE_LABELS[source] : '準備中'}
            </div>
            {endpointUsed && (
              <div className="font-telemetry truncate">
                節點：{endpointUsed.replace(/^https?:\/\//, '').split('/')[0]}
              </div>
            )}
            <div className="font-telemetry">
              原點：{currentOrigin.lat.toFixed(4)}°N, {currentOrigin.lon.toFixed(4)}°E
            </div>
          </div>
        </section>
      </div>
    </aside>
  );
}
