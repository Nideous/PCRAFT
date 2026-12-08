import { useState } from "react";
import {
  ShieldCheck,
  ShieldAlert,
  Loader2,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  Eraser,
  Activity,
  Wrench,
  Zap,
} from "lucide-react";
import { postJson } from "../lib/api.js";

const CATEGORIES = [
  { key: "CPU", placeholder: "e.g. AMD Ryzen 5 7600" },
  { key: "GPU", placeholder: "e.g. NVIDIA RTX 4060 Ti 8GB" },
  { key: "Motherboard", placeholder: "e.g. MSI B650M Gaming WiFi" },
  { key: "RAM", placeholder: "e.g. 16GB (2x8GB) DDR5-6000" },
  { key: "Storage", placeholder: "e.g. 1TB NVMe Gen4 SSD" },
  { key: "PSU", placeholder: "e.g. Corsair CV650 650W 80+ Bronze" },
  { key: "Case", placeholder: "e.g. Montech Air 100 mATX" },
];

// Deliberately broken for demos: AM4 CPU on an LGA1700 board, DDR5 RAM with an AM4 chip,
// underpowered PSU for a 4090, and a mini-ITX case that can't fit the ATX board or GPU.
const SAMPLE_MISMATCHED = {
  CPU: "AMD Ryzen 7 5800X (AM4)",
  GPU: "NVIDIA GeForce RTX 4090 24GB",
  Motherboard: "ASUS ROG Strix Z790-E Gaming WiFi (LGA1700, ATX, DDR5)",
  RAM: "32GB (2x16GB) DDR5-6000",
  Storage: "1TB NVMe Gen4 SSD",
  PSU: "Cooler Master MWE 450W 80+ Bronze",
  Case: "Cooler Master NR200 Mini-ITX",
};

const emptyParts = () => Object.fromEntries(CATEGORIES.map((c) => [c.key, ""]));

function withDefaults(initial) {
  return { ...emptyParts(), ...(initial || {}) };
}

function parseWattage(text) {
  const m = String(text || "").match(/(\d{3,4})\s*W\b/i);
  return m ? Number(m[1]) : null;
}

function WattGauge({ watts, capacity }) {
  const max = capacity || Math.max(750, Math.ceil((watts * 1.4) / 100) * 100);
  const ratio = watts / max;
  const clamped = Math.min(Math.max(ratio, 0), 1);
  const color = ratio < 0.7 ? "#10b981" : ratio < 0.9 ? "#f59e0b" : "#ef4444";
  const arc = "M 15 100 A 85 85 0 0 1 185 100";

  let note;
  if (capacity) {
    const headroom = capacity - watts;
    const pct = Math.round((headroom / capacity) * 100);
    note =
      headroom < 0
        ? `Estimated draw exceeds your ${capacity}W PSU by ${Math.abs(headroom)}W.`
        : `${headroom}W (${pct}%) headroom on your ${capacity}W PSU.`;
  } else {
    note = "Include the PSU wattage (e.g. “650W”) to see exact headroom.";
  }

  return (
    <div className="flex flex-col items-center">
      <svg viewBox="0 0 200 115" className="w-full max-w-[260px]" role="img" aria-label={`Estimated power draw ${watts} watts`}>
        <path d={arc} pathLength="100" fill="none" stroke="#27272a" strokeWidth="14" strokeLinecap="round" />
        <path
          d={arc}
          pathLength="100"
          fill="none"
          stroke={color}
          strokeWidth="14"
          strokeLinecap="round"
          strokeDasharray={`${clamped * 100} 100`}
          style={{ transition: "stroke-dasharray 0.8s ease" }}
        />
        <text x="100" y="84" textAnchor="middle" className="fill-zinc-100 font-mono" fontSize="30" fontWeight="700">
          {Math.round(watts)}W
        </text>
        <text x="100" y="102" textAnchor="middle" className="fill-zinc-500" fontSize="10">
          of {max}W {capacity ? "PSU capacity" : "scale"}
        </text>
      </svg>
      <p className="mt-1 text-center text-xs text-zinc-400">{note}</p>
    </div>
  );
}

export default function CompatibilityChecker({ initialParts }) {
  const [parts, setParts] = useState(() => withDefaults(initialParts));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [analyzedPsu, setAnalyzedPsu] = useState("");

  const filledCount = Object.values(parts).filter((v) => v.trim()).length;
  const cameFromBuild = Boolean(initialParts && Object.keys(initialParts).length);

  const setPart = (key, value) => setParts((p) => ({ ...p, [key]: value }));

  const handleAnalyze = async (e) => {
    e?.preventDefault();
    setError("");

    const payload = {};
    for (const [k, v] of Object.entries(parts)) {
      if (v.trim()) payload[k] = v.trim();
    }
    if (Object.keys(payload).length < 2) {
      setError("Enter at least two parts (for example a CPU and a motherboard) to run a check.");
      return;
    }

    setLoading(true);
    setResult(null);
    try {
      const data = await postJson("/api/analyze-parts", { parts: payload });
      setResult(data);
      setAnalyzedPsu(payload.PSU || "");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const loadSample = () => {
    setParts(withDefaults(SAMPLE_MISMATCHED));
    setResult(null);
    setError("");
  };

  const clearAll = () => {
    setParts(emptyParts());
    setResult(null);
    setError("");
  };

  const isWarning = result?.compatibility_status === "Warning";
  const psuCapacity = parseWattage(analyzedPsu);

  return (
    <div className="space-y-6">
      {/* ------------------------------ Form ------------------------------ */}
      <form onSubmit={handleAnalyze} className="card space-y-5 p-5 sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-cyan-500/10 text-cyan-400 ring-1 ring-cyan-500/30">
              <ShieldCheck size={20} />
            </span>
            <div>
              <h1 className="text-xl font-bold sm:text-2xl">Compatibility &amp; Bottleneck Checker</h1>
              <p className="text-sm text-zinc-400">
                Checks sockets, DDR4/DDR5, PSU headroom, case clearance and CPU-GPU balance.
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={loadSample} disabled={loading} className="btn-ghost !px-3 !py-2 text-xs">
              <FlaskConical size={14} className="text-amber-400" />
              Load Sample Mismatched Build
            </button>
            <button type="button" onClick={clearAll} disabled={loading} className="btn-ghost !px-3 !py-2 text-xs" title="Clear all">
              <Eraser size={14} />
              <span className="sr-only sm:not-sr-only">Clear</span>
            </button>
          </div>
        </div>

        {cameFromBuild && (
          <p className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
            <CheckCircle2 size={14} />
            Parts loaded from the Build Generator. Edit any field and re-run the check.
          </p>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          {CATEGORIES.map(({ key, placeholder }, i) => (
            <label key={key} className={`block ${i === CATEGORIES.length - 1 ? "sm:col-span-2" : ""}`}>
              <span className="mb-1 block font-mono text-xs font-bold uppercase tracking-wider text-emerald-400">{key}</span>
              <input
                className="input"
                value={parts[key]}
                placeholder={placeholder}
                onChange={(e) => setPart(key, e.target.value)}
                disabled={loading}
                maxLength={200}
              />
            </label>
          ))}
        </div>

        {error && (
          <p className="flex gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300" role="alert">
            <AlertCircle size={18} className="mt-0.5 shrink-0" />
            {error}
          </p>
        )}

        <div className="flex items-center gap-4">
          <button type="submit" disabled={loading} className="btn-primary sm:px-8">
            {loading ? <Loader2 size={18} className="animate-spin" /> : <ShieldCheck size={18} />}
            {loading ? "Analyzing…" : "Analyze Compatibility"}
          </button>
          <span className="text-xs text-zinc-500">{filledCount}/7 parts entered</span>
        </div>
      </form>

      {/* --------------------------- Loading skeleton --------------------- */}
      {loading && (
        <div className="grid gap-4 lg:grid-cols-3" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="card h-40 animate-pulse bg-zinc-900/50" />
          ))}
        </div>
      )}

      {/* ------------------------------ Results --------------------------- */}
      {result && !loading && (
        <div className="space-y-5">
          {/* Status banner */}
          <section
            className={`flex items-center gap-3 rounded-xl border p-4 sm:p-5 ${
              isWarning ? "border-amber-500/40 bg-amber-500/10" : "border-emerald-500/40 bg-emerald-500/10"
            }`}
          >
            {isWarning ? (
              <ShieldAlert size={30} className="shrink-0 text-amber-400" />
            ) : (
              <ShieldCheck size={30} className="shrink-0 text-emerald-400" />
            )}
            <div>
              <p className={`text-lg font-bold ${isWarning ? "text-amber-300" : "text-emerald-300"}`}>
                {isWarning
                  ? `${result.compatibility_warnings.length || "Some"} compatibility issue${
                      result.compatibility_warnings.length === 1 ? "" : "s"
                    } found`
                  : "All checks passed"}
              </p>
              <p className="text-sm text-zinc-300">
                {isWarning
                  ? "Review the warnings below before buying these parts together."
                  : "These parts look compatible with each other."}
              </p>
            </div>
          </section>

          <div className="grid gap-5 lg:grid-cols-3">
            {/* Warnings / pass cards */}
            <section className="space-y-3 lg:col-span-2">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-500">Compatibility Results</h2>
              {result.compatibility_warnings.length > 0 ? (
                result.compatibility_warnings.map((w, i) => (
                  <div
                    key={i}
                    className="flex gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-100"
                  >
                    <AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-400" />
                    <span>{w}</span>
                  </div>
                ))
              ) : (
                <div className="flex gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-100">
                  <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-emerald-400" />
                  <span>
                    No socket, memory-type, power or clearance problems were detected for the parts you entered.
                  </span>
                </div>
              )}
            </section>

            {/* Gauge */}
            <section className="card p-5">
              <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-zinc-500">
                <Zap size={14} className="text-amber-400" />
                Estimated Power Draw
              </h2>
              <WattGauge watts={Number(result.power_estimate_watts) || 0} capacity={psuCapacity} />
            </section>
          </div>

          {/* Bottleneck */}
          <section className="card p-5 sm:p-6">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Activity size={18} className="text-cyan-400" />
              Bottleneck Analysis
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-zinc-300">{result.bottleneck_analysis}</p>
          </section>

          {/* Recommendations */}
          {result.recommendations?.length > 0 && (
            <section className="card p-5 sm:p-6">
              <h2 className="flex items-center gap-2 text-base font-semibold">
                <Wrench size={18} className="text-emerald-400" />
                Suggested Fixes
              </h2>
              <ol className="mt-3 space-y-2">
                {result.recommendations.map((r, i) => (
                  <li key={i} className="flex gap-3 text-sm text-zinc-300">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 font-mono text-xs font-bold text-emerald-400">
                      {i + 1}
                    </span>
                    {r}
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
