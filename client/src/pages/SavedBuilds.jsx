import { useCallback, useEffect, useState } from "react";
import {
  Bookmark,
  Loader2,
  AlertCircle,
  AlertTriangle,
  ShieldCheck,
  Trash2,
  Eye,
  X,
  GitCompareArrows,
  ArrowLeft,
  Calendar,
  Sparkles,
  Check,
} from "lucide-react";
import { supabase } from "../lib/supabase.js";
import { getGuestBuilds, deleteGuestBuild } from "../lib/guestStorage.js";

const CATEGORY_ORDER = ["CPU", "GPU", "Motherboard", "RAM", "Storage", "PSU", "Case"];

const peso = (n) =>
  new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", maximumFractionDigits: 0 }).format(
    Number(n) || 0
  );

const formatDate = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-PH", { year: "numeric", month: "short", day: "numeric" });
};

/** Normalizes Supabase rows and guest localStorage entries into one shape. */
function normalize(row) {
  const data = row.build_data || {};
  const components = Array.isArray(data.components) ? data.components : [];
  return {
    id: row.id,
    name: row.build_name || data.build_name || "Untitled build",
    total: Number(row.total_price ?? data.total_estimated_price) || 0,
    budget: row.budget != null ? Number(row.budget) : null,
    useCase: row.use_case || null,
    createdAt: row.created_at || row.saved_at || null,
    status: data.compatibility_status || null,
    warnings: Array.isArray(data.compatibility_warnings) ? data.compatibility_warnings : [],
    performance: data.estimated_performance || "",
    bottleneck: data.bottleneck_analysis || "",
    components: [...components].sort(
      (a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category)
    ),
  };
}

function StatusBadge({ status }) {
  if (!status) return null;
  const warn = status === "Warning";
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
        warn
          ? "bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/40"
          : "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40"
      }`}
    >
      {warn ? <AlertTriangle size={12} /> : <ShieldCheck size={12} />}
      {status}
    </span>
  );
}

/* ----------------------------- Full parts modal ---------------------------- */
function BuildModal({ build, onClose, onSendToChecker }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const handleSend = () => {
    const parts = {};
    build.components.forEach((c) => (parts[c.category] = c.model_name));
    onSendToChecker?.(parts);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      role="dialog"
      aria-modal="true"
      aria-label={build.name}
    >
      <div className="card max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-b-none p-5 shadow-2xl sm:rounded-b-xl sm:p-7">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-xl font-bold sm:text-2xl">{build.name}</h2>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-zinc-800 px-3 py-1 font-mono text-sm font-bold">{peso(build.total)}</span>
              {build.useCase && (
                <span className="rounded-full bg-cyan-500/10 px-2.5 py-0.5 text-xs font-medium text-cyan-300 ring-1 ring-cyan-500/30">
                  {build.useCase}
                </span>
              )}
              <StatusBadge status={build.status} />
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100" aria-label="Close">
            <X size={20} />
          </button>
        </div>

        {build.performance && <p className="mb-4 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 text-sm text-zinc-300">{build.performance}</p>}

        <ul className="divide-y divide-zinc-800 rounded-lg border border-zinc-800">
          {build.components.map((c) => (
            <li key={c.category} className="p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-mono text-xs font-bold uppercase tracking-wider text-emerald-400">{c.category}</p>
                  <p className="font-semibold">{c.model_name}</p>
                  <p className="text-xs text-zinc-400">{c.specs_summary}</p>
                </div>
                <span className="shrink-0 font-mono text-sm font-bold">{peso(c.estimated_price)}</span>
              </div>
              {c.reason && <p className="mt-2 text-sm text-zinc-400">{c.reason}</p>}
            </li>
          ))}
        </ul>

        {build.warnings.length > 0 && (
          <ul className="mt-4 space-y-2">
            {build.warnings.map((w, i) => (
              <li key={i} className="flex gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                {w}
              </li>
            ))}
          </ul>
        )}

        {build.bottleneck && (
          <div className="mt-4">
            <h3 className="text-sm font-semibold">Bottleneck Analysis</h3>
            <p className="mt-1 text-sm text-zinc-300">{build.bottleneck}</p>
          </div>
        )}

        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <button onClick={onClose} className="btn-ghost">Close</button>
          {onSendToChecker && (
            <button onClick={handleSend} className="btn-primary">
              <ShieldCheck size={16} />
              Send to Compatibility Checker
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------ Compare view ------------------------------- */
function CompareView({ a, b, onBack }) {
  const byCat = (build, cat) => build.components.find((c) => c.category === cat);
  const cheaper = a.total === b.total ? null : a.total < b.total ? "a" : "b";
  const diff = Math.abs(a.total - b.total);

  const Row = ({ label, children, highlight }) => (
    <div className={`grid grid-cols-[5.5rem_1fr_1fr] gap-3 border-t border-zinc-800 px-4 py-3 text-sm sm:grid-cols-[8rem_1fr_1fr] ${highlight || ""}`}>
      <div className="font-mono text-xs font-bold uppercase tracking-wider text-zinc-500">{label}</div>
      {children}
    </div>
  );

  return (
    <div className="space-y-5">
      <button onClick={onBack} className="btn-ghost !px-3 !py-2 text-xs">
        <ArrowLeft size={14} />
        Back to saved builds
      </button>

      <div className="card overflow-hidden">
        <div className="grid grid-cols-[5.5rem_1fr_1fr] gap-3 bg-zinc-900 px-4 py-4 sm:grid-cols-[8rem_1fr_1fr]">
          <div className="flex items-center text-zinc-500"><GitCompareArrows size={20} /></div>
          {[a, b].map((x, i) => (
            <div key={x.id} className="min-w-0">
              <p className={`font-mono text-xs font-bold ${i === 0 ? "text-emerald-400" : "text-cyan-400"}`}>BUILD {i === 0 ? "A" : "B"}</p>
              <p className="truncate font-bold sm:text-lg">{x.name}</p>
            </div>
          ))}
        </div>

        <Row label="Total">
          {[["a", a], ["b", b]].map(([k, x]) => (
            <div key={k} className={`font-mono font-bold ${cheaper === k ? "text-emerald-400" : ""}`}>
              {peso(x.total)}
              {cheaper === k && <span className="ml-2 text-xs font-normal">cheaper</span>}
            </div>
          ))}
        </Row>
        {diff > 0 && (
          <div className="border-t border-zinc-800 bg-zinc-950/40 px-4 py-2 text-center text-xs text-zinc-400">
            Difference: <span className="font-mono font-semibold text-zinc-200">{peso(diff)}</span>
          </div>
        )}
        <Row label="Use case">
          <div>{a.useCase || "—"}</div>
          <div>{b.useCase || "—"}</div>
        </Row>
        <Row label="Status">
          <div><StatusBadge status={a.status} /></div>
          <div><StatusBadge status={b.status} /></div>
        </Row>

        {CATEGORY_ORDER.map((cat) => {
          const ca = byCat(a, cat);
          const cb = byCat(b, cat);
          const same = ca && cb && ca.model_name === cb.model_name;
          return (
            <Row key={cat} label={cat} highlight={same ? "bg-zinc-900/40" : ""}>
              {[ca, cb].map((c, i) => (
                <div key={i} className="min-w-0">
                  {c ? (
                    <>
                      <p className="font-medium leading-snug">{c.model_name}</p>
                      <p className="font-mono text-xs text-zinc-400">{peso(c.estimated_price)}</p>
                    </>
                  ) : (
                    <span className="text-zinc-600">—</span>
                  )}
                </div>
              ))}
            </Row>
          );
        })}

        <Row label="Performance">
          <div className="text-xs text-zinc-300">{a.performance || "—"}</div>
          <div className="text-xs text-zinc-300">{b.performance || "—"}</div>
        </Row>
      </div>
      <p className="text-xs text-zinc-500">Shaded rows mean both builds use the same part.</p>
    </div>
  );
}

/* --------------------------------- Page ------------------------------------ */
export default function SavedBuilds({ user, isGuest, onNavigate, onSendToChecker }) {
  const [builds, setBuilds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [viewing, setViewing] = useState(null);
  const [selected, setSelected] = useState([]); // up to 2 ids
  const [comparing, setComparing] = useState(false);
  const [confirmId, setConfirmId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      if (user && supabase) {
        const { data, error: dbError } = await supabase
          .from("saved_builds")
          .select("*")
          .eq("user_id", user.id)
          .order("created_at", { ascending: false });
        if (dbError) throw dbError;
        setBuilds((data || []).map(normalize));
      } else if (isGuest) {
        setBuilds(getGuestBuilds().map(normalize));
      } else {
        setBuilds([]);
      }
    } catch (err) {
      console.error("[saved builds]", err);
      setError(
        err?.code === "42P01"
          ? "The saved_builds table doesn't exist yet. Run supabase/schema.sql in your Supabase project."
          : err?.message || "Could not load saved builds."
      );
    } finally {
      setLoading(false);
    }
  }, [user, isGuest]);

  useEffect(() => {
    load();
  }, [load]);

  const handleDelete = async (id) => {
    setDeletingId(id);
    try {
      if (user && supabase) {
        const { error: dbError } = await supabase.from("saved_builds").delete().eq("id", id).eq("user_id", user.id);
        if (dbError) throw dbError;
      } else {
        deleteGuestBuild(id);
      }
      setBuilds((cur) => cur.filter((b) => b.id !== id));
      setSelected((cur) => cur.filter((x) => x !== id));
    } catch (err) {
      console.error("[delete build]", err);
      setError(err?.message || "Could not delete the build.");
    } finally {
      setDeletingId(null);
      setConfirmId(null);
    }
  };

  const toggleSelect = (id) =>
    setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : cur.length >= 2 ? [cur[1], id] : [...cur, id]));

  const compareA = builds.find((b) => b.id === selected[0]);
  const compareB = builds.find((b) => b.id === selected[1]);

  if (comparing && compareA && compareB) {
    return <CompareView a={compareA} b={compareB} onBack={() => setComparing(false)} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-400 ring-1 ring-emerald-500/30">
            <Bookmark size={20} />
          </span>
          <div>
            <h1 className="text-xl font-bold sm:text-2xl">Saved Builds</h1>
            <p className="text-sm text-zinc-400">
              {isGuest ? "Stored in this browser (Guest Mode)." : "Synced to your account."} Select two to compare.
            </p>
          </div>
        </div>
        {builds.length > 1 && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-zinc-500">{selected.length}/2 selected</span>
            <button
              onClick={() => setComparing(true)}
              disabled={selected.length !== 2}
              className="btn-primary !py-2"
            >
              <GitCompareArrows size={16} />
              Compare 2 Builds
            </button>
            {selected.length > 0 && (
              <button onClick={() => setSelected([])} className="btn-ghost !px-3 !py-2 text-xs">Clear</button>
            )}
          </div>
        )}
      </div>

      {error && (
        <p className="flex gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300" role="alert">
          <AlertCircle size={18} className="mt-0.5 shrink-0" />
          {error}
        </p>
      )}

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="card h-44 animate-pulse bg-zinc-900/50" />
          ))}
        </div>
      ) : builds.length === 0 && !error ? (
        <div className="card flex flex-col items-center px-6 py-14 text-center">
          <Bookmark size={36} className="mb-3 text-zinc-600" />
          <h2 className="text-lg font-semibold">No saved builds yet</h2>
          <p className="mt-1 max-w-sm text-sm text-zinc-400">Generate a build and hit “Save Build” to keep it here.</p>
          <button onClick={() => onNavigate?.("generator")} className="btn-primary mt-5">
            <Sparkles size={16} />
            Generate a Build
          </button>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {builds.map((b) => {
            const isSel = selected.includes(b.id);
            const confirming = confirmId === b.id;
            return (
              <article
                key={b.id}
                className={`card flex flex-col p-5 transition ${isSel ? "border-emerald-500 shadow-glow" : "hover:border-zinc-600"}`}
              >
                <div className="mb-3 flex items-start justify-between gap-3">
                  <h3 className="min-w-0 text-base font-semibold leading-snug">{b.name}</h3>
                  <button
                    onClick={() => toggleSelect(b.id)}
                    aria-pressed={isSel}
                    aria-label={isSel ? "Deselect for comparison" : "Select for comparison"}
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition ${
                      isSel ? "border-emerald-500 bg-emerald-500 text-zinc-950" : "border-zinc-600 text-transparent hover:border-zinc-400"
                    }`}
                  >
                    <Check size={14} strokeWidth={3} />
                  </button>
                </div>

                <p className="font-mono text-2xl font-bold">{peso(b.total)}</p>
                {b.budget != null && <p className="text-xs text-zinc-500">of {peso(b.budget)} budget</p>}

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {b.useCase && (
                    <span className="rounded-full bg-cyan-500/10 px-2.5 py-0.5 text-xs font-medium text-cyan-300 ring-1 ring-cyan-500/30">
                      {b.useCase}
                    </span>
                  )}
                  <StatusBadge status={b.status} />
                </div>

                <p className="mt-3 flex items-center gap-1.5 text-xs text-zinc-500">
                  <Calendar size={12} />
                  {formatDate(b.createdAt) || "Saved"} · {b.components.length} parts
                </p>

                <div className="mt-4 flex gap-2 border-t border-zinc-800 pt-4">
                  <button onClick={() => setViewing(b)} className="btn-ghost flex-1 !py-2 text-xs">
                    <Eye size={14} />
                    View Parts
                  </button>
                  {confirming ? (
                    <>
                      <button
                        onClick={() => handleDelete(b.id)}
                        disabled={deletingId === b.id}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-red-500/90 px-3 py-2 text-xs font-semibold text-white hover:bg-red-500"
                      >
                        {deletingId === b.id ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                        Confirm
                      </button>
                      <button onClick={() => setConfirmId(null)} className="btn-ghost !px-3 !py-2 text-xs">Cancel</button>
                    </>
                  ) : (
                    <button
                      onClick={() => setConfirmId(b.id)}
                      className="btn-ghost !px-3 !py-2 text-xs hover:!border-red-500/60 hover:!text-red-300"
                      aria-label={`Delete ${b.name}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {viewing && (
        <BuildModal
          build={viewing}
          onClose={() => setViewing(null)}
          onSendToChecker={
            onSendToChecker
              ? (parts) => {
                  setViewing(null);
                  onSendToChecker(parts);
                }
              : undefined
          }
        />
      )}
    </div>
  );
}
