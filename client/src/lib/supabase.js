import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

const PLACEHOLDERS = new Set(["", "your_supabase_url", "your_supabase_anon_key"]);

function isValidUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

export const isSupabaseConfigured =
  Boolean(url && anonKey) && !PLACEHOLDERS.has(url) && !PLACEHOLDERS.has(anonKey) && isValidUrl(url);

/**
 * The Supabase client, or `null` when env keys are missing/placeholders.
 * Callers must always check `isSupabaseConfigured` (or null-check) so
 * Guest Demo Mode keeps working without any backend auth.
 */
let client = null;

if (isSupabaseConfigured) {
  try {
    client = createClient(url, anonKey);
  } catch (err) {
    console.warn("[supabase] Failed to initialize client, falling back to Guest Demo Mode:", err);
  }
} else {
  console.info("[supabase] Env keys not configured. Auth is disabled; Guest Demo Mode is available.");
}

export const supabase = client;
