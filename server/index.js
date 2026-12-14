import "dotenv/config";
import express from "express";
import cors from "cors";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  getCatalog,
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
const PYTHON_BIN = process.env.PYTHON_BIN || "python3";
const ML_SCRIPT_PATH = fileURLToPath(new URL("./ml_engine.py", import.meta.url));

const REQUIRED_CATEGORIES = ["CPU", "GPU", "Motherboard", "RAM", "Storage", "PSU", "Case"];

// ---------------------------------------------------------------------------
// Classical ML Python Bridge (GradientBoostingRegressor, IsolationForest, FSN)
// ---------------------------------------------------------------------------
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const isNonEmptyString = (v, max = 500) => typeof v === "string" && v.trim().length > 0 && v.length <= max;

function runMlEngine(action, payload) {
  return new Promise((resolve, reject) => {
    const child = spawn(PYTHON_BIN, [ML_SCRIPT_PATH], {
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    child.on("error", (err) => {
      reject(new HttpError(500, `Failed to start Python ML engine (${PYTHON_BIN}): ${err.message}`));
    });

    child.on("close", (code) => {
      if (code !== 0) {
        console.error(`[ml-engine] exit=${code} stderr=${stderr.slice(0, 400)}`);
        return reject(new HttpError(500, "Classical ML inference failed. Ensure `python train.py` has been run."));
      }
      try {
        resolve(JSON.parse(stdout));
      } catch {
        reject(new HttpError(502, "ML engine returned invalid JSON."));
      }
    });

    child.stdin.write(JSON.stringify({ action, payload }));
    child.stdin.end();
  });
}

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
  res.json({ status: "ok", engine: "classical-ml" });
});

// Parts dataset (read-only): /api/components?category=GPU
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

// 2. Generate build (FSN Classifier + Gradient Boosting + Isolation Forest)
app.post("/api/generate-build", async (req, res, next) => {
  try {
    const { budget, currency = "PHP", useCase, preferences = "" } = req.body ?? {};

    const budgetNum = Number(budget);
    if (!Number.isFinite(budgetNum) || budgetNum <= 0) {
      throw new HttpError(400, "`budget` must be a positive number.");
    }
    if (!isNonEmptyString(currency, 10)) throw new HttpError(400, "`currency` must be a short string (e.g. PHP).");
    if (!isNonEmptyString(useCase)) throw new HttpError(400, "`useCase` is required (e.g. '1440p gaming').");
    if (preferences && !(typeof preferences === "string" || typeof preferences === "object")) {
      throw new HttpError(400, "`preferences` must be a string or object.");
    }

    const catalog = await getCatalog();
    const build = await runMlEngine("generate-build", {
      budget: budgetNum,
      currency,
      useCase,
      preferences,
      catalog: catalog.items,
    });

    const comps = Array.isArray(build.components) ? build.components : [];
    const present = new Set(comps.map((c) => c.category));
    const missing = REQUIRED_CATEGORIES.filter((c) => !present.has(c));
    if (comps.length !== 7 || missing.length) {
      throw new HttpError(502, `Build was incomplete (missing: ${missing.join(", ") || "n/a"}).`);
    }

    enrichBuild(build, catalog.items);
    build.dataset_source = catalog.source;

    console.log(`[generate-build] OK: "${build.build_name}" (${build.total_estimated_price} ${currency})`);
    res.json(build);
  } catch (err) {
    next(err);
  }
});

// 3. Analyze parts (Rules Engine + Isolation Forest + Gradient Boosting)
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

    const result = await runMlEngine("analyze-parts", {
      parts,
      matched,
      unmatched,
      rulesWarnings: rules.warnings,
      powerWatts: rules.power_estimate_watts,
    });

    result.dataset_matched = Object.keys(matched);
    result.dataset_unmatched = unmatched;
    result.rules_checks_run = rules.checks_run;
    result.dataset_source = catalog.source;

    console.log(`[analyze-parts] OK: ${result.compatibility_status}, ~${result.power_estimate_watts}W`);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// 4. Upgrade advice (FSN Random Forest + Bottleneck Evaluation)
app.post("/api/upgrade-advice", async (req, res, next) => {
  try {
    const { currentSpecs, upgradeBudget, goal, currency = "PHP" } = req.body ?? {};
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

    // Parse currentSpecs into matched catalog items
    let specObj = {};
    if (typeof currentSpecs === "object" && !Array.isArray(currentSpecs)) {
      specObj = currentSpecs;
    } else {
      const text = String(currentSpecs);
      for (const item of catalog.items) {
        if (text.toLowerCase().includes(item.name.toLowerCase())) {
          specObj[item.category] = item.name;
        }
      }
    }
    const { matched } = matchParts(specObj, catalog.items);

    const result = await runMlEngine("upgrade-advice", {
      currentSpecs,
      matched,
      upgradeBudget: budgetNum,
      goal,
      currency,
      catalog: catalog.items,
    });

    const rec = result.recommended_upgrade;
    const hit = rec && (matchPart(rec.model_name, rec.category, catalog.items) || matchPart(rec.model_name, null, catalog.items));
    if (hit) {
      rec.category = hit.category;
      rec.model_name = hit.name;
      rec.estimated_price = hit.price_php;
      rec.source = "dataset";
    }

    console.log(`[upgrade-advice] OK: ${result?.recommended_upgrade?.model_name}`);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// 404 + error handlers
app.use((req, _res, next) => next(new HttpError(404, `Route not found: ${req.method} ${req.originalUrl}`)));

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  const status = err instanceof HttpError ? err.status : err?.type === "entity.parse.failed" ? 400 : 500;
  const message =
    err?.type === "entity.parse.failed" ? "Invalid JSON in request body." : status === 500 ? err.message || "Internal server error." : err.message;
  console.error(`[error] ${status}: ${err?.message}`);
  res.status(status).json({ error: message });
});

app.listen(PORT, () => {
  console.log(`PCraft Classical ML server running on http://localhost:${PORT}`);
  console.log(`CORS origin: ${CLIENT_URL}`);
});
