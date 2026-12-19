interface PauseModalProps {
  cityName: string;
  roadName: string;
  roadCount: number;
  buildingCount: number;
  onResume: () => void;
  onRespawn: () => void;
  onReturnTitle: () => void;
}

export function PauseModal({
  cityName,
  roadName,
  roadCount,
  buildingCount,
  onResume,
  onRespawn,
  onReturnTitle,
}: PauseModalProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pause-modal-title"
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-slate-900/45"
    >
      <div className="w-full max-w-sm bg-[#f8fafc] border border-slate-300 rounded-xl shadow-2xl p-6 text-slate-900">
        <h2 id="pause-modal-title" className="text-xl font-bold tracking-tight">
          試駕已暫停
        </h2>
        <p className="mt-1 text-xs text-slate-600">
          {cityName} · 目前路段：{roadName}
        </p>

        <div className="mt-5 grid grid-cols-2 gap-3 py-3 border-y border-slate-200 font-telemetry">
          <div>
            <div className="text-[11px] text-slate-500">已載入道路</div>
            <div className="text-lg font-bold text-slate-900">{roadCount}</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">已載入建築</div>
            <div className="text-lg font-bold text-slate-900">{buildingCount}</div>
          </div>
        </div>

        <div className="mt-5 space-y-2">
          <button
            type="button"
            onClick={onResume}
            className="w-full py-2.5 px-4 rounded-lg bg-[#d9532f] hover:bg-[#c24523] text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            繼續試駕
          </button>
          <button
            type="button"
            onClick={() => {
              onRespawn();
              onResume();
            }}
            className="w-full py-2.5 px-4 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-900 text-sm font-semibold transition-colors cursor-pointer"
          >
            重回中心主幹道
          </button>
          <button
            type="button"
            onClick={onReturnTitle}
            className="w-full py-2 px-4 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-200/60 text-xs font-medium transition-colors cursor-pointer"
          >
            返回標題畫面
          </button>
        </div>
      </div>
    </div>
  );
}
