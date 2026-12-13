import { readFile } from "node:fs/promises";

// ---------------------------------------------------------------------------
// Parts dataset loader
//   1. Reads the `components` table from Supabase (if SUPABASE_URL and
//      SUPABASE_ANON_KEY are set on the server).
//   2. Falls back to the bundled server/data/components.json, so the app
//      never breaks if Supabase is unreachable.
// ---------------------------------------------------------------------------
const CACHE_TTL_MS = 10 * 60 * 1000;
let cache = null;

const isPlaceholder = (v) => !v || /^your_/i.test(v);

export async function getCatalog() {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache;

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY;
  let items = null;
  let source = "local";

  if (!isPlaceholder(url) && !isPlaceholder(key)) {
    try {
      const res = await fetch(`${url.replace(/\/+$/, "")}/rest/v1/components?select=*&order=category,price_php`, {
        headers: { apikey: key, Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok) {
        const rows = await res.json();
        if (Array.isArray(rows) && rows.length > 0) {
          items = rows.map((r) => ({ ...r, price_php: Number(r.price_php) }));
          source = "supabase";
        } else {
          console.warn("[catalog] Supabase components table is empty. Using local dataset.");
        }
      } else {
        console.warn(`[catalog] Supabase returned ${res.status}. Using local dataset.`);
      }
    } catch (err) {
      console.warn(`[catalog] Could not reach Supabase (${err?.message}). Using local dataset.`);
    }
  }

  if (!items) {
    items = JSON.parse(await readFile(new URL("./data/components.json", import.meta.url), "utf8"));
  }

  cache = { items, source, at: Date.now() };
  console.log(`[catalog] Loaded ${items.length} parts from ${source}`);
  return cache;
}

// ---------------------------------------------------------------------------
// Matching free text ("AMD Ryzen 5 5600") to a dataset entry
// ---------------------------------------------------------------------------
const tokens = (s) =>
  String(s ?? "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

export function matchPart(text, category, items) {
  const ut = tokens(text);
  if (ut.length < 2) return null;
  const uset = new Set(ut);

  const scored = [];
  for (const item of items) {
    if (category && item.category !== category) continue;
    const ct = tokens(item.name);
    const cset = new Set(ct);
    const catCov = ct.filter((t) => uset.has(t)).length / ct.length;
    const userCov = ut.filter((t) => cset.has(t)).length / ut.length;
    scored.push({ item, catCov, score: Math.max(catCov, userCov) });
  }
  if (!scored.length) return null;

  const best = Math.max(...scored.map((s) => s.score));
  if (best < 0.8) return null;

  const top = scored.filter((s) => Math.abs(s.score - best) < 1e-9);
  if (top.length === 1) return top[0].item;

  // Tie: only accept if exactly one entry is fully covered by the user's text
  const full = top.filter((s) => s.catCov === 1);
  return full.length === 1 ? full[0].item : null;
}

const CATEGORY_ALIASES = {
  cpu: "CPU",
  processor: "CPU",
  gpu: "GPU",
  graphics: "GPU",
  "graphics card": "GPU",
  motherboard: "Motherboard",
  mobo: "Motherboard",
  mb: "Motherboard",
  ram: "RAM",
  memory: "RAM",
  storage: "Storage",
  ssd: "Storage",
  psu: "PSU",
  "power supply": "PSU",
  case: "Case",
};

export const normalizeCategory = (key) => CATEGORY_ALIASES[String(key).trim().toLowerCase()] ?? null;

/** Matches a { CPU: "...", GPU: "..." } object against the dataset. */
export function matchParts(parts, items) {
  const matched = {};
  const unmatched = [];
  if (!parts || typeof parts !== "object" || Array.isArray(parts)) return { matched, unmatched };

  for (const [key, value] of Object.entries(parts)) {
    const category = normalizeCategory(key);
    if (!category || typeof value !== "string" || !value.trim()) continue;
    const item = matchPart(value, category, items);
    if (item) matched[category] = item;
    else unmatched.push(`${category}: ${value}`);
  }
  return { matched, unmatched };
}

// ---------------------------------------------------------------------------
// Rules engine: deterministic compatibility checks using dataset facts
// ---------------------------------------------------------------------------
const OTHER_COMPONENTS_WATTS = 100; // motherboard, RAM, storage, fans
const PSU_HEADROOM = 1.25; // recommend 25% above estimated draw

export function runRules(sel) {
  const warnings = [];
  const { CPU, GPU, Motherboard: MB, RAM, PSU, Case } = sel;
  let checks = 0;

  if (CPU && MB) {
    checks++;
    if (CPU.socket !== MB.socket) {
      warnings.push(
        `Socket mismatch: ${CPU.name} uses the ${CPU.socket} socket, but ${MB.name} is an ${MB.socket} board.`
      );
    }
  }

  if (MB && RAM) {
    checks++;
    if (MB.memory_type !== RAM.memory_type) {
      warnings.push(`Memory mismatch: ${MB.name} supports ${MB.memory_type}, but ${RAM.name} is ${RAM.memory_type}.`);
    }
  }

  if (CPU && RAM) {
    checks++;
    const supported = String(CPU.memory_type).split("/");
    if (!supported.includes(RAM.memory_type)) {
      warnings.push(`${CPU.name} only supports ${CPU.memory_type} memory, but ${RAM.name} is ${RAM.memory_type}.`);
    }
  }

  let power = null;
  if (CPU && GPU) {
    power = (CPU.tdp_w || 0) + (GPU.tdp_w || 0) + OTHER_COMPONENTS_WATTS;
  }

  if (power && PSU) {
    checks++;
    const watts = PSU.wattage_w;
    if (watts < power) {
      warnings.push(
        `Power supply too small: estimated peak draw is about ${power}W, but ${PSU.name} only delivers ${watts}W.`
      );
    } else if (watts < power * PSU_HEADROOM) {
      warnings.push(
        `Low power headroom: estimated draw is about ${power}W on a ${watts}W supply. Aim for about ${Math.ceil(
          (power * PSU_HEADROOM) / 50
        ) * 50}W or more.`
      );
    }
  }

  if (MB && Case) {
    checks++;
    const supported = String(Case.supported_form_factors).split(",");
    if (!supported.includes(MB.form_factor)) {
      warnings.push(`${Case.name} cannot fit an ${MB.form_factor} motherboard (${MB.name}).`);
    }
  }

  if (GPU && Case) {
    checks++;
    if (GPU.gpu_length_mm > Case.max_gpu_length_mm) {
      warnings.push(
        `${GPU.name} (about ${GPU.gpu_length_mm}mm) may not fit in ${Case.name} (max about ${Case.max_gpu_length_mm}mm).`
      );
    }
  }

  return { warnings, power_estimate_watts: power, checks_run: checks };
}

// ---------------------------------------------------------------------------
// Prompt helpers
// ---------------------------------------------------------------------------
const CATEGORY_ORDER = ["CPU", "GPU", "Motherboard", "RAM", "Storage", "PSU", "Case"];

function describe(i) {
  switch (i.category) {
    case "CPU":
      return `${i.name} | socket ${i.socket} | memory ${i.memory_type} | ${i.tdp_w}W TDP | PHP ${i.price_php}`;
    case "GPU":
      return `${i.name} | ${i.tdp_w}W | ~${i.gpu_length_mm}mm long | PHP ${i.price_php}`;
    case "Motherboard":
      return `${i.name} | socket ${i.socket} | ${i.memory_type} | ${i.form_factor}${/wifi/i.test(i.name) ? " | Wi-Fi" : ""} | PHP ${i.price_php}`;
    case "PSU":
      return `${i.name} | ${i.wattage_w}W | PHP ${i.price_php}`;
    case "Case":
      return `${i.name} | fits ${i.supported_form_factors} | max GPU ~${i.max_gpu_length_mm}mm | PHP ${i.price_php}`;
    default:
      return `${i.name} | PHP ${i.price_php}`;
  }
}

export function catalogForPrompt(items, categories = CATEGORY_ORDER) {
  return categories
    .map((cat) => {
      const rows = items.filter((i) => i.category === cat).map(describe);
      return rows.length ? `[${cat}]\n${rows.join("\n")}` : "";
    })
    .filter(Boolean)
    .join("\n\n");
}

export function factsForPrompt(matched) {
  return Object.values(matched)
    .map((i) => `${i.category}: ${describe(i)}`)
    .join("\n");
}

// ---------------------------------------------------------------------------
// Post-process an AI-generated build against the dataset
// ---------------------------------------------------------------------------
export function enrichBuild(build, items) {
  const sel = {};
  const dataNotes = [];

  build.components = build.components.map((c) => {
    const item = matchPart(c.model_name, c.category, items);
    if (item) {
      sel[c.category] = item;
      return {
        ...c,
        model_name: item.name,
        specs_summary: item.specs || c.specs_summary,
        estimated_price: item.price_php,
        source: "dataset",
      };
    }
    dataNotes.push(`${c.model_name} is not in our parts dataset, so its price and specs are AI estimates.`);
    return { ...c, source: "ai_estimate" };
  });

  const rules = runRules(sel);
  build.total_estimated_price =
    Math.round(build.components.reduce((s, c) => s + (Number(c.estimated_price) || 0), 0) * 100) / 100;

  build.compatibility_warnings = [...rules.warnings, ...(build.compatibility_warnings || [])];
  if (rules.warnings.length > 0) build.compatibility_status = "Warning";
  build.data_notes = dataNotes;
  build.rules_checks_run = rules.checks_run;
  return build;
}
