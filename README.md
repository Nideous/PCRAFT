# PCraft AI: Intelligent PC Build Advisor & Compatibility Analyzer

> Final project submission for **Applications Development and Emerging Technologies**
> **Team:** `[Team / Member names]` · **Section:** `[Section]` · **Instructor:** `[Instructor name]`
> **Live app:** `[https://your-app.vercel.app]` · **API:** `[https://your-server.onrender.com/api/health]`

---

## 1. Project Overview

Building a PC is confusing: sockets, DDR4 vs DDR5, PSU wattage, case clearance, and CPU-GPU balance all have to line up, and prices change constantly. **PCraft AI** uses Google's Gemini models with **structured JSON output** to act as a PC hardware advisor.

| Feature | What it does |
| --- | --- |
| **AI Build Generator** | Takes a budget (PHP), a use case and preferences, and returns a complete 7-part build (CPU, GPU, Motherboard, RAM, Storage, PSU, Case) with prices, reasoning, a compatibility status, bottleneck analysis and expected performance. |
| **Compatibility & Bottleneck Checker** | Checks user-chosen parts for socket match (AM4 / AM5 / LGA1700 / LGA1851), DDR4 vs DDR5, PSU headroom, case clearance and CPU-GPU bottleneck %, with an estimated-wattage gauge and fix suggestions. |
| **Upgrade Advisor** | Given current specs, an upgrade budget and a goal, recommends the single best upgrade, the expected gain, PSU/compatibility notes and a budget alternative. |
| **Saved Builds** | Saves builds to Supabase (logged-in) or `localStorage` (Guest Mode). Includes a full-parts view, delete, and a side-by-side **Compare 2 Builds** view. |
| **Auth + Guest Demo Mode** | Supabase email/password login, plus **Continue as Guest** so every feature can be tested with no signup. |

> **Note:** all prices and performance figures are AI-generated *estimates*, not live store prices.

---

## 2. Architecture

```mermaid
flowchart LR
    U[User Browser] -->|HTTPS| V[Vercel<br/>React + Vite + Tailwind]
    V -->|Auth, saved_builds| S[(Supabase<br/>Auth + Postgres)]
    V -->|REST JSON| R[Render<br/>Node + Express API]
    R -->|"@google/genai<br/>structured JSON"| G[Google Gemini API<br/>gemini-4-hydrogen<br/>fallback: gemini-3.5-flash-lite]
    V -.->|Guest Mode| L[(localStorage)]
```

```
 Browser (React SPA on Vercel)
   |-- Supabase JS  --> Supabase Auth + saved_builds table (RLS per user)
   |-- fetch /api/* --> Express API (Render)
   |                       |-- validates input
   |                       |-- Gemini call (responseSchema, JSON mode)
   |                       |-- rate-limited? retry with fallback model
   |                       '-- post-validates output (7 parts, total = sum)
   '-- Guest Mode   --> localStorage (no account needed)
```

**Why a backend?** The Gemini API key must never be shipped to the browser. Only the Express server holds it.

**AI request flow (`POST /api/generate-build`):**
1. Client sends `{ budget, currency, useCase, preferences }`.
2. Server validates, then calls Gemini with `responseMimeType: "application/json"` and a strict `responseSchema`.
3. On a 429/503/quota error (or an unavailable model), the server retries with the fallback model.
4. Server verifies that exactly 7 required categories are present and recomputes `total_estimated_price` from the parts.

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
| Backend | `express` | REST API |
| Backend | `@google/genai` | Official Google Gen AI JS SDK |
| Backend | `cors` | Restrict API to the client origin |
| Backend | `dotenv` | Load `.env` locally |

### AI Models

| Role | Model | Via |
| --- | --- | --- |
| Primary | `gemini-4-hydrogen` | `@google/genai` |
| Automatic fallback | `gemini-3.5-flash-lite` | `@google/genai` |

Both names are configurable with the `PRIMARY_MODEL` and `FALLBACK_MODEL` environment variables, so the models can be changed without editing code if Google renames or retires one.

### Platforms

| Service | Used for |
| --- | --- |
| Vercel | Hosts the React client |
| Render | Hosts the Express API |
| Supabase | Email/password auth + Postgres (`saved_builds`) |
| Google AI Studio | Gemini API key |

---

## 4. Project Structure

```
pcraft-ai/
├── README.md
├── render.yaml                  # Render blueprint (server)
├── .gitignore
├── supabase/
│   └── schema.sql               # saved_builds table + RLS policies
├── server/
│   ├── package.json
│   ├── .env.example
│   └── index.js                 # Express API + Gemini integration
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
| POST | `/api/generate-build` | `{ budget, currency, useCase, preferences }` | `{ build_name, total_estimated_price, components[7], compatibility_status, compatibility_warnings[], bottleneck_analysis, estimated_performance }` |
| POST | `/api/analyze-parts` | `{ parts }` (object or array) | `{ compatibility_status, compatibility_warnings[], bottleneck_analysis, power_estimate_watts, recommendations[] }` |
| POST | `/api/upgrade-advice` | `{ currentSpecs, upgradeBudget, goal, currency? }` | `{ recommended_upgrade: { category, model_name, estimated_price }, expected_gain, bottleneck_notes, alternative_option }` |

Errors return `{ "error": "message" }` with status `400` (bad input), `429` (AI rate-limited), `502` (AI error / malformed output) or `500`.

Quick test with curl:

```bash
curl http://localhost:5000/api/health

curl -X POST http://localhost:5000/api/generate-build \
  -H "Content-Type: application/json" \
  -d '{"budget":45000,"currency":"PHP","useCase":"Gaming","preferences":"NVIDIA GPU"}'
```

---

## 6. Local Setup

### Prerequisites
- **Node.js 18+** (20 recommended) and npm
- A **Gemini API key** from [Google AI Studio](https://aistudio.google.com/apikey)
- *(Optional)* a free [Supabase](https://supabase.com) project. Without it, the app runs in **Guest Demo Mode** only.

### 1. Clone and install

```bash
git clone <your-repo-url> pcraft-ai
cd pcraft-ai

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
| `GEMINI_API_KEY` | `your_gemini_api_key_here` | Your Gemini key (server only) |
| `CLIENT_URL` | `http://localhost:5173` | Allowed CORS origin (the client URL) |
| `PRIMARY_MODEL` | `gemini-4-hydrogen` | *(optional)* override the primary model |
| `FALLBACK_MODEL` | `gemini-3.5-flash-lite` | *(optional)* override the fallback model |

**`client/.env`**

| Variable | Example | Description |
| --- | --- | --- |
| `VITE_API_URL` | `http://localhost:5000` | Backend base URL |
| `VITE_SUPABASE_URL` | `your_supabase_url` | Supabase project URL (optional) |
| `VITE_SUPABASE_ANON_KEY` | `your_supabase_anon_key` | Supabase anon/public key (optional) |

> If the Supabase values are left as placeholders, email login is disabled and the app still works fully in Guest Mode.

### 3. (Optional) Create the database table

In the Supabase dashboard, open **SQL Editor** and run the contents of [`supabase/schema.sql`](supabase/schema.sql). This creates `saved_builds` with Row Level Security so each user only sees their own builds.

### 4. Run both apps

```bash
# Terminal 1
cd server && npm run dev        # http://localhost:5000

# Terminal 2
cd client && npm run dev        # http://localhost:5173
```

Open `http://localhost:5173`. The footer shows **API: online** when the backend is reachable.

---

## 7. User Guide: How to Test Each Feature

> **Quick start for graders:** click **Continue as Guest (Demo Mode)**. No signup needed, and every feature works.

### A. AI Build Generator
1. Open **AI Build Generator**.
2. Keep the default budget (₱45,000) or click a preset (₱25k / ₱45k / ₱70k / ₱100k).
3. Pick a use case (e.g. *Gaming*) and optionally toggle preference chips (e.g. *NVIDIA GPU*, *Compact mATX*).
4. Click **Generate My Build**. A loading skeleton appears, then you should see:
   - the build name, total price, an **under/over budget** badge and a **Compatibility** badge
   - 7 part cards (CPU, GPU, Motherboard, RAM, Storage, PSU, Case) with prices and AI reasoning
   - the **Bottleneck Analysis** card
5. Click **Save Build**. Expected: "Saved locally…" (Guest) or "Saved to your account." (logged in).
6. Click **Send to Compatibility Checker**. Expected: you land on the checker with all 7 fields pre-filled.

### B. Compatibility & Bottleneck Checker
1. Open **Compatibility & Bottleneck** (or arrive from the generator).
2. **To see warnings, click "Load Sample Mismatched Build".** It loads a deliberately broken build:

   | Part | Value | Intended problem |
   | --- | --- | --- |
   | CPU | AMD Ryzen 7 5800X (AM4) | AM4 chip on an LGA1700 board |
   | Motherboard | ASUS ROG Strix Z790-E (LGA1700, DDR5) | Socket mismatch |
   | RAM | 32GB DDR5-6000 | AM4 CPUs don't support DDR5 |
   | GPU | RTX 4090 24GB | Power-hungry |
   | PSU | 450W | Far too small for a 4090 |
   | Case | Mini-ITX | Can't fit an ATX board or a large GPU |

3. Click **Analyze Compatibility**. Expected: an amber **issues found** banner, one warning card per issue, a **wattage gauge** (red when over the PSU capacity), a bottleneck explanation, and numbered **Suggested Fixes**.
4. Edit any field (e.g. swap in a matching AM5 CPU/board/DDR5/750W PSU) and re-run to see a green **All checks passed** result.
5. The gauge reads PSU capacity from the PSU field (e.g. "650W"). Without a number there, it uses a generic scale.

### C. Upgrade Advisor
1. Open **Upgrade Advisor** and click **Load Sample PC** (Ryzen 5 3600, GTX 1660 Super, 16GB DDR4, 500W PSU).
2. Keep the ₱15,000 budget and choose a goal (*Higher FPS*, *Faster Rendering/Coding* or *Fix Bottleneck*).
3. Click **Get Upgrade Advice**. Expected: a **#1 Recommended Upgrade** card with its price and a budget badge, plus **Expected Gain**, **PSU & Compatibility Notes** and **Budget Alternative** cards.

### D. Saved Builds
1. Generate and save at least **two** builds (change the budget or use case between them).
2. Open **Saved Builds**. Expected: a card grid with total cost, use-case tag, compatibility badge and date.
3. **View Parts** opens the full parts modal (press `Esc` to close).
4. Tick the checkbox on two cards, then click **Compare 2 Builds** for a side-by-side table showing the cheaper total, the price difference and each part category.
5. The trash icon asks for a second click (**Confirm**) before deleting.

### E. Authentication
1. Click **Login / Register**, then **Register** with an email and a password of at least 6 characters.
2. If email confirmation is enabled in Supabase, confirm via the email link, then log in.
3. Builds saved while logged in persist in the `saved_builds` table and appear on any device after login.

---

## 8. Deployment Guide (Supabase + Render + Vercel)

Deploy in this order, because each step needs a URL from the one before.

### Step 1: Supabase (database + auth)
1. Create a project at [supabase.com](https://supabase.com).
2. **SQL Editor** → run [`supabase/schema.sql`](supabase/schema.sql).
3. **Project Settings → API** → copy the **Project URL** and the **anon public key**.
4. *(For easy demos)* **Authentication → Providers → Email** → turn off **Confirm email** so new accounts can log in immediately.
5. After Vercel is live, set **Authentication → URL Configuration → Site URL** to your Vercel URL.

### Step 2: Render (backend)
1. Push the repo to GitHub.
2. In Render: **New → Blueprint**, select the repo. Render reads [`render.yaml`](render.yaml).
   *(Manual alternative: **New → Web Service**, Root Directory `server`, Build `npm install`, Start `npm start`, Health Check Path `/api/health`.)*
3. When prompted, set:
   - `GEMINI_API_KEY` = your key
   - `CLIENT_URL` = a temporary value such as `http://localhost:5173` (updated in Step 4)
4. Deploy, then verify `https://<your-service>.onrender.com/api/health` returns `{"status":"ok"}`.

> Render's free tier sleeps after inactivity, so the first request after idle can take 30-60 seconds. Open the health URL a minute before a live demo.

### Step 3: Vercel (frontend)
1. In Vercel: **Add New → Project**, import the repo.
2. Set **Root Directory** to `client`. The framework is auto-detected as Vite (build `npm run build`, output `dist`).
3. Add environment variables:

   | Name | Value |
   | --- | --- |
   | `VITE_API_URL` | `https://<your-service>.onrender.com` (no trailing slash) |
   | `VITE_SUPABASE_URL` | your Supabase Project URL |
   | `VITE_SUPABASE_ANON_KEY` | your Supabase anon key |

4. Deploy. [`client/vercel.json`](client/vercel.json) rewrites every path to `index.html`, so refreshing never 404s.

### Step 4: Connect them (CORS)
1. In Render, set `CLIENT_URL` to your exact Vercel URL, e.g. `https://pcraft-ai.vercel.app` (no trailing slash), then redeploy.
2. In Supabase, set **Site URL** to the same Vercel URL.
3. Open the Vercel app and confirm the footer shows **API: online**.

> Vite bakes `VITE_*` variables in at **build time**. If you change them in Vercel, trigger a **redeploy**.
> CORS allows exactly one origin. Vercel *preview* URLs (the long auto-generated ones) will be blocked. Test on the production URL.

---

## 9. Security Notes

- No real secrets are in this repository. Only `.env.example` files with placeholders are committed; `.gitignore` excludes `.env`.
- The **Gemini key lives only on the server**. The browser never sees it.
- The Supabase **anon key is designed to be public**; data is protected by **Row Level Security** policies in `schema.sql`.
- The API restricts CORS to `CLIENT_URL`, limits JSON bodies to 100 KB and validates every input.
- The AI endpoints have no per-user authentication or rate limiting, so anyone with the URL could spend your Gemini quota. For production, add authentication and a rate limiter (e.g. `express-rate-limit`).

---

## 10. Troubleshooting

| Symptom | Fix |
| --- | --- |
| Footer says **API: offline** | Backend isn't running, or `VITE_API_URL` is wrong. Check `/api/health`. |
| Browser console shows a CORS error | `CLIENT_URL` on the server must exactly match the client origin (scheme + host + port, no trailing slash). |
| "AI service authentication failed" | `GEMINI_API_KEY` is missing or invalid on the server. |
| "AI service is rate-limited" | Quota hit on both models. Wait a minute and retry. |
| Errors mentioning the model name | The model name isn't available to your key. Set `PRIMARY_MODEL` / `FALLBACK_MODEL` to models listed in Google AI Studio. |
| Login button disabled / "Supabase isn't configured" | Fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, then restart `npm run dev`. |
| "saved_builds table doesn't exist" | Run `supabase/schema.sql` in the Supabase SQL Editor. |
| First request on Render takes a minute | Free-tier cold start. Hit `/api/health` before demoing. |

---

## 11. Known Limitations

- Prices, wattage and performance numbers are AI estimates and may be inaccurate or out of date.
- AI output can occasionally be wrong. Always double-check compatibility on the manufacturer's site (e.g. PCPartPicker) before buying.
- Guest builds live in one browser's `localStorage` and are lost if site data is cleared.

---

## 12. Credits

Built with React, Express, Tailwind CSS, Supabase and Google Gemini. Submitted for *Applications Development and Emerging Technologies* by `[Team / Member names]`.
