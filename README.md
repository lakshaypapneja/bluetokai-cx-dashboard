# Blue Tokai Coffee Roasters — Public Review CX Snapshot

A static, single-page customer-experience (CX) dashboard built from public Google Maps reviews of **Blue Tokai Coffee Roasters** cafes in India.

- **Independent analysis by:** [Lakshay Papneja (lakshaypapneja.me)](https://lakshaypapneja.me)
- **Affiliation notice:** Not affiliated with, sponsored by, or endorsed by Blue Tokai Coffee Roasters (Muhavra Enterprises Pvt. Ltd.).
- **Tech stack:** Pure static HTML, CSS, and vanilla JavaScript (`index.html`, `assets/styles.css`, `assets/app.js`, Chart.js, Leaflet) — no backend or build step required; ready for GitHub Pages.

## Project Structure

```text
bluetokai-cx-dashboard/
├── index.html                  # Single-page static dashboard
├── assets/
│   ├── styles.css              # Light, mobile-responsive styling
│   └── app.js                  # Client-side rendering from data/dashboard-data.json
├── data/
│   ├── cafes.json / .csv       # Deduplicated active Blue Tokai cafes in India
│   ├── cafes_metrics.csv       # Per-cafe computed metrics
│   ├── reviews_cleaned.*       # All cleaned & deduplicated reviews (no personal data)
│   ├── reviews_text.*          # Full-text reviews with theme tags
│   ├── reviews_rating_only.*   # Rating-only reviews (no text)
│   ├── dashboard-data.json     # Pre-computed metrics payload read by index.html
│   └── raw/                    # Anonymized raw collection outputs & run logs
├── scripts/
│   ├── utils.mjs
│   ├── 1-collect-cafes.mjs     # Discover cafes via Google Places API (New)
│   ├── 2-collect-reviews.mjs   # Collect newest reviews via Apify (personalData: false)
│   ├── 2b-resume-and-collect.mjs # Hybrid Apify + Google Places API v1 review collector
│   ├── 3-clean-and-tag.mjs     # Clean, dedupe, detect language, tag text reviews across 13 themes
│   ├── 4-compute-metrics.mjs   # Compute network, city, monthly, cafe, rank & theme metrics
│   └── 5-verify-checks.mjs     # Recompute 5 metrics from raw data & scan for personal data
└── README.md
```

## How to Re-Run the Data Pipeline

Requires **Node.js 20+** (uses native `fetch` and `--env-file`, no `npm install` needed).

1. Copy `.env.example` to `.env` and fill in your API keys (never commit `.env`):
   ```bash
   cp .env.example .env
   ```
   - `GOOGLE_PLACES_API_KEY`: Google Places API (New) key for cafe discovery (and Place Details fallback).
   - `APIFY_TOKENS`: Apify API token(s) for `compass/google-maps-reviews-scraper` (`personalData: false`).
   - `GEMINI_API_KEY` (optional): Gemini API key for LLM theme tagging (falls back to deterministic keyword rules if omitted or rate-limited).

2. Run the pipeline scripts in order:
   ```bash
   node --env-file=.env scripts/1-collect-cafes.mjs
   node --env-file=.env scripts/2-collect-reviews.mjs
   node --env-file=.env scripts/3-clean-and-tag.mjs
   # Inspect data/raw/manual-audit-sample-50.json and update data/raw/manual-audit-result.json
   node scripts/4-compute-metrics.mjs
   node scripts/5-verify-checks.mjs
   ```

## Local Preview & GitHub Pages Deployment

Preview locally with any static HTTP server:
```bash
python3 -m http.server 8080
# Open http://localhost:8080
```

To deploy to **GitHub Pages** (e.g., repo `bluetokai-cx-dashboard`):
1. Push this folder to GitHub (`.env` is gitignored).
2. In repository **Settings → Pages**, set **Source** to **Deploy from a branch** → `main` → `/ (root)`.
3. GitHub Pages will serve `index.html` directly with zero build step.
