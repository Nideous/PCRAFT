import { useState } from "react";
import { Cpu, Sparkles, ShieldCheck, ArrowUpCircle, Bookmark, Menu, X, LogIn, LogOut, UserCircle } from "lucide-react";

export const NAV_ITEMS = [
  { id: "generator", label: "AI Build Assistant", short: "Build a PC", icon: Sparkles },
  { id: "checker", label: "Compatibility & Bottleneck", short: "Compatibility", icon: ShieldCheck },
  { id: "upgrade", label: "Upgrade Advisor", short: "Upgrades", icon: ArrowUpCircle },
  { id: "saved", label: "Saved Builds", short: "Saved", icon: Bookmark },
];

export default function Navbar({ activeView, onNavigate, user, isGuest, onLoginClick, onLogout }) {
  const [open, setOpen] = useState(false);
  const signedIn = Boolean(user) || isGuest;
  const displayName = user?.email ?? (isGuest ? "Guest (Demo)" : "");

  const go = (id) => {
    onNavigate(id);
    setOpen(false);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-zinc-800 bg-zinc-950/80 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        {/* Logo */}
        <button
          onClick={() => go("generator")}
          className="flex items-center gap-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 rounded-lg"
          aria-label="PCraft AI home"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-cyan-500 text-zinc-950 shadow-glow">
            <Cpu size={20} strokeWidth={2.5} />
          </span>
          <span className="font-mono text-lg font-bold tracking-tight">
            PCraft<span className="text-emerald-400"> AI</span>
          </span>
        </button>

        {/* Desktop nav */}
        {signedIn && (
          <nav className="hidden items-center gap-1 lg:flex" aria-label="Main">
            {NAV_ITEMS.map(({ id, short, icon: Icon }) => {
              const active = activeView === id;
              return (
                <button
                  key={id}
                  onClick={() => go(id)}
                  aria-current={active ? "page" : undefined}
                  className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition ${
                    active
                      ? "bg-emerald-500/10 text-emerald-300 ring-1 ring-emerald-500/40"
                      : "text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100"
                  }`}
                >
                  <Icon size={16} />
                  {short}
                </button>
              );
            })}
          </nav>
        )}

        {/* Desktop user area */}
        <div className="hidden items-center gap-3 lg:flex">
          {signedIn ? (
            <>
              <span className="flex max-w-[14rem] items-center gap-2 truncate rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300">
                <UserCircle size={16} className={isGuest ? "text-cyan-400" : "text-emerald-400"} />
                <span className="truncate">{displayName}</span>
              </span>
              <button onClick={onLogout} className="btn-ghost !px-3 !py-2" title={isGuest ? "Exit demo" : "Sign out"}>
                <LogOut size={16} />
                {isGuest ? "Exit" : "Sign out"}
              </button>
            </>
          ) : (
            <button onClick={onLoginClick} className="btn-primary">
              <LogIn size={16} />
              Login / Register
            </button>
          )}
        </div>

        {/* Mobile toggle */}
        <button
          className="rounded-lg p-2 text-zinc-300 hover:bg-zinc-800 lg:hidden"
          onClick={() => setOpen((v) => !v)}
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
        >
          {open ? <X size={22} /> : <Menu size={22} />}
        </button>
      </div>

      {/* Mobile drawer */}
      {open && (
        <div className="border-t border-zinc-800 bg-zinc-950 lg:hidden">
          <div className="mx-auto max-w-7xl space-y-1 px-4 py-3 sm:px-6">
            {signedIn &&
              NAV_ITEMS.map(({ id, label, icon: Icon }) => {
                const active = activeView === id;
                return (
                  <button
                    key={id}
                    onClick={() => go(id)}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left text-sm font-medium ${
                      active ? "bg-emerald-500/10 text-emerald-300" : "text-zinc-300 hover:bg-zinc-800"
                    }`}
                  >
                    <Icon size={18} />
                    {label}
                  </button>
                );
              })}

            <div className="border-t border-zinc-800 pt-3">
              {signedIn ? (
                <div className="flex items-center justify-between gap-3">
                  <span className="flex min-w-0 items-center gap-2 text-xs text-zinc-400">
                    <UserCircle size={16} className={isGuest ? "text-cyan-400" : "text-emerald-400"} />
                    <span className="truncate">{displayName}</span>
                  </span>
                  <button
                    onClick={() => {
                      setOpen(false);
                      onLogout();
                    }}
                    className="btn-ghost !px-3 !py-2"
                  >
                    <LogOut size={16} />
                    {isGuest ? "Exit" : "Sign out"}
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => {
                    setOpen(false);
                    onLoginClick();
                  }}
                  className="btn-primary w-full"
                >
                  <LogIn size={16} />
                  Login / Register
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
