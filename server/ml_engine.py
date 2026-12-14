"""
PCraft Classical ML Inference Engine (server/ml_engine.py)
Loads trained scikit-learn artifacts from ../artifacts/ (or ./artifacts/):
  - gradient_boosting_price.joblib (GradientBoostingRegressor)
  - isolation_forest_bottleneck.joblib + isolation_forest_scaler.joblib (IsolationForest)
  - random_forest_fsn.joblib (RandomForestClassifier for Fast/Slow/Non-moving tiers)

Executes completely deterministic build generation, compatibility/bottleneck analysis,
and upgrade recommendations with zero generative AI dependencies.
"""

import os
import re
import sys
import json
import joblib
import numpy as np
import pandas as pd


def resolve_artifact_dir() -> str:
    here = os.path.dirname(os.path.abspath(__file__))
    candidates = [
        os.path.join(here, "artifacts"),
        os.path.abspath(os.path.join(here, "..", "artifacts")),
    ]
    for path in candidates:
        if os.path.exists(os.path.join(path, "gradient_boosting_price.joblib")):
            return path
    raise FileNotFoundError(
        "Trained ML artifacts not found. Run `python train.py` from the repository root first."
    )


ARTIFACT_DIR = resolve_artifact_dir()
PRICE_MODEL = joblib.load(os.path.join(ARTIFACT_DIR, "gradient_boosting_price.joblib"))
ANOMALY_SCALER = joblib.load(os.path.join(ARTIFACT_DIR, "isolation_forest_scaler.joblib"))
ISO_FOREST = joblib.load(os.path.join(ARTIFACT_DIR, "isolation_forest_bottleneck.joblib"))
FSN_MODEL = joblib.load(os.path.join(ARTIFACT_DIR, "random_forest_fsn.joblib"))


# ==============================================================================
# DETERMINISTIC HARDWARE BENCHMARK & SPEC ESTIMATORS (ALIGNED WITH train.py)
# ==============================================================================
def estimate_part_benchmark(item: dict) -> float:
    cat = item.get("category", "")
    price = float(item.get("price_php") or 5000)
    name = (item.get("name") or "").lower()
    specs = (item.get("specs") or "").lower()

    if cat == "CPU":
        # Derive deterministic benchmark score from cores/threads, clock speed, and tier
        core_match = re.search(r"(\d+)\s*cores", specs)
        cores = int(core_match.group(1)) if core_match else 6
        ghz_match = re.search(r"(\d+\.\d+)\s*ghz", specs)
        ghz = float(ghz_match.group(1)) if ghz_match else 4.4
        cache_bonus = 4500.0 if "3d v-cache" in specs or "x3d" in name else 0.0
        gen_bonus = 2500.0 if any(k in name for k in ["7500", "7600", "7700", "7800", "9600", "9700", "245k", "265k"]) else 0.0
        return round((cores * 1850.0) + (ghz * 1600.0) + cache_bonus + gen_bonus, 2)

    if cat == "GPU":
        vram_match = re.search(r"(\d+)\s*gb", name + " " + specs)
        vram = int(vram_match.group(1)) if vram_match else 8
        tdp = float(item.get("tdp_w") or 150)
        tier_bonus = 0.0
        if "4090" in name:
            tier_bonus = 16000.0
        elif any(k in name for k in ["5070 ti", "9070 xt"]):
            tier_bonus = 11000.0
        elif any(k in name for k in ["5070", "4070 super"]):
            tier_bonus = 8500.0
        elif any(k in name for k in ["5060 ti", "9060 xt"]):
            tier_bonus = 6000.0
        elif any(k in name for k in ["5060", "4060"]):
            tier_bonus = 4000.0
        elif "6600" in name:
            tier_bonus = 2500.0
        return round((tdp * 52.0) + (vram * 650.0) + tier_bonus, 2)

    if cat == "RAM":
        gb_match = re.search(r"(\d+)\s*gb", name)
        gb = int(gb_match.group(1)) if gb_match else 16
        mhz_match = re.search(r"ddr[45]-(\d+)", name)
        mhz = int(mhz_match.group(1)) if mhz_match else 3200
        return round((gb * 180.0) + (mhz * 0.8), 2)

    if cat == "Storage":
        tb_match = re.search(r"(\d+)\s*tb", name)
        gb_match = re.search(r"(\d+)\s*gb", name)
        cap_gb = int(tb_match.group(1)) * 1024 if tb_match else (int(gb_match.group(1)) if gb_match else 500)
        nvme_bonus = 2200.0 if "nvme" in name else 600.0
        return round((cap_gb * 2.1) + nvme_bonus, 2)

    if cat == "PSU":
        watt = float(item.get("wattage_w") or 550)
        gold_bonus = 1500.0 if "gold" in specs else 500.0
        return round((watt * 6.5) + gold_bonus, 2)

    return round(price * 0.85, 2)


def classify_part_fsn(item: dict) -> dict:
    """Uses RandomForestClassifier (random_forest_fsn.joblib) to classify F, S, or N."""
    price = float(item.get("price_php") or 3000)
    bench = estimate_part_benchmark(item)
    vtp = bench / (price + 1e-5)

    # Deterministic lifecycle metadata derived from generation/specs
    name = (item.get("name") or "").lower()
    if any(k in name for k in ["5060", "5070", "9060", "9070", "9600", "9700", "245k", "265k", "b860", "z890", "x870"]):
        age_months = 4
    elif any(k in name for k in ["7500", "7600", "7700", "7800", "4060", "4070", "4090", "14400", "b650", "b760", "nvme"]):
        age_months = 14
    elif any(k in name for k in ["5500", "5600", "5700", "5800", "12100", "12400", "13400", "6600", "3050", "b550"]):
        age_months = 26
    else:
        age_months = 42

    turnover = float(np.clip(vtp * 18.0, 1.0, 35.0))
    stock_days = float(np.clip(300.0 / (turnover + 0.5), 3.0, 365.0))

    X_part = np.array([[price, bench, vtp, age_months, turnover, stock_days]], dtype=float)
    fsn_label = str(FSN_MODEL.predict(X_part)[0])
    probs = FSN_MODEL.predict_proba(X_part)[0]
    classes = list(FSN_MODEL.classes_)
    fast_prob = float(probs[classes.index("F")]) if "F" in classes else 0.33

    return {
        "fsn_class": fsn_label,
        "benchmark_score": bench,
        "value_to_price_ratio": round(vtp, 4),
        "fast_moving_score": round(fast_prob, 4),
    }


def extract_build_vector(sel: dict) -> np.ndarray:
    """Builds the exact 10-feature vector expected by GradientBoostingRegressor & IsolationForest."""
    cpu = sel.get("CPU") or {}
    gpu = sel.get("GPU") or {}
    ram = sel.get("RAM") or {}
    storage = sel.get("Storage") or {}
    psu = sel.get("PSU") or {}

    cpu_score = estimate_part_benchmark(cpu) if cpu else 16000.0
    gpu_score = estimate_part_benchmark(gpu) if gpu else 16000.0

    ram_name = (ram.get("name") or "").lower()
    gb_m = re.search(r"(\d+)\s*gb", ram_name)
    mhz_m = re.search(r"ddr[45]-(\d+)", ram_name)
    ram_gb = float(gb_m.group(1)) if gb_m else 16.0
    ram_speed = float(mhz_m.group(1)) if mhz_m else 3200.0

    st_name = (storage.get("name") or "").lower()
    tb_m = re.search(r"(\d+)\s*tb", st_name)
    st_gb_m = re.search(r"(\d+)\s*gb", st_name)
    storage_gb = float(int(tb_m.group(1)) * 1024) if tb_m else (float(st_gb_m.group(1)) if st_gb_m else 1000.0)

    cpu_tdp = float(cpu.get("tdp_w") or 65.0)
    gpu_tdp = float(gpu.get("tdp_w") or 140.0)
    total_tdp = cpu_tdp + gpu_tdp
    psu_watt = float(psu.get("wattage_w") or max(550.0, total_tdp * 1.5))

    gpu_to_cpu_ratio = gpu_score / (cpu_score + 1e-5)
    psu_headroom_ratio = psu_watt / (total_tdp + 1e-5)
    ram_to_gpu_tier = ram_gb / (gpu_score / 1000.0 + 1e-5)

    return np.array([[
        cpu_score,
        gpu_score,
        ram_gb,
        ram_speed,
        storage_gb,
        psu_watt,
        total_tdp,
        gpu_to_cpu_ratio,
        psu_headroom_ratio,
        ram_to_gpu_tier,
    ]], dtype=float)


def evaluate_build_ml(sel: dict) -> dict:
    """Runs GradientBoostingRegressor (valuation) & IsolationForest (bottleneck/anomaly)."""
    X = extract_build_vector(sel)
    predicted_market_php = float(PRICE_MODEL.predict(X)[0])

    X_scaled = ANOMALY_SCALER.transform(X)
    anomaly_pred = int(ISO_FOREST.predict(X_scaled)[0])  # 1 = normal, -1 = anomaly
    decision_score = float(ISO_FOREST.decision_function(X_scaled)[0])

    cpu_score = float(X[0, 0])
    gpu_score = float(X[0, 1])
    ratio = gpu_score / (cpu_score + 1e-5)

    if ratio > 1.35:
        bottleneck_pct = min(45.0, round((ratio - 1.05) * 28.0, 1))
        bottleneck_msg = (
            f"Estimated {bottleneck_pct}% CPU bottleneck: GPU compute tier significantly exceeds CPU single/multi-core throughput."
        )
    elif ratio < 0.55:
        bottleneck_pct = min(40.0, round((0.85 - ratio) * 32.0, 1))
        bottleneck_msg = (
            f"Estimated {bottleneck_pct}% GPU bottleneck: CPU has substantial headroom over the selected graphics card."
        )
    else:
        bottleneck_pct = round(abs(ratio - 0.95) * 12.0, 1)
        bottleneck_msg = (
            f"Well-balanced CPU-GPU pairing (~{bottleneck_pct}% variance; GPU-to-CPU benchmark ratio {ratio:.2f})."
        )

    is_anomaly = anomaly_pred == -1
    if is_anomaly:
        bottleneck_msg += f" [Isolation Forest anomaly flagged: score={decision_score:.3f}]"
    else:
        bottleneck_msg += f" [Isolation Forest balance check passed: score={decision_score:.3f}]"

    return {
        "predicted_market_value_php": round(predicted_market_php, 2),
        "is_anomaly": is_anomaly,
        "anomaly_score": round(decision_score, 4),
        "bottleneck_pct": bottleneck_pct,
        "bottleneck_analysis": bottleneck_msg,
    }


# ==============================================================================
# ENDPOINT 1: DETERMINISTIC BUILD GENERATOR
# ==============================================================================
def generate_build(payload: dict) -> dict:
    budget = float(payload.get("budget", 45000))
    currency = str(payload.get("currency", "PHP"))
    use_case = str(payload.get("useCase", "Gaming"))
    prefs_raw = payload.get("preferences", "")
    prefs = (json.dumps(prefs_raw) if isinstance(prefs_raw, dict) else str(prefs_raw)).lower()
    catalog = payload.get("catalog", [])

    # Annotate catalog items with FSN classification & benchmark score
    by_cat = {}
    for item in catalog:
        enriched = dict(item)
        enriched["_ml"] = classify_part_fsn(item)
        by_cat.setdefault(item["category"], []).append(enriched)

    # Budget allocation weights by use case
    uc = use_case.lower()
    if any(k in uc for k in ["render", "editing", "3d", "coding", "workstation", "productivity"]):
        weights = {"CPU": 0.27, "GPU": 0.30, "Motherboard": 0.13, "RAM": 0.10, "Storage": 0.08, "PSU": 0.06, "Case": 0.06}
    elif any(k in uc for k in ["office", "school", "study", "browsing", "light"]):
        weights = {"CPU": 0.28, "GPU": 0.18, "Motherboard": 0.15, "RAM": 0.12, "Storage": 0.11, "PSU": 0.08, "Case": 0.08}
    else:  # Gaming default
        weights = {"CPU": 0.22, "GPU": 0.38, "Motherboard": 0.12, "RAM": 0.09, "Storage": 0.07, "PSU": 0.06, "Case": 0.06}

    def fsn_priority(item):
        tier = item["_ml"]["fsn_class"]
        tier_rank = 2 if tier == "F" else (1 if tier == "S" else 0)
        return (tier_rank, item["_ml"]["value_to_price_ratio"], -item["price_php"])

    # 1. Select CPU within target share
    cpus = by_cat.get("CPU", [])
    if "amd" in prefs or "ryzen" in prefs:
        filtered = [c for c in cpus if c["brand"].lower() == "amd"]
        if filtered:
            cpus = filtered
    elif "intel" in prefs:
        filtered = [c for c in cpus if c["brand"].lower() == "intel"]
        if filtered:
            cpus = filtered

    cpu_cap = budget * weights["CPU"] * 1.15
    affordable_cpus = [c for c in cpus if c["price_php"] <= cpu_cap] or sorted(cpus, key=lambda x: x["price_php"])[:2]
    # Prefer highest benchmark within cap, breaking ties by FSN Fast-moving score
    cpu = max(affordable_cpus, key=lambda x: (x["_ml"]["benchmark_score"], x["_ml"]["fsn_class"] == "F"))

    # 2. Select Motherboard matching CPU socket (and Wi-Fi / compact mATX if requested)
    mobos = [m for m in by_cat.get("Motherboard", []) if m.get("socket") == cpu.get("socket")]
    if "wifi" in prefs or "wi-fi" in prefs:
        wifi_mobos = [m for m in mobos if "wifi" in m["name"].lower()]
        if wifi_mobos:
            mobos = wifi_mobos
    if any(k in prefs for k in ["compact", "matx", "micro-atx", "small"]):
        matx_mobos = [m for m in mobos if m.get("form_factor") == "mATX"]
        if matx_mobos:
            mobos = matx_mobos

    mobo_cap = budget * weights["Motherboard"] * 1.25
    affordable_mobos = [m for m in mobos if m["price_php"] <= mobo_cap] or sorted(mobos, key=lambda x: x["price_php"])[:2]
    mobo = max(affordable_mobos, key=fsn_priority)

    # 3. Select RAM matching Motherboard memory_type (DDR4 vs DDR5)
    rams = [r for r in by_cat.get("RAM", []) if r.get("memory_type") == mobo.get("memory_type")]
    ram_cap = budget * weights["RAM"] * 1.30
    affordable_rams = [r for r in rams if r["price_php"] <= ram_cap] or sorted(rams, key=lambda x: x["price_php"])[:1]
    ram = max(affordable_rams, key=lambda x: (x["_ml"]["benchmark_score"], x["_ml"]["fsn_class"] == "F"))

    # 4. Select Storage
    storages = by_cat.get("Storage", [])
    st_cap = budget * weights["Storage"] * 1.35
    affordable_st = [s for s in storages if s["price_php"] <= st_cap] or sorted(storages, key=lambda x: x["price_php"])[:1]
    storage = max(affordable_st, key=lambda x: (x["_ml"]["benchmark_score"], x["_ml"]["fsn_class"] == "F"))

    # 5. Select GPU within remaining budget while reserving room for PSU + Case
    gpus = by_cat.get("GPU", [])
    if "nvidia" in prefs or "rtx" in prefs:
        nv = [g for g in gpus if g["brand"].lower() == "nvidia"]
        if nv:
            gpus = nv
    elif "amd" in prefs or "radeon" in prefs:
        radeon = [g for g in gpus if g["brand"].lower() == "amd"]
        if radeon:
            gpus = radeon

    spent_so_far = cpu["price_php"] + mobo["price_php"] + ram["price_php"] + storage["price_php"]
    min_psu_case = 5000.0
    gpu_max_budget = max(7500.0, budget - spent_so_far - min_psu_case)
    affordable_gpus = [g for g in gpus if g["price_php"] <= gpu_max_budget] or sorted(gpus, key=lambda x: x["price_php"])[:1]
    gpu = max(affordable_gpus, key=lambda x: (x["_ml"]["benchmark_score"], x["_ml"]["fsn_class"] == "F"))

    # 6. Select PSU with at least 1.25x headroom over estimated peak draw
    est_draw = (cpu.get("tdp_w") or 65) + (gpu.get("tdp_w") or 120) + 100
    min_watt = est_draw * 1.25
    psus = [p for p in by_cat.get("PSU", []) if (p.get("wattage_w") or 0) >= min_watt]
    if not psus:
        psus = sorted(by_cat.get("PSU", []), key=lambda x: x.get("wattage_w") or 0, reverse=True)[:1]
    remaining_for_psu_case = max(4500.0, budget - (spent_so_far + gpu["price_php"]))
    affordable_psus = [p for p in psus if p["price_php"] <= remaining_for_psu_case * 0.6] or sorted(psus, key=lambda x: x["price_php"])[:1]
    psu = max(affordable_psus, key=fsn_priority)

    # 7. Select Case supporting Motherboard form_factor & GPU length
    cases = [
        c for c in by_cat.get("Case", [])
        if mobo.get("form_factor") in str(c.get("supported_form_factors", "")).split(",")
        and (c.get("max_gpu_length_mm") or 0) >= (gpu.get("gpu_length_mm") or 0)
    ]
    if "white" in prefs:
        white_cases = [c for c in cases if "white" in c["name"].lower()]
        if white_cases:
            cases = white_cases
    if not cases:
        cases = by_cat.get("Case", [])

    rem_case = max(2200.0, budget - (spent_so_far + gpu["price_php"] + psu["price_php"]))
    affordable_cases = [c for c in cases if c["price_php"] <= rem_case] or sorted(cases, key=lambda x: x["price_php"])[:1]
    case = max(affordable_cases, key=fsn_priority)

    selected = {
        "CPU": cpu,
        "GPU": gpu,
        "Motherboard": mobo,
        "RAM": ram,
        "Storage": storage,
        "PSU": psu,
        "Case": case,
    }

    ml_eval = evaluate_build_ml(selected)
    total_price = round(sum(float(p["price_php"]) for p in selected.values()), 2)

    components_out = []
    for cat in ["CPU", "GPU", "Motherboard", "RAM", "Storage", "PSU", "Case"]:
        part = selected[cat]
        fsn = part["_ml"]["fsn_class"]
        vtp = part["_ml"]["value_to_price_ratio"]
        components_out.append({
            "category": cat,
            "model_name": part["name"],
            "specs_summary": part.get("specs") or "",
            "estimated_price": float(part["price_php"]),
            "reason": (
                f"FSN Class '{fsn}' (value-to-price {vtp:.2f}); verified compatible for "
                f"{use_case} within budget allocation."
            ),
            "fsn_class": fsn,
        })

    # Performance estimation derived deterministically from CPU + GPU benchmark scores
    combined_score = ml_eval["predicted_market_value_php"]
    gpu_bench = estimate_part_benchmark(gpu)
    if gpu_bench >= 28000:
        perf_str = "1440p Ultra / 4K High (120+ FPS in esports, 85-110 FPS in modern AAA titles)"
    elif gpu_bench >= 19000:
        perf_str = "1440p High / 1080p Ultra (144+ FPS in esports, 75-95 FPS in modern AAA titles)"
    elif gpu_bench >= 12000:
        perf_str = "1080p High-Ultra (144+ FPS in esports, 60-80 FPS in modern AAA titles)"
    else:
        perf_str = "1080p Low-Medium (90+ FPS in esports titles, 45-60 FPS in lighter AAA games)"

    tier_label = "Flagship" if budget >= 90000 else ("Performance" if budget >= 60000 else ("Mid-Range" if budget >= 38000 else "Budget"))
    warnings = []
    if ml_eval["is_anomaly"]:
        warnings.append(
            f"Isolation Forest flagged an unusual component balance (anomaly score {ml_eval['anomaly_score']})."
        )

    return {
        "build_name": f"PCraft {tier_label} {use_case.title()} Rig",
        "total_estimated_price": total_price,
        "predicted_market_value": ml_eval["predicted_market_value_php"],
        "components": components_out,
        "compatibility_status": "Warning" if warnings else "Compatible",
        "compatibility_warnings": warnings,
        "bottleneck_analysis": (
            f"{ml_eval['bottleneck_analysis']} Gradient Boosting market valuation: "
            f"{currency} {ml_eval['predicted_market_value_php']:,.2f}."
        ),
        "estimated_performance": perf_str,
    }


# ==============================================================================
# ENDPOINT 2: COMPATIBILITY & BOTTLENECK ANALYZER
# ==============================================================================
def analyze_parts(payload: dict) -> dict:
    matched = payload.get("matched", {})
    unmatched = payload.get("unmatched", [])
    rules_warnings = list(payload.get("rulesWarnings", []))
    power_watts = payload.get("powerWatts")

    if not matched:
        return {
            "compatibility_status": "Warning",
            "compatibility_warnings": rules_warnings or ["No recognized parts from the dataset were provided."],
            "bottleneck_analysis": "Unable to compute ML bottleneck score without recognized CPU/GPU parts.",
            "power_estimate_watts": power_watts or 0,
            "recommendations": [
                "Enter full component model names from the catalog (e.g., 'AMD Ryzen 5 5600', 'NVIDIA GeForce RTX 4060 8GB')."
            ],
        }

    ml_eval = evaluate_build_ml(matched)
    warnings = list(rules_warnings)
    recommendations = []

    if ml_eval["is_anomaly"]:
        warnings.append(
            f"Statistical build imbalance detected by Isolation Forest (anomaly score {ml_eval['anomaly_score']})."
        )
        recommendations.append(
            "Rebalance your CPU and GPU tiers or increase PSU/RAM capacity to bring the build inside normal distribution."
        )

    if unmatched:
        recommendations.append(
            f"Verify specs manually for unrecognized entries: {', '.join(unmatched)}."
        )

    if not recommendations:
        recommendations.append(
            f"Build specs are balanced (predicted market valuation: PHP {ml_eval['predicted_market_value_php']:,.2f})."
        )

    est_power = power_watts
    if not est_power:
        cpu_tdp = (matched.get("CPU") or {}).get("tdp_w") or 65
        gpu_tdp = (matched.get("GPU") or {}).get("tdp_w") or 120
        est_power = int(cpu_tdp + gpu_tdp + 100)

    return {
        "compatibility_status": "Warning" if warnings else "Compatible",
        "compatibility_warnings": warnings,
        "bottleneck_analysis": ml_eval["bottleneck_analysis"],
        "anomaly_score": ml_eval["anomaly_score"],
        "predicted_market_value": ml_eval["predicted_market_value_php"],
        "power_estimate_watts": est_power,
        "recommendations": recommendations,
    }


# ==============================================================================
# ENDPOINT 3: UPGRADE ADVISOR (FSN + BOTTLENECK REDUCTION)
# ==============================================================================
def upgrade_advice(payload: dict) -> dict:
    matched = payload.get("matched", {})
    budget = float(payload.get("upgradeBudget", 15000))
    goal = str(payload.get("goal", "Higher FPS"))
    currency = str(payload.get("currency", "PHP"))
    catalog = payload.get("catalog", [])

    cur_cpu = matched.get("CPU")
    cur_gpu = matched.get("GPU")
    cur_ram = matched.get("RAM")
    cur_psu = matched.get("PSU")

    # Determine priority upgrade category based on goal & bottleneck ratio
    goal_l = goal.lower()
    target_cat = "GPU"
    if any(k in goal_l for k in ["render", "coding", "compile", "cpu", "multitask"]):
        target_cat = "CPU"
    elif "ram" in goal_l or "memory" in goal_l:
        target_cat = "RAM"
    elif cur_cpu and cur_gpu:
        ratio = estimate_part_benchmark(cur_gpu) / (estimate_part_benchmark(cur_cpu) + 1e-5)
        if ratio > 1.30:
            target_cat = "CPU"

    candidates = [i for i in catalog if i["category"] == target_cat and float(i["price_php"]) <= budget]
    if target_cat == "CPU" and cur_cpu:
        # Must match existing socket if motherboard/CPU socket is known
        same_socket = [c for c in candidates if c.get("socket") == cur_cpu.get("socket")]
        if same_socket:
            candidates = same_socket

    # Fallback to RAM or Storage if no GPU/CPU fits the budget
    if not candidates:
        candidates = [
            i for i in catalog
            if i["category"] in ("GPU", "CPU", "RAM", "Storage") and float(i["price_php"]) <= budget
        ]

    if not candidates:
        cheapest = min(catalog, key=lambda x: float(x["price_php"]))
        return {
            "recommended_upgrade": {
                "category": cheapest["category"],
                "model_name": cheapest["name"],
                "estimated_price": float(cheapest["price_php"]),
                "fsn_class": classify_part_fsn(cheapest)["fsn_class"],
            },
            "expected_gain": "Entry-level storage/memory responsiveness improvement within a tight budget.",
            "bottleneck_notes": f"Increase upgrade budget above {currency} 7,500 for a dedicated GPU or CPU tier jump.",
            "alternative_option": "Save toward an AMD Radeon RX 6600 8GB (PHP 12,500) or AMD Ryzen 5 5600 (PHP 6,000).",
        }

    scored = []
    for item in candidates:
        ml_info = classify_part_fsn(item)
        tier_bonus = 1.15 if ml_info["fsn_class"] == "F" else (1.0 if ml_info["fsn_class"] == "S" else 0.85)
        score = ml_info["benchmark_score"] * tier_bonus
        scored.append((score, item, ml_info))

    scored.sort(key=lambda x: x[0], reverse=True)
    _, best_part, best_ml = scored[0]

    alt_text = "No secondary alternative within budget."
    if len(scored) > 1:
        _, alt_part, alt_ml = scored[1]
        alt_text = (
            f"{alt_part['name']} ({currency} {float(alt_part['price_php']):,.0f}, "
            f"FSN Class '{alt_ml['fsn_class']}')"
        )

    # Check PSU compatibility for the upgraded build
    sim_build = dict(matched)
    sim_build[best_part["category"]] = best_part
    sim_eval = evaluate_build_ml(sim_build)
    psu_note = sim_eval["bottleneck_analysis"]
    if cur_psu and best_part.get("tdp_w"):
        est_new_draw = (sim_build.get("CPU", {}).get("tdp_w") or 65) + (sim_build.get("GPU", {}).get("tdp_w") or 120) + 100
        if (cur_psu.get("wattage_w") or 500) < est_new_draw * 1.2:
            psu_note += f" Warning: Current {cur_psu['name']} may lack headroom for ~{est_new_draw}W peak draw."

    return {
        "recommended_upgrade": {
            "category": best_part["category"],
            "model_name": best_part["name"],
            "estimated_price": float(best_part["price_php"]),
            "fsn_class": best_ml["fsn_class"],
        },
        "expected_gain": (
            f"Selected as top FSN Class '{best_ml['fsn_class']}' upgrade (value-to-price ratio "
            f"{best_ml['value_to_price_ratio']:.2f}) for {goal}."
        ),
        "bottleneck_notes": psu_note,
        "alternative_option": alt_text,
    }


def main():
    raw = sys.stdin.read()
    req = json.loads(raw)
    action = req.get("action")
    payload = req.get("payload", {})

    if action == "generate-build":
        out = generate_build(payload)
    elif action == "analyze-parts":
        out = analyze_parts(payload)
    elif action == "upgrade-advice":
        out = upgrade_advice(payload)
    else:
        raise ValueError(f"Unknown ML engine action: {action}")

    sys.stdout.write(json.dumps(out))


if __name__ == "__main__":
    main()
