const MODE_KEY = "pcraft_guest_mode";
const BUILDS_KEY = "pcraft_guest_builds";

function safeParse(raw, fallback) {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function isGuestModeStored() {
  try {
    return localStorage.getItem(MODE_KEY) === "true";
  } catch {
    return false;
  }
}

export function setGuestMode(enabled) {
  try {
    if (enabled) localStorage.setItem(MODE_KEY, "true");
    else localStorage.removeItem(MODE_KEY);
  } catch {
    /* storage unavailable (private mode); guest mode still works in-memory */
  }
}

export function getGuestBuilds() {
  try {
    const builds = safeParse(localStorage.getItem(BUILDS_KEY), []);
    return Array.isArray(builds) ? builds : [];
  } catch {
    return [];
  }
}

export function saveGuestBuild(build) {
  const entry = {
    ...build,
    id: build.id || `guest_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    saved_at: new Date().toISOString(),
  };
  try {
    localStorage.setItem(BUILDS_KEY, JSON.stringify([entry, ...getGuestBuilds()]));
  } catch (err) {
    console.warn("[guestStorage] Could not save build:", err);
  }
  return entry;
}

export function deleteGuestBuild(id) {
  try {
    localStorage.setItem(BUILDS_KEY, JSON.stringify(getGuestBuilds().filter((b) => b.id !== id)));
  } catch (err) {
    console.warn("[guestStorage] Could not delete build:", err);
  }
}
