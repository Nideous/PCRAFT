import { useState } from "react";
import {
  ArrowUpCircle,
  Loader2,
  AlertCircle,
  FlaskConical,
  Eraser,
  Trophy,
  TrendingUp,
  ShieldCheck,
  PiggyBank,
  Cpu,
  Monitor,
  MemoryStick,
  Zap,
  HardDrive,
  CircuitBoard,
  Box,
} from "lucide-react";
import { postJson } from "../lib/api.js";

const CURRENCY = "PHP";
const PRESETS = [8000, 15000, 25000, 40000];
const GOALS = [
  { id: "Higher FPS", hint: "Smoother gaming" },
  { id: "Faster Rendering/Coding", hint: "Shorter compile & export times" },
  { id: "Fix Bottleneck", hint: "Balance CPU and GPU" },
];

const SPEC_FIELDS = [
  { key: "CPU", icon: Cpu, placeholder: "e.g. AMD Ryzen 5 3600" },
  { key: "GPU", icon: Monitor, placeholder: "e.g. NVIDIA GTX 1660 Super" },
  { key: "RAM", icon: MemoryStick, placeholder: "e.g. 16GB DDR4-3200" },
  { key: "PSU", icon: Zap, placeholder: "e.g. 500W 80+ Bronze" },
];

const CATEGORY_ICONS = { CPU: Cpu, GPU: Monitor, RAM: MemoryStick, PSU: Zap, Storage: HardDrive, Motherboard: CircuitBoard, Case: Box };

const SAMPLE = {
  CPU: "AMD Ryzen 5 3600",
  GPU: "NVIDIA GeForce GTX 1660 Super",
  RAM: "16GB (2x8GB) DDR4-3200",
  PSU: "500W 80+ Bronze",
};

const peso = (n) =>
  new Intl.NumberFormat("en-PH", { style: "currency", currency: CURRENCY, maximumFractionDigits: 0 }).format(
    Number(n) || 0
  );

const emptySpecs = () => Object.fromEntries(SPEC_FIELDS.map((f) => [f.key, ""]));

export default function UpgradeAdvisor() {
  const [specs, setSpecs] = useState(emptySpecs);
  const [notes, setNotes] = useState("");
  const [budgetInput, setBudgetInput] = useState("15000");
  const [goal, setGoal] = useState(GOALS[0].id);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [usedBudget, setUsedBudget] = useState(0);

  const budget = Number(budgetInput);
  const filled = Object.values(specs).filter((v) => v.trim()).length;

  const loadSample = () => {
    setSpecs({ ...SAMPLE });
    setNotes("");
    setBudgetInput("15000");
    setGoal("Higher FPS");
    setResult(null);
    setError("");
  };

  const clearAll = () => {
    setSpecs(emptySpecs());
    setNotes("");
    setResult(null);
    setError("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    if (filled < 2 && !notes.trim()) {
      setError("Enter at least two current parts (for example CPU and GPU), or paste your full specs.");
      return;
    }
    if (!Number.isFinite(budget) || budget < 1000) {
      setError("Please enter an upgrade budget of at least ₱1,000.");
      return;
    }

    const currentSpecs = {};
    for (const [k, v] of Object.entries(specs)) if (v.trim()) currentSpecs[k] = v.trim();
    if (notes.trim()) currentSpecs.Other = notes.trim();

    setLoading(true);
    setResult(null);
    try {
      const data = await postJson("/api/upgrade-advice", {
        currentSpecs,
        upgradeBudget: budget,
        goal,
        currency: CURRENCY,
      });
      setResult(data);
      setUsedBudget(budget);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const rec = result?.recommended_upgrade;
  const RecIcon = CATEGORY_ICONS[rec?.category] || ArrowUpCircle;
  const overBudget = rec ? rec.estimated_price - usedBudget : 0;

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit} className="card space-y-6 p-5 sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-400 ring-1 ring-emerald-500/30">
              <ArrowUpCircle size={20} />
            </span>
            <div>
              <h1 className="text-xl font-bold sm:text-2xl">Upgrade Advisor</h1>
              <p className="text-sm text-zinc-400">Get the single best upgrade for your money.</p>
            </div>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={loadSample} disabled={loading} className="btn-ghost !px-3 !py-2 text-xs">
              <FlaskConical size={14} className="text-amber-400" />
              Load Sample PC
            </button>
            <button type="button" onClick={clearAll} disabled={loading} className="btn-ghost !px-3 !py-2 text-xs">
              <Eraser size={14} />
              Clear
            </button>
          </div>
        </div>

        {/* Current specs */}
        <div>
          <span className="mb-2 block text-sm font-medium text-zinc-300">Your current PC</span>
          <div className="grid gap-4 sm:grid-cols-2">
            {SPEC_FIELDS.map(({ key, icon: Icon, placeholder }) => (
              <label key={key} className="block">
                <span className="mb-1 flex items-center gap-1.5 font-mono text-xs font-bold uppercase tracking-wider text-emerald-400">
                  <Icon size={13} />
                  {key}
                </span>
                <input
                  className="input"
                  value={specs[key]}
                  placeholder={placeholder}
                  maxLength={200}
                  disabled={loading}
                  onChange={(e) => setSpecs((s) => ({ ...s, [key]: e.target.value }))}
                />
              </label>
            ))}
          </div>
          <label className="mt-4 block">
            <span className="mb-1 block text-xs font-medium text-zinc-400">
              Anything else? Paste full specs, motherboard, case, monitor… <span className="text-zinc-600">(optional)</span>
            </span>
            <textarea
              className="input min-h-[84px] resize-y"
              value={notes}
              maxLength={1500}
              disabled={loading}
              placeholder="e.g. B450 motherboard, 1TB SATA SSD, mATX case, 1080p 144Hz monitor"
              onChange={(e) => setNotes(e.target.value)}
            />
          </label>
        </div>

        {/* Budget */}
        <div>
          <label htmlFor="upgrade-budget" className="mb-2 block text-sm font-medium text-zinc-300">
            Upgrade Budget (PHP)
          </label>
          <div className="relative max-w-sm">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-zinc-400">₱</span>
            <input
              id="upgrade-budget"
              type="number"
              inputMode="numeric"
              min="1000"
              step="500"
              className="input !pl-8 font-mono"
              value={budgetInput}
              disabled={loading}
              onChange={(e) => setBudgetInput(e.target.value)}
            />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                disabled={loading}
                onClick={() => setBudgetInput(String(p))}
                className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold transition ${
                  budget === p
                    ? "border-emerald-500 bg-emerald-500/10 text-emerald-300"
                    : "border-zinc-700 text-zinc-300 hover:border-zinc-500"
                }`}
              >
                ₱{p / 1000}k
              </button>
            ))}
          </div>
        </div>

        {/* Goal */}
        <div>
          <span className="mb-2 block text-sm font-medium text-zinc-300">Goal</span>
          <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Upgrade goal">
            {GOALS.map((g) => {
              const active = goal === g.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={loading}
                  onClick={() => setGoal(g.id)}
                  className={`rounded-lg border px-4 py-3 text-left transition ${
                    active ? "border-cyan-500 bg-cyan-500/10" : "border-zinc-700 hover:border-zinc-500"
                  }`}
                >
                  <span className={`block text-sm font-semibold ${active ? "text-cyan-300" : "text-zinc-200"}`}>{g.id}</span>
                  <span className="block text-xs text-zinc-500">{g.hint}</span>
                </button>
              );
            })}
          </div>
        </div>

        {error && (
          <p className="flex gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300" role="alert">
            <AlertCircle size={18} className="mt-0.5 shrink-0" />
            {error}
          </p>
        )}

        <button type="submit" disabled={loading} className="btn-primary w-full sm:w-auto sm:px-8">
          {loading ? <Loader2 size={18} className="animate-spin" /> : <ArrowUpCircle size={18} />}
          {loading ? "Analyzing your PC…" : "Get Upgrade Advice"}
        </button>
      </form>

      {loading && (
        <div className="space-y-4" aria-busy="true">
          <div className="card h-44 animate-pulse bg-zinc-900/50" />
          <div className="grid gap-4 md:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="card h-32 animate-pulse bg-zinc-900/50" />
            ))}
          </div>
        </div>
      )}

      {result && rec && !loading && (
        <div className="space-y-5">
          {/* #1 recommendation */}
          <section className="card relative overflow-hidden border-emerald-500/40 p-5 shadow-glow sm:p-7">
            <span className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-bold uppercase tracking-wider text-emerald-300 ring-1 ring-emerald-500/40">
              <Trophy size={13} />
              #1 Recommended Upgrade
            </span>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-4">
                <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-cyan-500 text-zinc-950">
                  <RecIcon size={28} />
                </span>
                <div className="min-w-0">
                  <p className="font-mono text-xs font-bold uppercase tracking-widest text-emerald-400">{rec.category}</p>
                  <h2 className="text-xl font-bold leading-snug sm:text-2xl">{rec.model_name}</h2>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-end">
                <span className="font-mono text-2xl font-bold">{peso(rec.estimated_price)}</span>
                <span
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    overBudget > 0
                      ? "bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/40"
                      : "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40"
                  }`}
                >
                  {overBudget > 0
                    ? `${peso(overBudget)} over budget`
                    : `${peso(Math.abs(overBudget))} left in budget`}
                </span>
              </div>
            </div>
          </section>

          <div className="grid gap-5 md:grid-cols-3">
            <section className="card p-5">
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <TrendingUp size={17} className="text-emerald-400" />
                Expected Gain
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-zinc-300">{result.expected_gain}</p>
            </section>
            <section className="card p-5">
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <ShieldCheck size={17} className="text-cyan-400" />
                PSU &amp; Compatibility Notes
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-zinc-300">{result.bottleneck_notes}</p>
            </section>
            <section className="card p-5">
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <PiggyBank size={17} className="text-amber-400" />
                Budget Alternative
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-zinc-300">{result.alternative_option}</p>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
