import { AlertTriangle, Loader2, X } from 'lucide-react';
import type { ImportProgressSnapshot } from '../core/chunkTypes';

interface ImportProgressModalProps {
  snapshot: ImportProgressSnapshot | null;
  fileName: string;
  onCancel: () => void;
}

const FORMAT_LABELS: Record<string, string> = {
  geojsonl: 'GeoJSONSeq (.geojsonl / .ndjson)',
  geojson: 'GeoJSON FeatureCollection',
  overpass: 'Overpass JSON',
};

function formatMb(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(2);
}

export function ImportProgressModal({
  snapshot,
  fileName,
  onCancel,
}: ImportProgressModalProps) {
  if (!snapshot) return null;

  const pct =
    snapshot.totalBytes > 0
      ? Math.min(100, Math.round((snapshot.bytesRead / snapshot.totalBytes) * 100))
      : 0;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="import-progress-modal"
      className="fixed top-[72px] left-1/2 -translate-x-1/2 z-40 w-[min(460px,calc(100vw-24px))] bg-[#f8fafc] border border-slate-300 rounded-xl shadow-xl p-4 pointer-events-auto"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Loader2 className="w-4 h-4 text-[#d9532f] animate-spin shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900 truncate">
              正在串流匯入：{fileName}
            </div>
            <div className="text-[11px] text-slate-500">
              {snapshot.format ? FORMAT_LABELS[snapshot.format] ?? snapshot.format : '偵測格式中...'}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label="取消匯入"
          className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-slate-600 hover:bg-slate-200 transition-colors cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
          <span>取消</span>
        </button>
      </div>

      {/* Progress Bar */}
      <div className="mt-3">
        <div className="flex items-center justify-between text-[11px] font-telemetry text-slate-600 mb-1">
          <span>
            {formatMb(snapshot.bytesRead)} MB / {formatMb(snapshot.totalBytes)} MB
          </span>
          <span className="font-semibold text-slate-900">{pct}%</span>
        </div>
        <div className="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
          <div
            className="h-full bg-[#d9532f] transition-[width] duration-150 ease-out"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      {/* Live Streaming Counters */}
      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
        <div className="bg-white border border-slate-200 rounded-lg py-1.5 px-2">
          <div className="text-[10px] text-slate-500">已切分道路</div>
          <div data-testid="import-road-count" className="text-sm font-bold text-slate-900 font-telemetry">
            {snapshot.roadCount.toLocaleString()}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg py-1.5 px-2">
          <div className="text-[10px] text-slate-500">已切分建築</div>
          <div data-testid="import-building-count" className="text-sm font-bold text-slate-900 font-telemetry">
            {snapshot.buildingCount.toLocaleString()}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg py-1.5 px-2">
          <div className="text-[10px] text-slate-500">IndexedDB 區塊</div>
          <div data-testid="import-chunk-count" className="text-sm font-bold text-slate-900 font-telemetry">
            {snapshot.chunkCount.toLocaleString()}
          </div>
        </div>
      </div>

      <div className="mt-2.5 text-[11px] text-slate-600 truncate">{snapshot.message}</div>

      {snapshot.warning && (
        <div
          data-testid="import-warning"
          className="mt-2.5 flex items-start gap-2 p-2.5 rounded-lg bg-amber-50 border border-amber-300 text-[11px] text-amber-950 leading-relaxed"
        >
          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{snapshot.warning}</span>
        </div>
      )}
    </div>
  );
}
