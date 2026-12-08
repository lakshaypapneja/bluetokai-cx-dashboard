import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const RAW_DIR = path.join(ROOT, 'data', 'raw');
const DATA_DIR = path.join(ROOT, 'data');

const rawReviews = JSON.parse(fs.readFileSync(path.join(RAW_DIR, 'reviews-raw.json'), 'utf8'));
const cafes = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'cafes.json'), 'utf8'));
const dash = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'dashboard-data.json'), 'utf8'));

const cafeIds = new Set(cafes.map((c) => c.place_id));

// Recompute from raw data independently
const deduped = new Map();
for (const r of rawReviews) {
  if (r.error && !r.stars) continue;
  if (!r.place_id || !cafeIds.has(r.place_id)) continue;
  const stars = Math.round(Number(r.stars || 0));
  if (stars < 1 || stars > 5) continue;
  const text = (r.text || '').replace(/\s+/g, ' ').trim();
  const ms = r.published_at ? Date.parse(r.published_at) : NaN;
  const d = Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : 'nodate';
  const id = r.review_id || `${r.place_id}::${d}::${stars}::${text.slice(0, 40)}`;
  if (!deduped.has(id)) deduped.set(id, { place_id: r.place_id, stars, text });
}
const cleaned = Array.from(deduped.values());

const check1_collected = cleaned.length;
const check2_withText = cleaned.filter((r) => r.text.length > 0).length;
const check3_avgRating = Math.round((cleaned.reduce((s, r) => s + r.stars, 0) / cleaned.length) * 100) / 100;
const check4_pct12 = Math.round((cleaned.filter((r) => r.stars <= 2).length / cleaned.length) * 1000) / 10;
const check5_googleSum = cafes.reduce((s, c) => s + Number(c.google_review_count || 0), 0);

const checks = [
  ['1. Total collected reviews', check1_collected, dash.network.reviews_collected],
  ['2. Reviews with text', check2_withText, dash.network.reviews_with_text],
  ['3. Avg rating (collected)', check3_avgRating, dash.network.avg_rating_collected],
  ['4. % 1-2 star reviews', check4_pct12, dash.network.pct_1_2_star],
  ['5. Total Google reviews shown', check5_googleSum, dash.network.total_google_reviews_shown],
];

console.log('=== INDEPENDENT RECOMPUTATION FROM RAW DATA ===');
let allMatch = true;
for (const [label, rawVal, dashVal] of checks) {
  const ok = rawVal === dashVal;
  if (!ok) allMatch = false;
  console.log(`  ${ok ? 'PASS' : 'FAIL'} ${label}: raw=${rawVal} vs dashboard=${dashVal}`);
}

// Check privacy: ensure NO reviewer/PII keys exist in any JSON file under data/
const forbiddenKeys = new Set([
  'name', 'reviewerName', 'reviewerId', 'reviewerUrl', 'reviewerPhotoUrl',
  'authorAttribution', 'author_name', 'author_url', 'profile_photo_url', 'email', 'phone',
]);

console.log('\n=== PRIVACY & QUOTE LENGTH CHECK ===');
let piiIssues = 0;
for (const rel of ['data/raw/reviews-raw.json', 'data/reviews_cleaned.json', 'data/reviews_text.json', 'data/reviews_rating_only.json']) {
  const arr = JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
  const sampleKeys = arr.length > 0 ? Object.keys(arr[0]) : [];
  const bad = sampleKeys.filter((k) => forbiddenKeys.has(k));
  console.log(`  ${bad.length === 0 ? 'PASS' : 'FAIL'} ${rel}: keys=${sampleKeys.join(', ')}`);
  if (bad.length > 0) piiIssues++;
}

let quoteIssues = 0;
for (const t of dash.themes) {
  for (const q of t.example_quotes || []) {
    const wc = q.quote.trim().split(/\s+/).length;
    if (wc > 20) {
      console.log(`  FAIL Quote >20 words (${wc}) in ${t.theme}: "${q.quote}"`);
      quoteIssues++;
    }
  }
}
console.log(`  ${quoteIssues === 0 ? 'PASS' : 'FAIL'} All theme example quotes <= 20 words (${quoteIssues} violations)`);

if (!allMatch || piiIssues > 0 || quoteIssues > 0) {
  process.exit(1);
}
console.log('\nAll verification checks PASSED.');
