import { useEffect, useState } from "react";
import { X, Mail, Lock, Loader2, AlertCircle, CheckCircle2, FlaskConical, Cpu } from "lucide-react";
import { supabase, isSupabaseConfigured } from "../lib/supabase.js";

export default function AuthModal({ open, onClose, onGuest, onAuthenticated }) {
  const [mode, setMode] = useState("login"); // "login" | "register"
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    setInfo("");
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const switchMode = (next) => {
    setMode(next);
    setError("");
    setInfo("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setInfo("");

    if (!supabase) {
      setError("Authentication isn't configured on this deployment. Please continue as Guest.");
      return;
    }
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      setError("Please enter a valid email address.");
      return;
    }
    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }

    setLoading(true);
    try {
      if (mode === "login") {
        const { data, error: err } = await supabase.auth.signInWithPassword({ email, password });
        if (err) throw err;
        onAuthenticated?.(data.user);
        onClose();
      } else {
        const { data, error: err } = await supabase.auth.signUp({ email, password });
        if (err) throw err;
        if (data.session) {
          onAuthenticated?.(data.user);
          onClose();
        } else {
          setInfo("Account created! Check your email to confirm, then log in.");
          setMode("login");
        }
      }
    } catch (err) {
      setError(err?.message || "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      role="dialog"
      aria-modal="true"
      aria-label="Login or register"
    >
      <div className="card max-h-[95vh] w-full max-w-md overflow-y-auto rounded-b-none p-6 shadow-2xl sm:rounded-b-xl">
        <div className="mb-5 flex items-start justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-cyan-500 text-zinc-950">
              <Cpu size={22} strokeWidth={2.5} />
            </span>
            <div>
              <h2 className="text-lg font-bold">{mode === "login" ? "Welcome back" : "Create your account"}</h2>
              <p className="text-xs text-zinc-400">Save builds to your account</p>
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100" aria-label="Close">
            <X size={20} />
          </button>
        </div>

        {/* Prominent guest option */}
        <button
          onClick={onGuest}
          className="group mb-4 flex w-full items-center gap-3 rounded-xl border border-cyan-500/40 bg-cyan-500/10 p-4 text-left transition hover:border-cyan-400 hover:bg-cyan-500/15"
        >
          <FlaskConical className="shrink-0 text-cyan-400" size={24} />
          <span>
            <span className="block text-sm font-semibold text-cyan-300">Continue as Guest (Demo Mode)</span>
            <span className="block text-xs text-zinc-400">
              Try every build and diagnostic tool instantly. Builds are saved locally in this browser.
            </span>
          </span>
        </button>

        <div className="my-4 flex items-center gap-3 text-xs uppercase tracking-wider text-zinc-500">
          <span className="h-px flex-1 bg-zinc-800" />
          or use email
          <span className="h-px flex-1 bg-zinc-800" />
        </div>

        {!isSupabaseConfigured && (
          <div className="mb-4 flex gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
            <AlertCircle size={16} className="mt-0.5 shrink-0" />
            Supabase isn't configured, so email login is disabled. Guest Demo Mode works fully.
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3" noValidate>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-zinc-400">Email</span>
            <div className="relative">
              <Mail size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
              <input
                type="email"
                autoComplete="email"
                className="input !pl-9"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={loading}
              />
            </div>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-zinc-400">Password</span>
            <div className="relative">
              <Lock size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
              <input
                type="password"
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                className="input !pl-9"
                placeholder="At least 6 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={loading}
              />
            </div>
          </label>

          {error && (
            <p className="flex gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300" role="alert">
              <AlertCircle size={16} className="mt-0.5 shrink-0" />
              {error}
            </p>
          )}
          {info && (
            <p className="flex gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-300">
              <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
              {info}
            </p>
          )}

          <button type="submit" className="btn-primary w-full" disabled={loading || !isSupabaseConfigured}>
            {loading && <Loader2 size={16} className="animate-spin" />}
            {mode === "login" ? "Log in" : "Create account"}
          </button>
        </form>

        <p className="mt-4 text-center text-xs text-zinc-400">
          {mode === "login" ? "New to PCraft?" : "Already have an account?"}{" "}
          <button
            type="button"
            onClick={() => switchMode(mode === "login" ? "register" : "login")}
            className="font-medium text-emerald-400 hover:underline"
          >
            {mode === "login" ? "Register" : "Log in"}
          </button>
        </p>
      </div>
    </div>
  );
}
