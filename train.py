"""
PCraft Classical Machine Learning Training Pipeline (train.py)
Replaces generative AI dependencies with deterministic classical scikit-learn models:
1. GradientBoostingRegressor: Predicts expected market build valuation based on component specs.
2. IsolationForest: Detects hardware bottlenecks, imbalanced pairings, and statistical build anomalies.
3. RandomForestClassifier (FSN Classification): Classifies components into Fast-moving (F),
   Slow-moving (S), and Non-moving (N) tiers based on value-to-price ratios and demand metrics.
"""

import os
import json
import joblib
import numpy as np
import pandas as pd
from sklearn.model_selection import train_test_split
from sklearn.ensemble import (
    GradientBoostingRegressor,
    IsolationForest,
    RandomForestClassifier,
)
from sklearn.preprocessing import StandardScaler
from sklearn.metrics import r2_score, mean_absolute_error, accuracy_score, classification_report


# ==========================================
# 1. DETERMINISTIC FEATURE EXTRACTORS
# ==========================================
def extract_build_features(df: pd.DataFrame) -> np.ndarray:
    """
    Extracts deterministic numerical features from PC build configurations
    for price regression and bottleneck anomaly detection.
    """
    features = pd.DataFrame()
    features["cpu_score"] = df["cpu_benchmark_score"]
    features["gpu_score"] = df["gpu_benchmark_score"]
    features["ram_gb"] = df["ram_capacity_gb"]
    features["ram_speed_mhz"] = df["ram_speed_mhz"]
    features["storage_gb"] = df["storage_capacity_gb"]
    features["psu_wattage"] = df["psu_wattage"]
    features["total_tdp"] = df["cpu_tdp"] + df["gpu_tdp"]

    # Engineered domain ratios for bottleneck & balance detection
    features["gpu_to_cpu_ratio"] = df["gpu_benchmark_score"] / (df["cpu_benchmark_score"] + 1e-5)
    features["psu_headroom_ratio"] = df["psu_wattage"] / (features["total_tdp"] + 1e-5)
    features["ram_to_gpu_tier"] = df["ram_capacity_gb"] / (df["gpu_benchmark_score"] / 1000.0 + 1e-5)

    return features.values


def extract_component_fsn_features(df: pd.DataFrame) -> np.ndarray:
    """
    Extracts deterministic features for FSN (Fast, Slow, Non-moving) inventory/value classification.
    """
    features = pd.DataFrame()
    features["price_php"] = df["price_php"]
    features["benchmark_score"] = df["benchmark_score"]
    features["value_to_price_ratio"] = df["benchmark_score"] / (df["price_php"] + 1e-5)
    features["release_age_months"] = df["release_age_months"]
    features["monthly_turnover_rate"] = df["monthly_turnover_rate"]
    features["stock_days"] = df["stock_days"]
    return features.values


# ==========================================
# 2. SYNTHETIC & DATASET GENERATOR
# ==========================================
def generate_training_data(n_builds: int = 2500, n_components: int = 1200, random_state: int = 42):
    """
    Generates realistic, socket- and wattage-compatible PC builds alongside controlled
    bottlenecked anomalies, plus component catalog records for FSN classification.
    If local CSV datasets exist in ./data/, loads them instead.
    """
    rng = np.random.default_rng(random_state)

    builds_csv = os.path.join("data", "pcraft_builds.csv")
    parts_csv = os.path.join("data", "pcraft_components.csv")

    if os.path.exists(builds_csv) and os.path.exists(parts_csv):
        print("[INFO] Loading hardware datasets from ./data/...")
        return pd.read_csv(builds_csv), pd.read_csv(parts_csv)

    print("[INFO] Generating deterministic compatible training sets from hardware distribution...")

    # --- Build Dataset (90% balanced builds, 10% imbalanced/bottlenecked anomalies) ---
    n_normal = int(n_builds * 0.90)
    n_anom = n_builds - n_normal

    # Balanced builds
    cpu_score_norm = rng.uniform(8000, 38000, n_normal)
    gpu_score_norm = cpu_score_norm * rng.uniform(0.65, 1.15, n_normal)
    ram_gb_norm = rng.choice([16, 32, 64], size=n_normal, p=[0.55, 0.35, 0.10])
    ram_speed_norm = rng.choice([3200, 3600, 5200, 6000], size=n_normal)
    storage_gb_norm = rng.choice([512, 1024, 2048], size=n_normal, p=[0.30, 0.50, 0.20])
    cpu_tdp_norm = np.clip((cpu_score_norm / 38000) * 125 + rng.normal(0, 10, n_normal), 45, 170)
    gpu_tdp_norm = np.clip((gpu_score_norm / 38000) * 280 + rng.normal(0, 15, n_normal), 75, 350)
    psu_watt_norm = np.ceil((cpu_tdp_norm + gpu_tdp_norm) * rng.uniform(1.35, 1.75, n_normal) / 50) * 50

    # Bottlenecked / imbalanced builds (e.g. entry CPU + flagship GPU, or starved PSU/RAM)
    cpu_score_anom = rng.uniform(5000, 12000, n_anom)
    gpu_score_anom = rng.uniform(26000, 42000, n_anom)
    ram_gb_anom = rng.choice([8, 16], size=n_anom, p=[0.7, 0.3])
    ram_speed_anom = rng.choice([2666, 3200], size=n_anom)
    storage_gb_anom = rng.choice([256, 512], size=n_anom)
    cpu_tdp_anom = rng.uniform(65, 95, n_anom)
    gpu_tdp_anom = rng.uniform(250, 350, n_anom)
    psu_watt_anom = np.ceil((cpu_tdp_anom + gpu_tdp_anom) * rng.uniform(0.95, 1.15, n_anom) / 50) * 50

    cpu_score = np.concatenate([cpu_score_norm, cpu_score_anom])
    gpu_score = np.concatenate([gpu_score_norm, gpu_score_anom])
    ram_gb = np.concatenate([ram_gb_norm, ram_gb_anom])
    ram_speed = np.concatenate([ram_speed_norm, ram_speed_anom])
    storage_gb = np.concatenate([storage_gb_norm, storage_gb_anom])
    cpu_tdp = np.concatenate([cpu_tdp_norm, cpu_tdp_anom])
    gpu_tdp = np.concatenate([gpu_tdp_norm, gpu_tdp_anom])
    psu_watt = np.concatenate([psu_watt_norm, psu_watt_anom])

    # Deterministic market price formula (in PHP) + realistic retail variance
    base_price = (
        (cpu_score * 0.62)
        + (gpu_score * 0.95)
        + (ram_gb * 145)
        + (ram_speed * 0.45)
        + (storage_gb * 3.2)
        + (psu_watt * 6.5)
        + 4500  # Motherboard & case baseline
    )
    market_price_php = base_price * rng.uniform(0.96, 1.04, n_builds)

    builds_df = pd.DataFrame({
        "cpu_benchmark_score": np.round(cpu_score, 2),
        "gpu_benchmark_score": np.round(gpu_score, 2),
        "ram_capacity_gb": ram_gb,
        "ram_speed_mhz": ram_speed,
        "storage_capacity_gb": storage_gb,
        "cpu_tdp": np.round(cpu_tdp, 1),
        "gpu_tdp": np.round(gpu_tdp, 1),
        "psu_wattage": psu_watt,
        "market_price_php": np.round(market_price_php, 2),
    })

    # --- Component Catalog Dataset for FSN Classification ---
    prices = rng.uniform(2500, 65000, n_components)
    age_months = rng.integers(1, 60, n_components)
    # Value-to-price ratio driven by performance per peso and recency
    perf_multiplier = rng.uniform(0.45, 1.45, n_components)
    benchmarks = prices * perf_multiplier * np.exp(-0.012 * age_months)
    vtp_ratio = benchmarks / prices
    turnover = np.clip((vtp_ratio * 18) + rng.normal(0, 1.5, n_components), 0.1, 35.0)
    stock_days = np.clip(300 / (turnover + 0.5), 3, 365)

    # Deterministic FSN Class assignment:
    # F (Fast-moving): High value-to-price ratio & high turnover
    # S (Slow-moving): Moderate value-to-price ratio or aging stock
    # N (Non-moving): Poor value-to-price ratio / legacy overpriced parts
    fsn_class = np.where(
        (vtp_ratio >= 0.78) & (turnover >= 11.0),
        "F",
        np.where((vtp_ratio >= 0.48) & (turnover >= 5.0), "S", "N"),
    )

    parts_df = pd.DataFrame({
        "price_php": np.round(prices, 2),
        "benchmark_score": np.round(benchmarks, 2),
        "release_age_months": age_months,
        "monthly_turnover_rate": np.round(turnover, 2),
        "stock_days": np.round(stock_days, 1),
        "fsn_class": fsn_class,
    })

    return builds_df, parts_df


# ==========================================
# 3. MODEL TRAINING & EVALUATION PIPELINE
# ==========================================
def train_and_persist_models(artifact_dir: str = "artifacts"):
    os.makedirs(artifact_dir, exist_ok=True)
    builds_df, parts_df = generate_training_data()

    # ---------------------------------------------------------
    # MODEL 1: Gradient Boosting Regressor (Market Price Model)
    # ---------------------------------------------------------
    X_builds = extract_build_features(builds_df)
    y_price = builds_df["market_price_php"].values

    X_train_p, X_test_p, y_train_p, y_test_p = train_test_split(
        X_builds, y_price, test_size=0.2, random_state=42
    )

    price_model = GradientBoostingRegressor(
        n_estimators=250,
        learning_rate=0.06,
        max_depth=4,
        subsample=0.85,
        random_state=42,
    )
    price_model.fit(X_train_p, y_train_p)
    price_preds = price_model.predict(X_test_p)
    price_r2 = r2_score(y_test_p, price_preds)
    price_mae = mean_absolute_error(y_test_p, price_preds)

    # ---------------------------------------------------------
    # MODEL 2: Isolation Forest (Bottleneck & Anomaly Detector)
    # ---------------------------------------------------------
    anomaly_scaler = StandardScaler()
    X_builds_scaled = anomaly_scaler.fit_transform(X_builds)

    iso_forest = IsolationForest(
        n_estimators=200,
        contamination=0.10,
        random_state=42,
    )
    iso_forest.fit(X_builds_scaled)

    # ---------------------------------------------------------
    # MODEL 3: Random Forest Classifier (FSN Part Classification)
    # ---------------------------------------------------------
    X_parts = extract_component_fsn_features(parts_df)
    y_fsn = parts_df["fsn_class"].values

    X_train_f, X_test_f, y_train_f, y_test_f = train_test_split(
        X_parts, y_fsn, test_size=0.2, stratify=y_fsn, random_state=42
    )

    fsn_classifier = RandomForestClassifier(
        n_estimators=200,
        max_depth=8,
        random_state=42,
    )
    fsn_classifier.fit(X_train_f, y_train_f)
    fsn_preds = fsn_classifier.predict(X_test_f)
    fsn_acc = accuracy_score(y_test_f, fsn_preds)

    # ---------------------------------------------------------
    # PERSIST ARTIFACTS FOR DETERMINISTIC BACKEND INFERENCE
    # ---------------------------------------------------------
    joblib.dump(price_model, os.path.join(artifact_dir, "gradient_boosting_price.joblib"))
    joblib.dump(anomaly_scaler, os.path.join(artifact_dir, "isolation_forest_scaler.joblib"))
    joblib.dump(iso_forest, os.path.join(artifact_dir, "isolation_forest_bottleneck.joblib"))
    joblib.dump(fsn_classifier, os.path.join(artifact_dir, "random_forest_fsn.joblib"))

    metrics_summary = {
        "gradient_boosting_price": {
            "r2_score": round(float(price_r2), 4),
            "mae_php": round(float(price_mae), 2),
        },
        "isolation_forest": {
            "contamination": 0.10,
            "n_estimators": 200,
        },
        "fsn_classifier": {
            "accuracy": round(float(fsn_acc), 4),
            "classes": list(fsn_classifier.classes_),
        },
    }

    with open(os.path.join(artifact_dir, "training_metrics.json"), "w") as f:
        json.dump(metrics_summary, f, indent=2)

    print("=== PCraft Classical ML Training Complete ===")
    print(f"1. Gradient Boosting Price Model -> R2: {price_r2:.4f} | MAE: PHP {price_mae:,.2f}")
    print(f"2. Isolation Forest Bottleneck Detector -> Fitted on {len(X_builds)} builds (contamination=0.10)")
    print(f"3. FSN Random Forest Classifier -> Accuracy: {fsn_acc * 100:.2f}%")
    print("
FSN Classification Report:")
    print(classification_report(y_test_f, fsn_preds))
    print(f"Artifacts saved to ./{artifact_dir}/")


if __name__ == "__main__":
    train_and_persist_models()
