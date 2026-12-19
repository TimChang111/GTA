import { useCallback, useEffect, useRef, useState } from 'react';
import { CityDrawer } from './components/CityDrawer';
import { ImportProgressModal } from './components/ImportProgressModal';
import { PauseModal } from './components/PauseModal';
import { TitleOverlay } from './components/TitleOverlay';
import { TopHud } from './components/TopHud';
import { TouchControls } from './components/TouchControls';
import { deleteCachedCity, listCachedCities } from './core/chunkDb';
import type {
  CachedCityMeta,
  ImportProgressSnapshot,
  ImportWorkerMessage,
  ImportWorkerRequest,
} from './core/chunkTypes';
import { CITY_PRESETS } from './core/cities';
import { clearCityCache, loadCityOverpassData } from './core/overpass';
import {
  formatGeoBoundsZh,
  isLatLonWithinBounds,
  latLonToWorld,
  parseGeoBoundsFromCityName,
} from './core/teleport';
import type {
  CameraMode,
  CityPreset,
  DataSourceKind,
  GamePhase,
  LatLon,
  ParsedCityData,
} from './core/types';
import type { VehicleInput } from './core/vehicle';
import {
  CityViewport,
  type CityViewportHandle,
  type DrivingTelemetry,
} from './scene/CityViewport';

function isTypingInInput(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function shouldAutoStart(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('autostart') === '1';
}

export default function App() {
  const [phase, setPhase] = useState<GamePhase>(() => (shouldAutoStart() ? 'playing' : 'title'));
  const [cameraMode, setCameraMode] = useState<CameraMode>('chase');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [muted, setMuted] = useState(false);

  const [activeCity, setActiveCity] = useState<CityPreset>(CITY_PRESETS[0]);
  const [currentOrigin, setCurrentOrigin] = useState<LatLon>({
    lat: CITY_PRESETS[0].lat,
    lon: CITY_PRESETS[0].lon,
  });
  const [cityData, setCityData] = useState<ParsedCityData | null>(null);
  const [streamedCity, setStreamedCity] = useState<CachedCityMeta | null>(null);
  const [cachedCities, setCachedCities] = useState<CachedCityMeta[]>([]);
  const [dataSource, setDataSource] = useState<DataSourceKind | null>(null);
  const [endpointUsed, setEndpointUsed] = useState<string | undefined>(undefined);

  const [loading, setLoading] = useState(true);
  const [loadingMessage, setLoadingMessage] = useState('正在初始化上海陸家嘴 OSM 路網...');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  const [importProgress, setImportProgress] = useState<ImportProgressSnapshot | null>(null);
  const [importFileName, setImportFileName] = useState('');

  const [telemetry, setTelemetry] = useState<DrivingTelemetry>({
    road: {
      name: '載入路網中...',
      tier: 'primary',
      tierLabelZh: '主幹道',
      distance: 0,
    },
    speedKmh: 0,
    gear: 'N',
    drifting: false,
    boosting: false,
    x: 0,
    z: 0,
    headingDeg: 0,
  });

  const viewportRef = useRef<CityViewportHandle | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const importWorkerRef = useRef<Worker | null>(null);
  const activeImportCityIdRef = useRef<string | null>(null);
  const touchInputRef = useRef<VehicleInput>({
    forward: false,
    backward: false,
    left: false,
    right: false,
    brake: false,
  });

  // Sync game state machine to body dataset
  useEffect(() => {
    document.body.dataset.state = phase;
  }, [phase]);

  const refreshCachedCities = useCallback(async () => {
    const list = await listCachedCities();
    setCachedCities(list);
  }, []);

  useEffect(() => {
    void refreshCachedCities();
  }, [refreshCachedCities]);

  // Ensure any running import worker terminates on unmount
  useEffect(() => {
    return () => {
      importWorkerRef.current?.terminate();
      importWorkerRef.current = null;
    };
  }, []);

  const loadArea = useCallback(
    async (
      lat: number,
      lon: number,
      cityMeta: CityPreset,
      options: { forceRefresh?: boolean } = {},
    ) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setStreamedCity(null);
      setActiveCity(cityMeta);
      setCurrentOrigin({ lat, lon });
      setLoading(true);
      setErrorMessage(null);
      setNotice(null);
      setLoadingMessage(`正在準備載入「${cityMeta.name}」...`);

      try {
        const result = await loadCityOverpassData(lat, lon, {
          forceRefresh: options.forceRefresh,
          signal: controller.signal,
          onProgress: (msg) => setLoadingMessage(msg),
        });

        if (controller.signal.aborted) return;

        setCityData(result.cityData);
        setDataSource(result.source);
        setEndpointUsed(result.endpointUsed);
        setNotice(result.notice ?? null);
        setTelemetry({
          road: {
            name: result.cityData.spawn.roadName,
            tier: 'primary',
            tierLabelZh: result.cityData.spawn.tierLabelZh,
            distance: 0,
          },
          speedKmh: 0,
          gear: 'N',
          drifting: false,
          boosting: false,
          x: Math.round(result.cityData.spawn.x),
          z: Math.round(result.cityData.spawn.z),
          headingDeg: ((Math.round((result.cityData.spawn.heading * 180) / Math.PI) % 360) + 360) % 360,
        });
      } catch (err) {
        if (controller.signal.aborted) return;
        const msg = err instanceof Error ? err.message : '無法載入 OSM 路網資料';
        setErrorMessage(`${msg}。您可稍後重試，或直接串流匯入大檔 (.geojsonl / .geojson / .json)。`);
        setDrawerOpen(true);
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    },
    [],
  );

  // Initial load: Default to Shanghai Lujiazui
  useEffect(() => {
    const initial = CITY_PRESETS[0];
    void loadArea(initial.lat, initial.lon, initial);
    return () => {
      abortRef.current?.abort();
    };
  }, [loadArea]);

  const handleStart = useCallback(() => {
    viewportRef.current?.playUiClick();
    setPhase('playing');
  }, []);

  const handleSelectCity = useCallback(
    (preset: CityPreset) => {
      viewportRef.current?.playUiClick();
      void loadArea(preset.lat, preset.lon, preset);
    },
    [loadArea],
  );

  const handleSelectCachedCity = useCallback((meta: CachedCityMeta) => {
    abortRef.current?.abort();
    setLoading(false);
    setErrorMessage(null);
    setCityData(null);
    setStreamedCity(meta);
    setActiveCity({
      id: meta.id,
      name: meta.name,
      subtitle: meta.subtitle,
      lat: meta.origin.lat,
      lon: meta.origin.lon,
    });
    setCurrentOrigin(meta.origin);
    setDataSource('imported');
    setEndpointUsed(undefined);
    setNotice(
      `已從 IndexedDB 載入「${meta.name}」（道路 ${meta.roadCount.toLocaleString()} · 建築 ${meta.buildingCount.toLocaleString()} · 共 ${meta.chunkCount} 個 400m 區塊，隨車動態串流）`,
    );
    setTelemetry({
      road: {
        name: meta.spawn.roadName,
        tier: 'primary',
        tierLabelZh: meta.spawn.tierLabelZh,
        distance: 0,
      },
      speedKmh: 0,
      gear: 'N',
      drifting: false,
      boosting: false,
      x: Math.round(meta.spawn.x),
      z: Math.round(meta.spawn.z),
      headingDeg: ((Math.round((meta.spawn.heading * 180) / Math.PI) % 360) + 360) % 360,
    });
    setDrawerOpen(false);
    viewportRef.current?.playUiClick();
  }, []);

  const handleDeleteCachedCity = useCallback(
    async (cityId: string) => {
      await deleteCachedCity(cityId);
      await refreshCachedCities();
      if (streamedCity?.id === cityId) {
        const fallback = CITY_PRESETS[0];
        void loadArea(fallback.lat, fallback.lon, fallback);
      }
      viewportRef.current?.playUiClick();
    },
    [loadArea, refreshCachedCities, streamedCity],
  );

  const activeCityBounds = streamedCity ? parseGeoBoundsFromCityName(streamedCity.name) : null;

  const handleTeleportToLatLon = useCallback(
    (lat: number, lon: number, label: string) => {
      viewportRef.current?.playUiClick();
      if (!streamedCity) {
        const preset: CityPreset = {
          id: `tp-api-${lat.toFixed(4)}-${lon.toFixed(4)}`,
          name: label,
          subtitle: '透過 Overpass API 載入區域',
          lat,
          lon,
        };
        setDrawerOpen(false);
        void loadArea(lat, lon, preset);
        return;
      }

      const target = latLonToWorld(lat, lon, streamedCity.origin);
      const outOfRange =
        Boolean(activeCityBounds) && !isLatLonWithinBounds(lat, lon, activeCityBounds!);

      setNotice(
        outOfRange && activeCityBounds
          ? `座標 (${lat.toFixed(3)}, ${lon.toFixed(3)}) 超出目前地圖範圍（${formatGeoBoundsZh(activeCityBounds)}），仍已傳送至對應位置。`
          : `正在傳送至「${label}」並載入附近 400m 區塊...`,
      );
      setDrawerOpen(false);
      viewportRef.current?.teleportToWorld(target.x, target.z, label);
    },
    [activeCityBounds, loadArea, streamedCity],
  );

  const handleTeleportSettled = useCallback((label: string, roadName: string, foundRoad: boolean) => {
    if (foundRoad) {
      setNotice(`已傳送至「${label}」，小車已對齊最近主幹道：${roadName}`);
    } else {
      setNotice(`已傳送至「${label}」（目前區塊附近無可對齊道路資料，可確認座標是否在檔案範圍內）`);
    }
  }, []);

  const handleLoadCustomCoords = useCallback(
    (lat: number, lon: number, label: string) => {
      viewportRef.current?.playUiClick();
      const customPreset: CityPreset = {
        id: `custom-${lat.toFixed(4)}-${lon.toFixed(4)}`,
        name: label,
        subtitle: '自訂經緯度區域',
        lat,
        lon,
      };
      void loadArea(lat, lon, customPreset);
    },
    [loadArea],
  );

  const handleForceRefresh = useCallback(() => {
    viewportRef.current?.playUiClick();
    clearCityCache(currentOrigin.lat, currentOrigin.lon);
    void loadArea(currentOrigin.lat, currentOrigin.lon, activeCity, { forceRefresh: true });
  }, [activeCity, currentOrigin.lat, currentOrigin.lon, loadArea]);

  const handleCancelImport = useCallback(() => {
    importWorkerRef.current?.terminate();
    importWorkerRef.current = null;
    const abortedId = activeImportCityIdRef.current;
    activeImportCityIdRef.current = null;
    if (abortedId) {
      void deleteCachedCity(abortedId).then(() => refreshCachedCities());
    }
    setImportProgress(null);
    setNotice('已取消匯入並清除未完成的暫存切片。');
  }, [refreshCachedCities]);

  /**
   * Streams any size OSM / GeoJSON / GeoJSONSeq file strictly inside a dedicated Web Worker
   * into 400m x 400m IndexedDB chunks — never reads the entire file into RAM or calls file.text().
   */
  const handleImportJsonFile = useCallback(
    (file: File) => {
      importWorkerRef.current?.terminate();
      abortRef.current?.abort();
      setLoading(false);
      setErrorMessage(null);
      setNotice(null);

      const cityId = `idb-city-${Date.now()}`;
      const cleanName = file.name.replace(/\.(geojsonl|ndjson|jsonl|geojson|json)$/i, '') || '匯入城市';
      activeImportCityIdRef.current = cityId;
      setImportFileName(file.name);
      setDrawerOpen(false);
      setImportProgress({
        phase: 'detecting',
        bytesRead: 0,
        totalBytes: file.size || 0,
        roadCount: 0,
        buildingCount: 0,
        waterCount: 0,
        chunkCount: 0,
        nodeCount: 0,
        message: '正在啟動 Web Worker 串流讀取器...',
      });

      const worker = new Worker(new URL('./workers/cityImportWorker.ts', import.meta.url), {
        type: 'module',
      });
      importWorkerRef.current = worker;

      worker.onmessage = (event: MessageEvent<ImportWorkerMessage>) => {
        const msg = event.data;
        if (msg.type === 'progress') {
          setImportProgress(msg.snapshot);
        } else if (msg.type === 'complete') {
          worker.terminate();
          importWorkerRef.current = null;
          activeImportCityIdRef.current = null;
          setImportProgress(null);
          void refreshCachedCities();
          handleSelectCachedCity(msg.meta);
          if (msg.meta.warning) {
            setNotice(
              `${msg.meta.warning} ｜ 已完成匯入「${msg.meta.name}」（道路 ${msg.meta.roadCount.toLocaleString()} · 建築 ${msg.meta.buildingCount.toLocaleString()} · ${msg.meta.chunkCount} 區）`,
            );
          }
        } else if (msg.type === 'error') {
          worker.terminate();
          importWorkerRef.current = null;
          activeImportCityIdRef.current = null;
          setImportProgress(null);
          setErrorMessage(msg.message);
          setNotice(`匯入失敗：${msg.message}`);
        }
      };

      worker.onerror = (err) => {
        worker.terminate();
        importWorkerRef.current = null;
        const abortedId = activeImportCityIdRef.current;
        activeImportCityIdRef.current = null;
        if (abortedId) void deleteCachedCity(abortedId);
        setImportProgress(null);
        const msg = err.message || 'Web Worker 串流匯入發生錯誤';
        setErrorMessage(msg);
        setNotice(`匯入失敗：${msg}`);
      };

      const startReq: ImportWorkerRequest = {
        type: 'start',
        cityId,
        cityName: cleanName,
        file,
      };
      worker.postMessage(startReq);
    },
    [handleSelectCachedCity, refreshCachedCities],
  );

  const handleSetCameraMode = useCallback((mode: CameraMode) => {
    viewportRef.current?.playUiClick();
    setCameraMode(mode);
  }, []);

  const handleRespawn = useCallback(() => {
    viewportRef.current?.playUiClick();
    viewportRef.current?.respawnCar();
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted((m) => !m);
  }, []);

  // Global keyboard shortcuts (Title start, Camera toggle, Respawn, Mute, Pause)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingInInput(e.target)) return;

      if (phase === 'title') {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          handleStart();
        }
        return;
      }

      if (e.code === 'Escape' || e.code === 'KeyP') {
        e.preventDefault();
        setPhase((prev) => (prev === 'playing' ? 'paused' : 'playing'));
        return;
      }

      if (phase === 'playing') {
        if (e.code === 'KeyV') {
          e.preventDefault();
          // V cycles chase → hood → god → chase (C is reserved for hold-to-look-back inside CityViewport)
          setCameraMode((prev) =>
            prev === 'chase' ? 'hood' : prev === 'hood' ? 'god' : 'chase',
          );
        } else if (e.code === 'KeyR') {
          e.preventDefault();
          viewportRef.current?.respawnCar();
        } else if (e.code === 'KeyM') {
          e.preventDefault();
          setMuted((m) => !m);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, handleStart]);

  const roadCount = streamedCity?.roadCount ?? cityData?.stats.roadCount ?? 0;
  const buildingCount = streamedCity?.buildingCount ?? cityData?.stats.buildingCount ?? 0;

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#e6ecf2]">
      {/* Isolated Full-Viewport 3D WebGL Scene */}
      <CityViewport
        ref={viewportRef}
        cityData={cityData}
        streamedCity={streamedCity}
        cameraMode={cameraMode}
        phase={phase}
        muted={muted}
        touchInputRef={touchInputRef}
        onTelemetry={setTelemetry}
        onTeleportSettled={handleTeleportSettled}
        onWebGlError={(msg) => setWebglError(msg || null)}
      />

      {/* Graceful WebGL Error Fallback */}
      {webglError && (
        <div
          role="alert"
          className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-[#e6ecf2]/95"
        >
          <div className="max-w-md bg-white border border-slate-300 rounded-xl p-6 shadow-lg text-center">
            <h2 className="text-lg font-bold text-slate-900">3D 渲染暫時無法使用</h2>
            <p className="mt-2 text-sm text-slate-600">{webglError}</p>
          </div>
        </div>
      )}

      {/* Title Screen Overlay over Live 3D Flyover */}
      {phase === 'title' && (
        <TitleOverlay
          activeCity={activeCity}
          roadCount={roadCount}
          buildingCount={buildingCount}
          loading={loading}
          loadingMessage={loadingMessage}
          source={dataSource}
          onStart={handleStart}
        />
      )}

      {/* Active Driving HUD + Collapsible City Drawer + Touch Controls */}
      {phase !== 'title' && (
        <>
          <TopHud
            cityName={activeCity.name}
            roadCount={roadCount}
            buildingCount={buildingCount}
            telemetry={telemetry}
            cameraMode={cameraMode}
            drawerOpen={drawerOpen}
            muted={muted}
            loading={loading}
            loadingMessage={loadingMessage}
            notice={importProgress ? null : notice}
            onToggleDrawer={() => {
              viewportRef.current?.playUiClick();
              setDrawerOpen((o) => !o);
            }}
            onSetCameraMode={handleSetCameraMode}
            onRespawn={handleRespawn}
            onToggleMute={handleToggleMute}
            onPause={() => setPhase('paused')}
            onDismissNotice={() => setNotice(null)}
          />

          <ImportProgressModal
            snapshot={importProgress}
            fileName={importFileName}
            onCancel={handleCancelImport}
          />

          <CityDrawer
            open={drawerOpen}
            activeCityId={activeCity.id}
            currentOrigin={currentOrigin}
            activeCityBounds={activeCityBounds}
            isStreamedCity={Boolean(streamedCity)}
            source={dataSource}
            endpointUsed={endpointUsed}
            loading={loading}
            importing={Boolean(importProgress)}
            errorMessage={errorMessage}
            cachedCities={cachedCities}
            onClose={() => setDrawerOpen(false)}
            onSelectCity={handleSelectCity}
            onSelectCachedCity={handleSelectCachedCity}
            onDeleteCachedCity={(id) => void handleDeleteCachedCity(id)}
            onTeleportToLatLon={handleTeleportToLatLon}
            onLoadCustomCoords={handleLoadCustomCoords}
            onForceRefresh={handleForceRefresh}
            onImportJsonFile={handleImportJsonFile}
          />

          <TouchControls
            telemetry={telemetry}
            cameraMode={cameraMode}
            hideTelemetry={drawerOpen}
            touchInputRef={touchInputRef}
            onFocusCarInGodView={() => viewportRef.current?.focusCarInGodView()}
            onImportJsonFile={handleImportJsonFile}
          />
        </>
      )}

      {/* Pause Modal */}
      {phase === 'paused' && (
        <PauseModal
          cityName={activeCity.name}
          roadName={telemetry.road.name}
          roadCount={roadCount}
          buildingCount={buildingCount}
          onResume={() => setPhase('playing')}
          onRespawn={handleRespawn}
          onReturnTitle={() => {
            setDrawerOpen(false);
            setPhase('title');
          }}
        />
      )}
    </main>
  );
}
