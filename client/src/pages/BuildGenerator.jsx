import { useRef, useState } from "react";
import {
  Sparkles,
  Cpu,
  Monitor,
  CircuitBoard,
  MemoryStick,
  HardDrive,
  Zap,
  Box,
  Loader2,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Bookmark,
  BookmarkCheck,
  ShieldCheck,
  Gauge,
  Activity,
} from "lucide-react";
import { postJson } from "../lib/api.js";
import { supabase } from "../lib/supabase.js";
import { saveGuestBuild } from "../lib/guestStorage.js";

const CURRENCY = "PHP";
const PRESETS = [25000, 45000, 70000, 100000];
const USE_CASES = ["Gaming", "Programming & Dev", "Video Editing & 3D", "School & Office"];
const PREFERENCES = ["Wi-Fi Motherboard", "NVIDIA GPU", "White Build", "Compact mATX"];

const CATEGORY_ICONS = {
  CPU: Cpu,
  GPU: Monitor,
  Motherboard: CircuitBoard,
  RAM: MemoryStick,
  Storage: HardDrive,
  PSU: Zap,
  Case: Box,
};
const CATEGORY_ORDER = ["CPU", "GPU", "Motherboard", "RAM", "Storage", "PSU", "Case"];

const peso = (n) =>
  new Intl.NumberFormat("en-PH", { style: "currency", currency: CURRENCY, maximumFractionDigits: 0 }).format(
    Number(n) || 0
  );

function Skeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Generating build">
      <div className="card animate-pulse space-y-3 p-6">
        <div className="h-6 w-1/2 rounded bg-zinc-800" />
        <div className="flex gap-2">
          <div className="h-6 w-32 rounded-full bg-zinc-800" />
          <div className="h-6 w-28 rounded-full bg-zinc-800" />
        </div>
        <div className="h-4 w-3/4 rounded bg-zinc-800" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="card animate-pulse space-y-3 p-5">
            <div className="h-4 w-1/3 rounded bg-zinc-800" />
            <div className="h-5 w-3/4 rounded bg-zinc-800" />
            <div className="h-3 w-full rounded bg-zinc-800" />
            <div className="h-3 w-5/6 rounded bg-zinc-800" />
          </div>
        ))}
      </div>
      <p className="flex items-center justify-center gap-2 text-sm text-zinc-400">
        <Loader2 size={16} className="animate-spin text-emerald-400" />
        PCraft AI is picking compatible parts and checking prices…
      </p>
    </div>
  );
}

export default function BuildGenerator({ user, isGuest, onSendToChecker }) {
  const [budgetInput, setBudgetInput] = useState("45000");
  const [useCase, setUseCase] = useState(USE_CASES[0]);
  const [prefs, setPrefs] = useState([]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [build, setBuild] = useState(null);
  const [requestMeta, setRequestMeta] = useState(null); // { budget, useCase, prefs }

  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveMsg, setSaveMsg] = useState({ type: "", text: "" });

  const resultsRef = useRef(null);

  const budget = Number(budgetInput);

  const togglePref = (p) => setPrefs((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]));

  const handleGenerate = async (e) => {
    e?.preventDefault();
    setError("");
    setSaveMsg({ type: "", text: "" });

    if (!Number.isFinite(budget) || budget < 5000) {
      setError("Please enter a budget of at least ₱5,000.");
      return;
    }

    setLoading(true);
    setBuild(null);
    setSaved(false);
    try {
      const data = await postJson("/api/generate-build", {
        budget,
        currency: CURRENCY,
        useCase,
        preferences: prefs.join(", "),
      });
      setBuild(data);
      setRequestMeta({ budget, useCase, prefs });
      setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const sortedComponents = build
    ? [...build.components].sort((a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category))
    : [];

  const handleSave = async () => {
    if (!build || saved) return;
    setSaving(true);
    setSaveMsg({ type: "", text: "" });

    try {
      if (user && supabase) {
        const { error: dbError } = await supabase.from("saved_builds").insert({
          user_id: user.id,
          build_name: build.build_name,
          total_price: build.total_estimated_price,
          budget: requestMeta?.budget ?? null,
          currency: CURRENCY,
          use_case: requestMeta?.useCase ?? null,
          build_data: build,
        });
        if (dbError) throw dbError;
        setSaveMsg({ type: "ok", text: "Saved to your account." });
      } else if (isGuest) {
        saveGuestBuild({
          build_name: build.build_name,
          total_price: build.total_estimated_price,
          budget: requestMeta?.budget ?? null,
          currency: CURRENCY,
          use_case: requestMeta?.useCase ?? null,
          build_data: build,
        });
        setSaveMsg({ type: "ok", text: "Saved locally in this browser (Guest Mode)." });
      } else {
        throw new Error("Please log in or continue as guest to save builds.");
      }
      setSaved(true);
    } catch (err) {
      console.error("[save build]", err);
      setSaveMsg({
        type: "err",
        text:
          err?.code === "42P01"
            ? "The saved_builds table doesn't exist yet. Run supabase/schema.sql in your Supabase project."
            : err?.message || "Could not save the build.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSendToChecker = () => {
    const parts = {};
    sortedComponents.forEach((c) => {
      parts[c.category] = c.model_name;
    });
    onSendToChecker?.(parts);
  };

  const overBudget = build ? build.total_estimated_price - (requestMeta?.budget ?? budget) : 0;
  const hasWarnings = build?.compatibility_status === "Warning";

  return (
    <div className="space-y-6">
      {/* ------------------------------ Form ------------------------------ */}
      <form onSubmit={handleGenerate} className="card space-y-6 p-5 sm:p-7">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-400 ring-1 ring-emerald-500/30">
            <Sparkles size={20} />
          </span>
          <div>
            <h1 className="text-xl font-bold sm:text-2xl">AI Build Generator</h1>
            <p className="text-sm text-zinc-400">Tell us your budget and goals. We'll craft a compatible 7-part build.</p>
          </div>
        </div>

        {/* Budget */}
        <div>
          <label htmlFor="budget" className="mb-2 block text-sm font-medium text-zinc-300">
            Budget (PHP)
          </label>
          <div className="relative max-w-sm">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-zinc-400">₱</span>
            <input
              id="budget"
              type="number"
              inputMode="numeric"
              min="5000"
              step="500"
              className="input !pl-8 font-mono"
              value={budgetInput}
              onChange={(e) => setBudgetInput(e.target.value)}
              disabled={loading}
            />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {PRESETS.map((p) => {
              const active = budget === p;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => setBudgetInput(String(p))}
                  disabled={loading}
                  className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold transition ${
                    active
                      ? "border-emerald-500 bg-emerald-500/10 text-emerald-300"
                      : "border-zinc-700 text-zinc-300 hover:border-zinc-500"
                  }`}
                >
                  ₱{p / 1000}k
                </button>
              );
            })}
          </div>
        </div>

        {/* Use case */}
        <div>
          <span className="mb-2 block text-sm font-medium text-zinc-300">Primary Use Case</span>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4" role="radiogroup" aria-label="Primary use case">
            {USE_CASES.map((u) => {
              const active = useCase === u;
              return (
                <button
                  key={u}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setUseCase(u)}
                  disabled={loading}
                  className={`rounded-lg border px-3 py-3 text-sm font-medium transition ${
                    active
                      ? "border-cyan-500 bg-cyan-500/10 text-cyan-300"
                      : "border-zinc-700 text-zinc-300 hover:border-zinc-500"
                  }`}
                >
                  {u}
                </button>
              );
            })}
          </div>
        </div>

        {/* Preferences */}
        <div>
          <span className="mb-2 block text-sm font-medium text-zinc-300">
            Preferences <span className="font-normal text-zinc-500">(optional)</span>
          </span>
          <div className="flex flex-wrap gap-2">
            {PREFERENCES.map((p) => {
              const active = prefs.includes(p);
              return (
                <button
                  key={p}
                  type="button"
                  aria-pressed={active}
                  onClick={() => togglePref(p)}
                  disabled={loading}
                  className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? "border-emerald-500 bg-emerald-500/10 text-emerald-300"
                      : "border-zinc-700 text-zinc-400 hover:border-zinc-500 hover:text-zinc-200"
                  }`}
                >
                  {active && <CheckCircle2 size={12} />}
                  {p}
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
          {loading ? <Loader2 size={18} className="animate-spin" /> : <Sparkles size={18} />}
          {loading ? "Generating…" : "Generate My Build"}
        </button>
      </form>

      {/* ----------------------------- Results ---------------------------- */}
      <div ref={resultsRef} className="scroll-mt-24">
        {loading && <Skeleton />}

        {build && !loading && (
          <div className="space-y-5">
            {/* Summary header */}
            <section className="card p-5 sm:p-7">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="min-w-0">
                  <p className="font-mono text-xs uppercase tracking-widest text-emerald-400">Your build</p>
                  <h2 className="mt-1 text-2xl font-bold sm:text-3xl">{build.build_name}</h2>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-zinc-800 px-3 py-1 font-mono text-sm font-bold">
                      {peso(build.total_estimated_price)}
                    </span>
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-semibold ${
                        overBudget > 0
                          ? "bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/40"
                          : "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40"
                      }`}
                    >
                      {overBudget > 0
                        ? `${peso(overBudget)} over ${peso(requestMeta?.budget)} budget`
                        : `${peso(Math.abs(overBudget))} under ${peso(requestMeta?.budget)} budget`}
                    </span>
                    <span
                      className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                        hasWarnings
                          ? "bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/40"
                          : "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40"
                      }`}
                    >
                      {hasWarnings ? <AlertTriangle size={13} /> : <ShieldCheck size={13} />}
                      {build.compatibility_status}
                    </span>
                  </div>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row lg:shrink-0">
                  <button onClick={handleSave} disabled={saving || saved} className="btn-ghost">
                    {saving ? (
                      <Loader2 size={16} className="animate-spin" />
                    ) : saved ? (
                      <BookmarkCheck size={16} className="text-emerald-400" />
                    ) : (
                      <Bookmark size={16} />
                    )}
                    {saved ? "Saved" : "Save Build"}
                  </button>
                  <button onClick={handleSendToChecker} className="btn-primary">
                    <ShieldCheck size={16} />
                    Send to Compatibility Checker
                  </button>
                </div>
              </div>

              {saveMsg.text && (
                <p className={`mt-3 text-xs ${saveMsg.type === "ok" ? "text-emerald-400" : "text-red-400"}`} role="status">
                  {saveMsg.text}
                </p>
              )}

              <div className="mt-5 flex gap-3 rounded-lg border border-zinc-800 bg-zinc-950/60 p-4">
                <Gauge size={20} className="mt-0.5 shrink-0 text-cyan-400" />
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">Estimated Performance</p>
                  <p className="mt-1 text-sm text-zinc-200">{build.estimated_performance}</p>
                </div>
              </div>

              {build.compatibility_warnings?.length > 0 && (
                <ul className="mt-4 space-y-2">
                  {build.compatibility_warnings.map((w, i) => (
                    <li
                      key={i}
                      className="flex gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200"
                    >
                      <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                      {w}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Parts grid */}
            <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {sortedComponents.map((c) => {
                const Icon = CATEGORY_ICONS[c.category] || Cpu;
                return (
                  <article key={c.category} className="card flex flex-col p-5 transition hover:border-zinc-600">
                    <div className="mb-3 flex items-center justify-between">
                      <span className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-wider text-emerald-400">
                        <Icon size={15} />
                        {c.category}
                      </span>
                      <span className="font-mono text-sm font-bold text-zinc-100">{peso(c.estimated_price)}</span>
                    </div>
                    <h3 className="text-base font-semibold leading-snug">{c.model_name}</h3>
                    <p className="mt-1 text-xs text-zinc-400">{c.specs_summary}</p>
                    <p className="mt-3 border-t border-zinc-800 pt-3 text-sm text-zinc-300">
                      <span className="font-medium text-cyan-400">Why: </span>
                      {c.reason}
                    </p>
                  </article>
                );
              })}
            </section>

            {/* Bottleneck */}
            <section className="card p-5 sm:p-6">
              <h3 className="flex items-center gap-2 text-base font-semibold">
                <Activity size={18} className="text-cyan-400" />
                Bottleneck Analysis
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-zinc-300">{build.bottleneck_analysis}</p>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
