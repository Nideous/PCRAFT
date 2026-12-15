import { useCallback, useEffect, useState } from "react";
import { Cpu, FlaskConical, LogIn, Loader2, Server } from "lucide-react";
import Navbar from "./components/Navbar.jsx";
import AuthModal from "./components/AuthModal.jsx";
import { supabase } from "./lib/supabase.js";
import { isGuestModeStored, setGuestMode } from "./lib/guestStorage.js";
import BuildGenerator from "./pages/BuildGenerator.jsx";
import CompatibilityChecker from "./pages/CompatibilityChecker.jsx";
import UpgradeAdvisor from "./pages/UpgradeAdvisor.jsx";
import SavedBuilds from "./pages/SavedBuilds.jsx";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";

function Welcome({ onLogin, onGuest }) {
  return (
    <section className="mx-auto max-w-3xl py-10 text-center sm:py-20">
      <span className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-cyan-500 text-zinc-950 shadow-glow">
        <Cpu size={34} strokeWidth={2.5} />
      </span>
      <h1 className="font-mono text-3xl font-bold tracking-tight sm:text-5xl">
        PCraft<span className="text-emerald-400"> ML</span>
      </h1>
      <p className="mx-auto mt-4 max-w-xl text-base text-zinc-400 sm:text-lg">
        Deterministic PC build advisor and compatibility analyzer. Generate builds, detect bottlenecks, and plan upgrades using classical machine learning.
      </p>
      <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
        <button onClick={onGuest} className="btn-primary px-6 py-3 text-base">
          <FlaskConical size={18} />
          Continue as Guest (Demo Mode)
        </button>
        <button onClick={onLogin} className="btn-ghost px-6 py-3 text-base">
          <LogIn size={18} />
          Login / Register
        </button>
      </div>
      <p className="mt-4 text-xs text-zinc-500">No signup needed to try every build and diagnostic tool.</p>
    </section>
  );
}

export default function App() {
  const [view, setView] = useState("generator");
  const [user, setUser] = useState(null);
  const [isGuest, setIsGuest] = useState(() => isGuestModeStored());
  const [authOpen, setAuthOpen] = useState(false);
  const [authLoading, setAuthLoading] = useState(Boolean(supabase));
  const [apiOnline, setApiOnline] = useState(null); // null = checking
  const [checkerParts, setCheckerParts] = useState(null);
  const [checkerKey, setCheckerKey] = useState(0);

  const sendToChecker = useCallback((parts) => {
    setCheckerParts(parts);
    setCheckerKey((k) => k + 1); // remount so the form is pre-filled with the new parts
    setView("checker");
  }, []);

  // Restore Supabase session + subscribe to auth changes (no-op if unconfigured)
  useEffect(() => {
    if (!supabase) return;
    let active = true;

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (active) setUser(data.session?.user ?? null);
      })
      .catch((err) => console.warn("[auth] getSession failed:", err))
      .finally(() => active && setAuthLoading(false));

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
      if (session?.user) {
        setIsGuest(false);
        setGuestMode(false);
      }
    });

    return () => {
      active = false;
      sub?.subscription?.unsubscribe();
    };
  }, []);

  // Ping backend health once
  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API_URL}/api/health`, { signal: controller.signal })
      .then((r) => r.json())
      .then((d) => setApiOnline(d?.status === "ok"))
      .catch((err) => err.name !== "AbortError" && setApiOnline(false));
    return () => controller.abort();
  }, []);

  const startGuest = useCallback(() => {
    setIsGuest(true);
    setGuestMode(true);
    setAuthOpen(false);
    setView("generator");
  }, []);

  const handleLogout = useCallback(async () => {
    try {
      if (user && supabase) await supabase.auth.signOut();
    } catch (err) {
      console.warn("[auth] signOut failed:", err);
    }
    setUser(null);
    setIsGuest(false);
    setGuestMode(false);
    setView("generator");
  }, [user]);

  const signedIn = Boolean(user) || isGuest;

  return (
    <div className="flex min-h-screen flex-col">
      <Navbar
        activeView={view}
        onNavigate={setView}
        user={user}
        isGuest={isGuest}
        onLoginClick={() => setAuthOpen(true)}
        onLogout={handleLogout}
      />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        {authLoading ? (
          <div className="flex justify-center py-24 text-zinc-500">
            <Loader2 className="animate-spin" />
          </div>
        ) : signedIn ? (
          <>
            {isGuest && (
              <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-4 py-2.5 text-xs text-cyan-200">
                <span className="flex items-center gap-2">
                  <FlaskConical size={14} /> Guest Demo Mode: builds are stored in this browser only.
                </span>
                <button onClick={() => setAuthOpen(true)} className="font-semibold underline-offset-2 hover:underline">
                  Sign in to sync
                </button>
              </div>
            )}
            {/* Kept mounted (just hidden) so form inputs and results survive tab switches */}
            <div className={view === "generator" ? "" : "hidden"}>
              <BuildGenerator user={user} isGuest={isGuest} onSendToChecker={sendToChecker} />
            </div>
            <div className={view === "checker" ? "" : "hidden"}>
              <CompatibilityChecker key={checkerKey} initialParts={checkerParts} />
            </div>
            <div className={view === "upgrade" ? "" : "hidden"}>
              <UpgradeAdvisor />
            </div>
            {/* Mounted only while visible so it re-fetches fresh saved builds every time */}
            {view === "saved" && (
              <SavedBuilds user={user} isGuest={isGuest} onNavigate={setView} onSendToChecker={sendToChecker} />
            )}
          </>
        ) : (
          <Welcome onLogin={() => setAuthOpen(true)} onGuest={startGuest} />
        )}
      </main>

      <footer className="border-t border-zinc-800 px-4 py-6 text-center text-xs text-zinc-500">
        <div className="mx-auto max-w-4xl">
          <p className="mb-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
            Algorithmic & Dataset References
          </p>
          <ul className="space-y-1 text-[11px] leading-relaxed text-zinc-500">
            <li>
              Liu, F. T., Ting, K. M., & Zhou, Z. H. (2008). <em>Isolation Forest</em>. In 2008 Eighth IEEE International Conference on Data Mining (ICDM), pp. 413–422.
            </li>
            <li>
              Breiman, L. (2001). <em>Random Forests</em>. Machine Learning, 45(1), 5–32. (FSN Component Classification).
            </li>
            <li>
              Friedman, J. H. (2001). <em>Greedy Function Approximation: A Gradient Boosting Machine</em>. Annals of Statistics, 29(5), 1189–1232.
            </li>
            <li>
              Dataset: Curated Philippine Retail PC Hardware Catalog (76 verified components in PHP) & Synthetic Build Benchmark Dataset (n = 2,500; 80/20 split).
            </li>
          </ul>

          <div className="mt-4 border-t border-zinc-800/70 pt-3">
            <span className="inline-flex items-center gap-2">
              <Server size={12} />
              API:{" "}
              <span
                className={
                  apiOnline === null ? "text-zinc-400" : apiOnline ? "text-emerald-400" : "text-red-400"
                }
              >
                {apiOnline === null ? "checking…" : apiOnline ? "online" : "offline"}
              </span>
              <span className="text-zinc-700">|</span>
              PCraft Classical ML Engine
            </span>
          </div>
        </div>
      </footer>

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onGuest={startGuest}
        onAuthenticated={(u) => {
          setUser(u);
          setIsGuest(false);
          setGuestMode(false);
        }}
      />
    </div>
  );
}
