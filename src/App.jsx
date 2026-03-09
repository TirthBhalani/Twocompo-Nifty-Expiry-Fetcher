import { useState, useEffect, useRef, useCallback } from "react";
import { createChart, AreaSeries } from "lightweight-charts";
import { TrendingUp, RefreshCw, Wifi } from "lucide-react";

const WORKER_URL = import.meta.env.VITE_WORKER_URL || "https://your-worker.workers.dev";
const SYMBOLS = ["NIFTY", "BANKNIFTY"];
const POLL_INTERVAL = 30000;

function formatOI(value) {
  if (value === null || value === undefined) return "—";
  const abs = Math.abs(value);
  const sign = value >= 0 ? "+" : "-";
  return sign + abs.toLocaleString("en-IN");
}

function Spinner() {
  return (
    <div className="flex flex-col items-center justify-center gap-3 h-full">
      <div className="relative w-12 h-12">
        <div className="absolute inset-0 rounded-full border-2 border-indigo-500/20"></div>
        <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-indigo-400 animate-spin"></div>
      </div>
      <p className="text-slate-400 text-sm font-mono tracking-widest uppercase">Loading</p>
    </div>
  );
}

export default function App() {
  const [symbol, setSymbol] = useState("NIFTY");
  const [expiries, setExpiries] = useState([]);
  const [expiry, setExpiry] = useState("");
  const [latestNetOI, setLatestNetOI] = useState(null);
  const [loading, setLoading] = useState(true);
  const [expiriesLoading, setExpiriesLoading] = useState(true);
  const [isLive, setIsLive] = useState(false);

  const chartContainerRef = useRef(null);
  const chartRef = useRef(null);
  const seriesRef = useRef(null);
  const pollTimerRef = useRef(null);
  const resizeObserverRef = useRef(null);

  // ─── Fetch expiries ───────────────────────────────────────────────────────
  useEffect(() => {
    setExpiriesLoading(true);
    setExpiry("");
    setExpiries([]);

    fetch(`${WORKER_URL}/?symbol=${symbol}`)
      .then((r) => r.json())
      .then((data) => {
        setExpiries(data);
        if (data.length > 0) setExpiry(data[0]);
      })
      .catch(console.error)
      .finally(() => setExpiriesLoading(false));
  }, [symbol]);

  // ─── Fetch OI data ────────────────────────────────────────────────────────
  const fetchOIData = useCallback(() => {
    if (!expiry) return;

    fetch(`${WORKER_URL}/?symbol=${symbol}&expiry=${encodeURIComponent(expiry)}`)
      .then((r) => r.json())
      .then(({ data }) => {
        if (!data || !data.length) return;

        const mapped = data.map(({ ts, ce_oi, pe_oi }) => ({
          time: Math.floor(new Date(ts).getTime() / 1000),
          value: ce_oi - pe_oi,
        }));

        // Deduplicate & sort by time
        const seen = new Map();
        mapped.forEach((p) => seen.set(p.time, p));
        const sorted = [...seen.values()].sort((a, b) => a.time - b.time);

        if (seriesRef.current) {
          seriesRef.current.setData(sorted);
        }

        setLatestNetOI(sorted[sorted.length - 1]?.value ?? null);
        setIsLive(true);
        setLoading(false);
      })
      .catch((err) => {
        console.error(err);
        setLoading(false);
      });
  }, [symbol, expiry]);

  // Trigger fetch + polling when expiry changes
  useEffect(() => {
    if (!expiry) return;

    setLoading(true);
    clearInterval(pollTimerRef.current);

    fetchOIData();
    pollTimerRef.current = setInterval(fetchOIData, POLL_INTERVAL);

    return () => clearInterval(pollTimerRef.current);
  }, [expiry, fetchOIData]);

  // ─── Chart initialization ─────────────────────────────────────────────────
  useEffect(() => {
    if (!chartContainerRef.current) return;

    const chart = createChart(chartContainerRef.current, {
      layout: {
        background: { color: "transparent" },
        textColor: "#94a3b8",
        fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
        fontSize: 11,
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: "rgba(148, 163, 184, 0.06)", style: 0 },
      },
      crosshair: {
        mode: 1,
        vertLine: {
          color: "#6366f1",
          width: 1,
          style: 3,
          labelBackgroundColor: "#4f46e5",
        },
        horzLine: {
          color: "#6366f1",
          width: 1,
          style: 3,
          labelBackgroundColor: "#4f46e5",
        },
      },
      timeScale: {
        borderColor: "rgba(148, 163, 184, 0.1)",
        timeVisible: true,
        secondsVisible: false,
        fixLeftEdge: true,
        fixRightEdge: true,
        tickMarkFormatter: (time) => {
          const d = new Date(time * 1000);
          return d.toLocaleTimeString("en-IN", {
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
            timeZone: "Asia/Kolkata",
          });
        },
      },
      rightPriceScale: {
        borderColor: "rgba(148, 163, 184, 0.1)",
        scaleMargins: { top: 0.15, bottom: 0.15 },
      },
      handleScroll: {
        horzTouchDrag: true,
        vertTouchDrag: false,
        mouseWheel: true,
        pressedMouseMove: true,
      },
      handleScale: {
        pinch: true,
        mouseWheel: true,
        axisPressedMouseMove: { time: true, price: false },
      },
      width: chartContainerRef.current.clientWidth,
      height: chartContainerRef.current.clientHeight,
    });

    const series = chart.addSeries(AreaSeries, {
      lineColor: "#6366f1",
      topColor: "rgba(99, 102, 241, 0.3)",
      bottomColor: "rgba(99, 102, 241, 0.0)",
      lineWidth: 2,
      crosshairMarkerVisible: true,
      crosshairMarkerRadius: 5,
      crosshairMarkerBorderColor: "#6366f1",
      crosshairMarkerBackgroundColor: "#1e1b4b",
      priceFormat: {
        type: "volume",
        precision: 0,
        minMove: 1,
      },
      baseValue: { type: "price", price: 0 },
      baseLineVisible: true,
      baseLineColor: "rgba(148, 163, 184, 0.25)",
      baseLineWidth: 1,
      baseLineStyle: 2,
    });

    chartRef.current = chart;
    seriesRef.current = series;

    // Resize observer
    const ro = new ResizeObserver(() => {
      if (chartContainerRef.current && chartRef.current) {
        chartRef.current.applyOptions({
          width: chartContainerRef.current.clientWidth,
          height: chartContainerRef.current.clientHeight,
        });
      }
    });
    ro.observe(chartContainerRef.current);
    resizeObserverRef.current = ro;

    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, []);

  const handleResetView = () => {
    chartRef.current?.timeScale().fitContent();
  };

  const netOIColor =
    latestNetOI === null ? "text-slate-400" : latestNetOI >= 0 ? "text-emerald-400" : "text-rose-400";

  return (
    <div className="app-wrapper">
      {/* ── Header ─────────────────────────────────────────────── */}
      <header className="sticky top-0 z-20 flex items-center justify-between px-4 py-3 bg-slate-950/95 backdrop-blur-md border-b border-white/5">
        {/* Brand */}
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center">
            <TrendingUp size={14} className="text-indigo-400" />
          </div>
          <span className="text-sm font-bold tracking-tight text-white font-mono">
            OI<span className="text-indigo-400">Pulse</span>
          </span>
        </div>

        {/* Controls */}
        <div className="flex items-center gap-2">
          {/* Symbol select */}
          <div className="relative">
            <select
              value={symbol}
              onChange={(e) => setSymbol(e.target.value)}
              className="select-control"
            >
              {SYMBOLS.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <div className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2">
              <svg width="8" height="5" viewBox="0 0 8 5" fill="none">
                <path d="M1 1l3 3 3-3" stroke="#6366f1" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
          </div>

          {/* Expiry select */}
          <div className="relative">
            <select
              value={expiry}
              onChange={(e) => setExpiry(e.target.value)}
              disabled={expiriesLoading || expiries.length === 0}
              className="select-control"
            >
              {expiriesLoading ? (
                <option>Loading…</option>
              ) : expiries.length === 0 ? (
                <option>No expiries</option>
              ) : (
                expiries.map((e) => (
                  <option key={e} value={e}>{e}</option>
                ))
              )}
            </select>
            <div className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2">
              <svg width="8" height="5" viewBox="0 0 8 5" fill="none">
                <path d="M1 1l3 3 3-3" stroke="#6366f1" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
          </div>
        </div>
      </header>

      {/* ── Chart Area ──────────────────────────────────────────── */}
      <main className="chart-main">
        {/* Floating label top-left */}
        <div className="absolute top-3 left-3 z-10 select-none pointer-events-none">
          <div className="flex flex-col gap-0.5">
            <span className="text-[10px] text-slate-500 uppercase tracking-widest font-mono">Net OI Diff</span>
            <span className="text-xs font-bold text-slate-300 font-mono">
              {symbol} · {expiry || "—"}
            </span>
          </div>
        </div>

        {/* Loading overlay */}
        {loading && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm">
            <Spinner />
          </div>
        )}

        {/* Chart container */}
        <div ref={chartContainerRef} className="w-full h-full" />

        {/* Reset view button */}
        <button
          onClick={handleResetView}
          className="absolute bottom-4 right-4 z-10 w-9 h-9 rounded-xl bg-slate-800/90 border border-white/10 backdrop-blur-sm flex items-center justify-center text-slate-400 hover:text-indigo-400 hover:border-indigo-500/40 active:scale-95 transition-all"
          title="Reset View"
        >
          <RefreshCw size={14} />
        </button>
      </main>

      {/* ── Footer ──────────────────────────────────────────────── */}
      <footer className="flex items-center justify-between px-4 py-3 bg-slate-950/95 backdrop-blur-md border-t border-white/5">
        {/* Net OI */}
        <div className="flex flex-col gap-0.5">
          <span className="text-[9px] text-slate-600 uppercase tracking-widest font-mono">Net OI (CE−PE)</span>
          <span className={`text-base font-bold font-mono tabular-nums ${netOIColor}`}>
            {formatOI(latestNetOI)}
          </span>
        </div>

        {/* Live status */}
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-950/40 border border-emerald-500/20">
          <div className={`w-1.5 h-1.5 rounded-full ${isLive ? "bg-emerald-400 live-dot" : "bg-slate-600"}`} />
          <div className="flex items-center gap-1.5">
            <Wifi size={10} className={isLive ? "text-emerald-400" : "text-slate-600"} />
            <span className={`text-[10px] font-mono font-bold tracking-widest ${isLive ? "text-emerald-400" : "text-slate-600"}`}>
              {isLive ? "LIVE SYNC" : "CONNECTING"}
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}