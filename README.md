# PCraft: Intelligent PC Build Advisor & Compatibility Analyzer

> Final project submission for **Applications Development and Emerging Technologies**
> **Team:** Nideous Gonzaga, James Lucero · **Section:** BSIT 3B · **Instructor:** Ms. Nars
> **Live app:** https://pcraft-sable.vercel.app

## 1. Project Overview

Building a PC involves balancing sockets, DDR4 vs DDR5 support, PSU wattage, case clearance, and CPU-GPU pairing across changing market prices. **PCraft** uses deterministic **classical machine learning models** (`GradientBoostingRegressor`, `IsolationForest`, and a `RandomForestClassifier` FSN tier model) paired with a hardware rules engine to act as a verifiable PC hardware advisor—without any generative LLM dependencies.

| Feature | What it does |
| --- | --- |
| **Smart Build Generator** | Takes a budget (PHP), use case, and preferences, selects compatible components from the parts dataset using FSN value-to-price rankings, and predicts build market valuation via **Gradient Boosting Regression**. |
| **Compatibility & Bottleneck Checker** | Verifies user-chosen parts for socket match (AM4 / AM5 / LGA1700 / LGA1851), DDR4 vs DDR5 support, PSU headroom, case clearance, and detects statistical build imbalances via **Isolation Forest** anomaly scoring. |
| **Upgrade Advisor** | Evaluates current specs, upgrade budget, and goal using classical value-per-peso scoring and bottleneck reduction rules to recommend the optimal upgrade and budget alternative. |
| **Saved Builds** | Saves builds to Supabase (logged-in) or `localStorage` (Guest Mode). Includes a full-parts view, delete, and a side-by-side **Compare 2 Builds** view. |
| **Parts Dataset + Rules Engine** | A dataset of 76 real PC parts (specs, TDP, sizes, PHP reference prices) stored in Supabase and mirrored locally. Deterministic code enforces sockets, DDR type, PSU headroom, and case fit. |
| **Auth + Guest Demo Mode** | Supabase email/password login, plus **Continue as Guest** so every feature can be tested with no signup. |

> **Note:** Dataset prices are approximate PHP reference prices for academic demo purposes. Price valuations, anomaly scores, and FSN classifications are computed deterministically by trained `scikit-learn` models.

---

## 2. Architecture

```mermaid
flowchart LR
    U[User Browser] -->|HTTPS| V[Vercel<br/>React + Vite + Tailwind]
    V -->|Auth, saved_builds| S[(Supabase<br/>Auth + Postgres)]
    V -->|REST JSON| R[Render<br/>Backend API + Classical ML Engine]
    R -->|Joblib Inference| ML[Trained scikit-learn Artifacts<br/>Gradient Boosting · Isolation Forest · FSN Random Forest]
    V -.->|Guest Mode| L[(localStorage)]
```

```
 Browser (React SPA on Vercel)
   |-- Supabase JS  --> Supabase Auth + saved_builds table (RLS per user)
   |-- fetch /api/* --> Backend API (Render)
   |                       |-- validates input & loads 76-part dataset
   |                       |-- rules engine (socket, DDR, PSU wattage, case clearance)
   |                       |-- GradientBoostingRegressor (market price valuation)
   |                       |-- IsolationForest (bottleneck & anomaly detection)
   |                       '-- RandomForestClassifier (FSN component ranking)
   '-- Guest Mode   --> localStorage (no account needed)
```

**Why classical machine learning?** Every recommendation, price valuation, and bottleneck warning is reproducible, explainable, and computed locally from trained `scikit-learn` artifacts (`train.py`)—eliminating external generative API calls, hallucinations, and API quota failures.

**Build recommendation flow (`POST /api/generate-build`):**
1. Client sends `{ budget, currency, useCase, preferences }`.
2. Server validates inputs and loads the 76-part hardware catalog.
3. Parts are filtered by deterministic rules (socket, memory generation, form factor, TDP headroom) and ranked by the **FSN Random Forest Classifier** (`Fast-moving` high-value parts prioritized).
4. **Isolation Forest** verifies CPU-GPU balance and power ratios, while **Gradient Boosting Regressor** validates expected market valuation against budget.
5. Server returns the 7-part build with exact dataset prices and deterministic diagnostics.

---

## 2.1 Classical ML Pipeline & Rules Engine

PCraft trains three classical machine learning models in [`train.py`](train.py) and persists them as `.joblib` artifacts:

1. **Gradient Boosting Regressor (`gradient_boosting_price.joblib`):** Trained on hardware benchmark scores, RAM capacity/speed, storage, and PSU wattage to predict expected market build valuation in PHP.
2. **Isolation Forest (`isolation_forest_bottleneck.joblib`):** Fitted on standardized build features and engineered domain ratios (`gpu_to_cpu_ratio`, `psu_headroom_ratio`, `ram_to_gpu_tier`) to detect imbalanced pairings and power-starved builds as statistical anomalies.
3. **Random Forest FSN Classifier (`random_forest_fsn.joblib`):** Classifies hardware components into **F** (Fast-moving / high value-to-price), **S** (Slow-moving / moderate value), and **N** (Non-moving / legacy overpriced) tiers to guide build selection and upgrade recommendations.

**The dataset** (`supabase/components.sql`, mirrored in `server/data/components.json`) contains **76 parts**: 17 CPUs, 12 GPUs, 20 motherboards, 4 RAM kits, 6 storage drives, 8 PSUs, and 9 cases.

**Rules engine (deterministic verification):**
* Checks CPU socket vs motherboard socket (AM4, AM5, LGA1700, LGA1851)
* Checks DDR4/DDR5 compatibility across CPU, motherboard, and RAM
* Checks PSU wattage vs estimated system draw (CPU TDP + GPU TDP + 100W overhead, requiring 25% headroom)
* Checks case form-factor support and GPU length vs maximum case clearance

---

## 3. Technology Stack

### Frameworks & Libraries

| Layer | Package | Purpose |
| --- | --- | --- |
| Frontend | `react`, `react-dom` (18) | UI |
| Frontend | `vite`, `@vitejs/plugin-react` | Dev server & build |
| Frontend | `tailwindcss`, `postcss`, `autoprefixer` | Styling (dark hardware theme) |
| Frontend | `lucide-react` | Icons |
| Frontend | `@supabase/supabase-js` | Auth & database client |
| ML Training & Inference | `scikit-learn`, `joblib`, `pandas`, `numpy` | Classical ML models (`GradientBoostingRegressor`, `IsolationForest`, `RandomForestClassifier`) |
| Backend | `express` / Python inference bridge | REST API & model serving |
| Backend | `cors`, `dotenv` | Origin security & environment config |

### Classical ML Models

| Model | Algorithm | Role |
| --- | --- | --- |
| Price Estimator | `GradientBoostingRegressor` | Predicts expected market valuation (PHP) from build specs |
| Bottleneck Detector | `IsolationForest` | Flags CPU-GPU imbalances and power anomalies |
| Component Ranker | `RandomForestClassifier` | Classifies components into Fast, Slow, or Non-moving (FSN) tiers |

### Platforms

| Service | Used for |
| --- | --- |
| Vercel | Hosts the React client |
| Render | Hosts the backend API & ML inference service |
| Supabase | Email/password auth + Postgres (`saved_builds`, `components`) |

---

## 4. Project Structure

```
PCRAFT/
├── README.md
├── train.py                     # Classical ML training script (GBR, Isolation Forest, FSN)
├── render.yaml                  # Render deployment blueprint
├── .gitignore
├── supabase/
│   ├── schema.sql               # saved_builds table + RLS policies
│   └── components.sql           # parts dataset table (76 parts) + public read policy
├── server/
│   ├── package.json
│   ├── .env.example
│   ├── index.js                 # REST API & ML inference orchestration
│   ├── catalog.js               # dataset loader, part matcher, rules engine
│   └── data/components.json     # bundled copy of the parts dataset (fallback)
└── client/
    ├── package.json
    ├── vercel.json              # SPA rewrite rules
    ├── .env.example
    ├── vite.config.js · tailwind.config.js · postcss.config.js · index.html
    └── src/
        ├── main.jsx · App.jsx · index.css
        ├── components/  Navbar.jsx · AuthModal.jsx
        ├── lib/         supabase.js · guestStorage.js · api.js
        └── pages/       BuildGenerator.jsx · CompatibilityChecker.jsx
                         UpgradeAdvisor.jsx · SavedBuilds.jsx
```

---

## 5. API Reference

Base URL: `http://localhost:5000` (local) or your Render URL.

| Method | Endpoint | Body | Returns |
| --- | --- | --- | --- |
| GET | `/api/health` | none | `{ "status": "ok" }` |
| GET | `/api/components?category=GPU` | none | `{ source, count, components[] }` (the parts dataset; category is optional) |
| POST | `/api/generate-build` | `{ budget, currency, useCase, preferences }` | `{ build_name, total_estimated_price, predicted_market_value, components[7], compatibility_status, compatibility_warnings[], bottleneck_analysis, estimated_performance }` |
| POST | `/api/analyze-parts` | `{ parts }` (object or array) | `{ compatibility_status, compatibility_warnings[], bottleneck_analysis, anomaly_score, power_estimate_watts, recommendations[] }` |
| POST | `/api/upgrade-advice` | `{ currentSpecs, upgradeBudget, goal, currency? }` | `{ recommended_upgrade: { category, model_name, estimated_price, fsn_class }, expected_gain, bottleneck_notes, alternative_option }` |

---

## 6. Local Setup

### Prerequisites
- **Node.js 18+** (20 recommended) and npm
- **Python 3.10+** with `scikit-learn`, `joblib`, `pandas`, and `numpy`
- *(Optional)* a free [Supabase](https://supabase.com) project. Without it, the app runs in **Guest Demo Mode** only.

### 1. Clone, train models, and install dependencies

```bash
git clone https://github.com/Nideous/PCRAFT.git
cd PCRAFT

# Train and save classical ML artifacts
pip install scikit-learn joblib pandas numpy
python train.py

# Install server and client packages
cd server && npm install
cd ../client && npm install
```

### 2. Configure environment variables

Copy each example file and fill in your own values. **Never commit `.env` files.**

```bash
cp server/.env.example server/.env
cp client/.env.example client/.env
```

**`server/.env`**

| Variable | Example | Description |
| --- | --- | --- |
| `PORT` | `5000` | API port |
| `CLIENT_URL` | `http://localhost:5173` | Allowed CORS origin (the client URL) |
| `SUPABASE_URL` | `https://xxxx.supabase.co` | *(optional)* lets the server read the parts dataset from Supabase |
| `SUPABASE_ANON_KEY` | `your_supabase_anon_key` | *(optional)* public key used only to read the `components` table |

**`client/.env`**

| Variable | Example | Description |
| --- | --- | --- |
| `VITE_API_URL` | `http://localhost:5000` | Backend base URL |
| `VITE_SUPABASE_URL` | `your_supabase_url` | Supabase project URL (optional) |
| `VITE_SUPABASE_ANON_KEY` | `your_supabase_anon_key` | Supabase anon/public key (optional) |

### 3. Run both apps

```bash
# Terminal 1
cd server && npm run dev        # http://localhost:5000

# Terminal 2
cd client && npm run dev        # http://localhost:5173
```

---

## 7. Credits

Built with React, Express, Python (`scikit-learn`), Tailwind CSS, and Supabase. Submitted for *Applications Development and Emerging Technologies* by **Nideous Gonzaga** and **James Lucero** (BSIT 3B).
