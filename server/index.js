import "dotenv/config";
import express from "express";
import cors from "cors";
import { GoogleGenAI, Type } from "@google/genai";
import {
  getCatalog,
  catalogForPrompt,
  factsForPrompt,
  matchPart,
  matchParts,
  normalizeCategory,
  runRules,
  enrichBuild,
} from "./catalog.js";

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
const PORT = process.env.PORT || 5000;
const CLIENT_URL = process.env.CLIENT_URL || "http://localhost:5173";
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const PRIMARY_MODEL = process.env.PRIMARY_MODEL || "gemini-4-hydrogen";
const FALLBACK_MODEL = process.env.FALLBACK_MODEL || "gemini-3.5-flash-lite";

const REQUIRED_CATEGORIES = ["CPU", "GPU", "Motherboard", "RAM", "Storage", "PSU", "Case"];

if (!GEMINI_API_KEY || GEMINI_API_KEY === "your_gemini_api_key_here") {
  console.warn("[config] WARNING: GEMINI_API_KEY is not set. AI endpoints will fail until it is.");
}

const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY });

// ---------------------------------------------------------------------------
// Response schemas (Gemini structured output)
// ---------------------------------------------------------------------------
const str = (description) => ({ type: Type.STRING, description });
const num = (description) => ({ type: Type.NUMBER, description });

const buildSchema = {
  type: Type.OBJECT,
  properties: {
    build_name: str("A catchy name for this build"),
    total_estimated_price: num("Sum of all component prices in the requested currency"),
    components: {
      type: Type.ARRAY,
      minItems: "7",
      maxItems: "7",
      description: "Exactly 7 components: CPU, GPU, Motherboard, RAM, Storage, PSU, Case",
      items: {
        type: Type.OBJECT,
        properties: {
          category: { type: Type.STRING, enum: REQUIRED_CATEGORIES },
          model_name: str("Specific product model name"),
          specs_summary: str("Short summary of key specs"),
          estimated_price: num("Estimated price in the requested currency"),
          reason: str("Why this part was chosen for the user's goals"),
        },
        required: ["category", "model_name", "specs_summary", "estimated_price", "reason"],
        propertyOrdering: ["category", "model_name", "specs_summary", "estimated_price", "reason"],
      },
    },
    compatibility_status: { type: Type.STRING, enum: ["Compatible", "Warning"] },
    compatibility_warnings: { type: Type.ARRAY, items: { type: Type.STRING } },
    bottleneck_analysis: str("CPU/GPU balance analysis"),
    estimated_performance: str("Expected performance for the stated use case (e.g. FPS, render times)"),
  },
  required: [
    "build_name",
    "total_estimated_price",
    "components",
    "compatibility_status",
    "compatibility_warnings",
    "bottleneck_analysis",
    "estimated_performance",
  ],
  propertyOrdering: [
    "build_name",
    "total_estimated_price",
    "components",
    "compatibility_status",
    "compatibility_warnings",
    "bottleneck_analysis",
    "estimated_performance",
  ],
};

const analyzeSchema = {
  type: Type.OBJECT,
  properties: {
    compatibility_status: { type: Type.STRING, enum: ["Compatible", "Warning"] },
    compatibility_warnings: { type: Type.ARRAY, items: { type: Type.STRING } },
    bottleneck_analysis: str("CPU-GPU bottleneck analysis including an estimated bottleneck percentage"),
    power_estimate_watts: num("Estimated peak system power draw in watts"),
    recommendations: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: [
    "compatibility_status",
    "compatibility_warnings",
    "bottleneck_analysis",
    "power_estimate_watts",
    "recommendations",
  ],
  propertyOrdering: [
    "compatibility_status",
    "compatibility_warnings",
    "bottleneck_analysis",
    "power_estimate_watts",
    "recommendations",
  ],
};

const upgradeSchema = {
  type: Type.OBJECT,
  properties: {
    recommended_upgrade: {
      type: Type.OBJECT,
      properties: {
        category: str("Component category, e.g. GPU, CPU, RAM, Storage, PSU"),
        model_name: str("Specific recommended product"),
        estimated_price: num("Estimated price in the user's currency"),
      },
      required: ["category", "model_name", "estimated_price"],
      propertyOrdering: ["category", "model_name", "estimated_price"],
    },
    expected_gain: str("Expected real-world improvement from this upgrade"),
    bottleneck_notes: str("Any bottlenecks or compatibility concerns with the current system"),
    alternative_option: str("A viable alternative upgrade path"),
  },
  required: ["recommended_upgrade", "expected_gain", "bottleneck_notes", "alternative_option"],
  propertyOrdering: ["recommended_upgrade", "expected_gain", "bottleneck_notes", "alternative_option"],
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const isNonEmptyString = (v, max = 500) => typeof v === "string" && v.trim().length > 0 && v.length <= max;
const toText = (v) => (typeof v === "string" ? v : JSON.stringify(v, null, 2));

function isRateLimited(err) {
  const status = err?.status ?? err?.code;
  const msg = String(err?.message ?? "");
  return (
    status === 429 ||
    status === 503 ||
    /RESOURCE_EXHAUSTED|rate.?limit|quota|overloaded|UNAVAILABLE/i.test(msg)
  );
}

const CALL_TIMEOUT_MS = 25000; // fail fast so we can fall back well before the browser gives up

function isTimeout(err) {
  return (
    err?.name === "TimeoutError" ||
    err?.name === "AbortError" ||
    /timed out|timeout|aborted/i.test(String(err?.message ?? ""))
  );
}

function isModelUnavailable(err) {
  const status = err?.status ?? err?.code;
  return status === 404 || /not found|is not supported/i.test(String(err?.message ?? ""));
}

async function callGemini(model, prompt, schema, systemInstruction) {
  const response = await ai.models.generateContent({
    model,
    contents: prompt,
    config: {
      systemInstruction,
      responseMimeType: "application/json",
      responseSchema: schema,
      temperature: 0.4,
      httpOptions: { timeout: CALL_TIMEOUT_MS },
      abortSignal: AbortSignal.timeout(CALL_TIMEOUT_MS),
    },
  });
  const text = response.text;
  if (!text) throw new Error("Empty response from model");
  try {
    return JSON.parse(text);
  } catch {
    // Some models wrap JSON in code fences despite the mime type
    return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, "").trim());
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Retries a model a few times with a short backoff when Google is busy (503) or rate-limiting (429). */
async function callWithRetry(model, prompt, schema, systemInstruction, label, attempts = 2) {
  for (let i = 1; i <= attempts; i++) {
    try {
      return await callGemini(model, prompt, schema, systemInstruction);
    } catch (err) {
      if (!(isRateLimited(err) || isTimeout(err)) || i === attempts) throw err;
      const wait = 1500 * i;
      console.warn(`[${label}] ${model} attempt ${i} failed (${err?.status ?? "n/a"}). Retrying in ${wait}ms`);
      await sleep(wait);
    }
  }
}

/** Tries the primary model (with retries), then falls back if rate-limited / unavailable. */
async function generateStructured({ prompt, schema, systemInstruction, label }) {
  try {
    console.log(`[${label}] Calling primary model: ${PRIMARY_MODEL}`);
    return await callWithRetry(PRIMARY_MODEL, prompt, schema, systemInstruction, label, 1);
  } catch (err) {
    if (isRateLimited(err) || isModelUnavailable(err) || isTimeout(err)) {
      console.warn(
        `[${label}] Primary model failed (${err?.status ?? "n/a"}: ${String(err?.message).slice(0, 120)}). ` +
          `Falling back to ${FALLBACK_MODEL}`
      );
      return await callWithRetry(FALLBACK_MODEL, prompt, schema, systemInstruction, label, 2);
    }
    throw err;
  }
}

function mapAiError(err) {
  if (err instanceof HttpError) return err;
  // Log the real cause server-side so wrong keys / model names are easy to diagnose
  console.error(`[ai-error] status=${err?.status ?? "n/a"} name=${err?.name} message=${String(err?.message).slice(0, 300)}`);
  if (err instanceof SyntaxError) return new HttpError(502, "AI returned malformed JSON. Please try again.");
  if (isTimeout(err)) {
    return new HttpError(504, "The AI took too long to answer. Please try again.");
  }
  if (err?.status === 503 || /UNAVAILABLE|overloaded|high demand/i.test(String(err?.message))) {
    return new HttpError(503, "Google's AI is busy right now. Please wait a few seconds and try again.");
  }
  if (isRateLimited(err)) return new HttpError(429, "AI service is rate-limited. Please retry shortly.");
  if (err?.status === 401 || err?.status === 403 || /API key|API_KEY_INVALID|PERMISSION_DENIED/i.test(String(err?.message))) {
    return new HttpError(500, "AI service authentication failed. Check GEMINI_API_KEY on the server.");
  }
  return new HttpError(502, "AI service error. Please try again.");
}

const SYSTEM_BASE =
  "You are PCraft AI, an expert PC hardware advisor. Use realistic, currently available consumer parts " +
  "and sensible market prices. Be accurate about CPU sockets (AM4, AM5, LGA1700, LGA1851), memory type " +
  "(DDR4 vs DDR5), PSU wattage, and case form factors. Respond only with JSON matching the schema.";

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------
const app = express();
app.use(cors({ origin: CLIENT_URL }));
app.use(express.json({ limit: "100kb" }));
app.use((req, _res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl}`);
  next();
});

// 1. Health
app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

// Parts dataset (read-only), handy for demos: /api/components?category=GPU
app.get("/api/components", async (req, res, next) => {
  try {
    const catalog = await getCatalog();
    const category = req.query.category ? normalizeCategory(String(req.query.category)) : null;
    const components = category ? catalog.items.filter((i) => i.category === category) : catalog.items;
    res.json({ source: catalog.source, count: components.length, components });
  } catch (err) {
    next(err);
  }
});

// 2. Generate build
app.post("/api/generate-build", async (req, res, next) => {
  try {
    const { budget, currency = "USD", useCase, preferences = "" } = req.body ?? {};

    const budgetNum = Number(budget);
    if (!Number.isFinite(budgetNum) || budgetNum <= 0) {
      throw new HttpError(400, "`budget` must be a positive number.");
    }
    if (!isNonEmptyString(currency, 10)) throw new HttpError(400, "`currency` must be a short string (e.g. USD).");
    if (!isNonEmptyString(useCase)) throw new HttpError(400, "`useCase` is required (e.g. '1440p gaming').");
    if (preferences && !(typeof preferences === "string" || typeof preferences === "object")) {
      throw new HttpError(400, "`preferences` must be a string or object.");
    }

    const catalog = await getCatalog();

    const prompt =
      `Design a complete PC build using ONLY parts from the catalog below.\n` +
      `Budget: ${budgetNum} ${currency}\n` +
      `Primary use case: ${useCase}\n` +
      `Preferences: ${preferences ? toText(preferences) : "none"}\n\n` +
      `Rules:\n` +
      `- Return exactly 7 components: CPU, GPU, Motherboard, RAM, Storage, PSU, Case (one each).\n` +
      `- Choose every part from the catalog and copy its name EXACTLY as written (the text before the first "|").\n` +
      `- Catalog prices are in PHP. The total of your parts must not exceed the budget.\n` +
      `- CPU socket must equal the motherboard socket. RAM type must match the motherboard and be supported by the CPU.\n` +
      `- PSU wattage must be at least 1.25 x (CPU TDP + GPU TDP + 100W).\n` +
      `- The case must fit the motherboard form factor and the GPU length.\n` +
      `- Follow the stated preferences (for example Wi-Fi, NVIDIA GPU, white, compact) whenever the catalog allows.\n` +
      `- Set compatibility_status to "Warning" only if there is a real concern, and list it.\n\n` +
      `PARTS CATALOG:\n${catalogForPrompt(catalog.items)}`;

    const build = await generateStructured({
      prompt,
      schema: buildSchema,
      systemInstruction: SYSTEM_BASE,
      label: "generate-build",
    });

    // Post-validate the structure
    const comps = Array.isArray(build.components) ? build.components : [];
    const present = new Set(comps.map((c) => c.category));
    const missing = REQUIRED_CATEGORIES.filter((c) => !present.has(c));
    if (comps.length !== 7 || missing.length) {
      throw new HttpError(502, `AI build was incomplete (missing: ${missing.join(", ") || "n/a"}). Please retry.`);
    }

    // Check every part against the dataset: real prices/specs + rule-based compatibility
    enrichBuild(build, catalog.items);
    build.dataset_source = catalog.source;

    console.log(`[generate-build] OK: "${build.build_name}" (${build.total_estimated_price} ${currency})`);
    res.json(build);
  } catch (err) {
    next(mapAiError(err));
  }
});

// 3. Analyze parts
app.post("/api/analyze-parts", async (req, res, next) => {
  try {
    const { parts } = req.body ?? {};
    const isArray = Array.isArray(parts);
    const isObject = parts && typeof parts === "object" && !isArray;
    if (!(isArray ? parts.length > 0 : isObject && Object.keys(parts).length > 0)) {
      throw new HttpError(400, "`parts` must be a non-empty object or array of selected PC parts.");
    }

    const catalog = await getCatalog();
    const { matched, unmatched } = matchParts(parts, catalog.items);
    const rules = runRules(matched);

    const prompt =
      `Analyze this PC parts selection:\n${toText(parts)}\n\n` +
      (Object.keys(matched).length
        ? `Verified specs from our parts dataset (treat these as facts):\n${factsForPrompt(matched)}\n\n`
        : "") +
      (rules.warnings.length
        ? `Our rules engine already found these issues. Do NOT repeat them in compatibility_warnings; ` +
          `use them to write specific fix recommendations:\n- ${rules.warnings.join("\n- ")}\n\n`
        : "") +
      `Check and report on:\n` +
      `1. CPU/motherboard socket compatibility (AM4, AM5, LGA1700, LGA1851).\n` +
      `2. DDR4 vs DDR5 compatibility between RAM, motherboard and CPU.\n` +
      `3. PSU wattage headroom (recommend ~20-30% above estimated peak draw).\n` +
      `4. Case form-factor clearance (motherboard size, GPU length, cooler height if given).\n` +
      `5. CPU-GPU bottleneck percentage (include a numeric estimate in bottleneck_analysis).\n` +
      `Issues already listed above must not be repeated; put only ADDITIONAL concerns in compatibility_warnings. ` +
      `If parts are missing, analyze what is provided and note the gaps in recommendations. ` +
      `Set compatibility_status to "Warning" if any issue exists, otherwise "Compatible".`;

    const result = await generateStructured({
      prompt,
      schema: analyzeSchema,
      systemInstruction: SYSTEM_BASE,
      label: "analyze-parts",
    });

    // Merge rule-based findings (dataset facts) with the AI's additional notes
    result.compatibility_warnings = [...rules.warnings, ...(result.compatibility_warnings || [])];
    if (rules.warnings.length > 0) result.compatibility_status = "Warning";
    if (rules.power_estimate_watts) result.power_estimate_watts = rules.power_estimate_watts;
    result.dataset_matched = Object.keys(matched);
    result.dataset_unmatched = unmatched;
    result.rules_checks_run = rules.checks_run;
    result.dataset_source = catalog.source;

    console.log(`[analyze-parts] OK: ${result.compatibility_status}, ~${result.power_estimate_watts}W`);
    res.json(result);
  } catch (err) {
    next(mapAiError(err));
  }
});

// 4. Upgrade advice
app.post("/api/upgrade-advice", async (req, res, next) => {
  try {
    const { currentSpecs, upgradeBudget, goal, currency = "USD" } = req.body ?? {};
    if (!isNonEmptyString(currency, 10)) throw new HttpError(400, "`currency` must be a short string (e.g. PHP).");

    const hasSpecs =
      (typeof currentSpecs === "string" && currentSpecs.trim().length > 0) ||
      (currentSpecs && typeof currentSpecs === "object" && Object.keys(currentSpecs).length > 0);
    if (!hasSpecs) throw new HttpError(400, "`currentSpecs` must be a non-empty string or object.");

    const budgetNum = Number(upgradeBudget);
    if (!Number.isFinite(budgetNum) || budgetNum <= 0) {
      throw new HttpError(400, "`upgradeBudget` must be a positive number.");
    }
    if (!isNonEmptyString(goal)) throw new HttpError(400, "`goal` is required (e.g. 'higher FPS at 1440p').");

    const catalog = await getCatalog();

    const prompt =
      `Recommend the single best upgrade for this PC.\n` +
      `Current specs:\n${toText(currentSpecs)}\n` +
      `Upgrade budget: ${budgetNum} ${currency} (all prices in ${currency})\n` +
      `Goal: ${goal}\n\n` +
      `The recommended upgrade must be compatible with the current system (socket, RAM type, PSU capacity, case) ` +
      `and fit within the budget. Explain the expected gain, note any bottlenecks, and give one alternative.\n` +
      `Prefer parts from the catalog below, copy the name EXACTLY, and use the catalog price (PHP). ` +
      `Only recommend something outside the catalog if nothing in it fits.\n\n` +
      `PARTS CATALOG:\n${catalogForPrompt(catalog.items, ["CPU", "GPU", "RAM", "Storage", "PSU"])}`;

    const result = await generateStructured({
      prompt,
      schema: upgradeSchema,
      systemInstruction: SYSTEM_BASE,
      label: "upgrade-advice",
    });

    // Use dataset price/specs when the recommended part is in the dataset
    const rec = result.recommended_upgrade;
    const hit = rec && (matchPart(rec.model_name, rec.category, catalog.items) || matchPart(rec.model_name, null, catalog.items));
    if (hit) {
      rec.category = hit.category;
      rec.model_name = hit.name;
      rec.estimated_price = hit.price_php;
      rec.source = "dataset";
    } else if (rec) {
      rec.source = "ai_estimate";
    }

    console.log(`[upgrade-advice] OK: ${result?.recommended_upgrade?.model_name}`);
    res.json(result);
  } catch (err) {
    next(mapAiError(err));
  }
});

// 404 + error handlers
app.use((req, _res, next) => next(new HttpError(404, `Route not found: ${req.method} ${req.originalUrl}`)));

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  const status = err instanceof HttpError ? err.status : err?.type === "entity.parse.failed" ? 400 : 500;
  const message =
    err?.type === "entity.parse.failed" ? "Invalid JSON in request body." : status === 500 ? "Internal server error." : err.message;
  console.error(`[error] ${status}: ${err?.message}`);
  res.status(status).json({ error: message });
});

app.listen(PORT, () => {
  console.log(`PCraft AI server running on http://localhost:${PORT}`);
  console.log(`CORS origin: ${CLIENT_URL}`);
  console.log(`Models: primary=${PRIMARY_MODEL}, fallback=${FALLBACK_MODEL}`);
});
