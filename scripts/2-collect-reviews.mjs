import fs from 'node:fs';
import path from 'node:path';
import { getApifyTokens, getAllTokenBudgets, writeCsv } from './utils.mjs';

const ROOT = process.cwd();
const RAW_DIR = path.join(ROOT, 'data', 'raw');
const DATA_DIR = path.join(ROOT, 'data');

fs.mkdirSync(RAW_DIR, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

const APIFY_TOKENS = getApifyTokens();

// Strip all personal/reviewer-identifying fields immediately upon ingestion
function sanitizeRawReview(r, fallbackPlaceId) {
  return {
    review_id: r.reviewId || null,
    place_id: r.placeId || r.place_id || fallbackPlaceId || null,
    url: r.url || null,
    published_at: r.publishedAtDate || r.publishAt || null,
    stars: r.stars ?? r.rating ?? null,
    text: r.textTranslated || r.text || '',
    original_text: r.text || '',
    original_language: r.originalLanguage || null,
    translated_language: r.translatedLanguage || null,
    owner_reply_text: r.responseFromOwnerText || null,
    owner_reply_date: r.responseFromOwnerDate || null,
    error: r.error || null,
  };
}

async function main() {
  if (APIFY_TOKENS.length === 0) {
    console.error('Error: APIFY_TOKENS is required in .env');
    process.exit(1);
  }

  const cafesPath = path.join(DATA_DIR, 'cafes.json');
  if (!fs.existsSync(cafesPath)) {
    console.error('Error: data/cafes.json not found. Run 1-collect-cafes.mjs first.');
    process.exit(1);
  }

  const runDate = new Date().toISOString();
  const cafes = JSON.parse(fs.readFileSync(cafesPath, 'utf8'));
  const cafesToScrape = cafes.filter((c) => c.google_review_count > 0 && c.maps_url);
  const cafesZeroOnGoogle = cafes.filter((c) => !(c.google_review_count > 0 && c.maps_url));

  const budgets = await getAllTokenBudgets(APIFY_TOKENS);
  budgets.sort((a, b) => b.remaining - a.remaining);
  const chosen = budgets[0];

  console.log('Apify token budgets:');
  for (const b of budgets) {
    console.log(`  Token #${b.index}: $${b.used.toFixed(2)} used / $${b.max.toFixed(2)} max ($${b.remaining.toFixed(2)} remaining)`);
  }

  if (!chosen || chosen.remaining < 1.0) {
    console.error('Error: Insufficient Apify credit remaining.');
    process.exit(1);
  }

  const maxReviews = Math.min(150, Math.max(20, Number(process.env.REVIEWS_PER_CAFE || 100)));
  console.log(`Fetching up to ${maxReviews} newest reviews per cafe for ${cafesToScrape.length} cafes (${cafesZeroOnGoogle.length} have 0 reviews on Google)...`);

  const CHUNK_SIZE = 35;
  const CONCURRENCY = 3;
  const chunks = [];
  for (let i = 0; i < cafesToScrape.length; i += CHUNK_SIZE) {
    chunks.push(cafesToScrape.slice(i, i + CHUNK_SIZE));
  }

  const cafeByUrl = new Map(cafes.filter((c) => c.maps_url).map((c) => [c.maps_url, c]));
  const allSanitizedRaw = [];
  const runLogs = [];
  const failedChunks = [];

  async function runChunk(chunk, chunkIdx) {
    const startUrls = chunk.map((c) => ({
      url: c.maps_url,
      userData: { place_id: c.place_id },
    }));

    const input = {
      startUrls,
      maxReviews,
      reviewsSort: 'newest',
      language: 'en',
      personalData: false,
    };

    const startRes = await fetch(
      `https://api.apify.com/v2/acts/compass~google-maps-reviews-scraper/runs?token=${encodeURIComponent(chosen.token)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      }
    );

    if (!startRes.ok) {
      throw new Error(`Chunk ${chunkIdx} start failed: ${startRes.status} ${await startRes.text()}`);
    }

    const runInfo = (await startRes.json()).data;
    console.log(`Started chunk ${chunkIdx}/${chunks.length}: run=${runInfo.id} (${chunk.length} cafes)`);

    let status = runInfo.status;
    let usageUsd = 0;
    while (!['SUCCEEDED', 'FAILED', 'ABORTED', 'TIMED-OUT'].includes(status)) {
      await new Promise((r) => setTimeout(r, 10000));
      const pollRes = await fetch(
        `https://api.apify.com/v2/actor-runs/${runInfo.id}?token=${encodeURIComponent(chosen.token)}`
      );
      const pollData = (await pollRes.json()).data;
      status = pollData.status;
      usageUsd = pollData.usageTotalUsd || 0;
      console.log(`  Chunk ${chunkIdx}/${chunks.length}: status=${status} | cost=$${usageUsd.toFixed(4)}`);
    }

    const itemsRes = await fetch(
      `https://api.apify.com/v2/datasets/${runInfo.defaultDatasetId}/items?token=${encodeURIComponent(chosen.token)}&clean=true&format=json`
    );
    if (!itemsRes.ok) {
      throw new Error(`Dataset fetch failed for chunk ${chunkIdx}: ${itemsRes.status}`);
    }
    const items = await itemsRes.json();
    const sanitized = items.map((r) => {
      const fallbackPlaceId =
        cafeByUrl.get(r.url)?.place_id || cafeByUrl.get(r.searchPageUrl)?.place_id || null;
      return sanitizeRawReview(r, fallbackPlaceId);
    });

    console.log(`  Finished chunk ${chunkIdx}/${chunks.length}: ${sanitized.length} records ($${usageUsd.toFixed(4)})`);
    return {
      log: {
        chunk: chunkIdx,
        run_id: runInfo.id,
        status,
        usage_usd: +usageUsd.toFixed(4),
        cafes_in_chunk: chunk.length,
        records: sanitized.length,
      },
      items: sanitized,
    };
  }

  for (let i = 0; i < chunks.length; i += CONCURRENCY) {
    const wave = chunks.slice(i, i + CONCURRENCY);
    const results = await Promise.allSettled(
      wave.map((chunk, idx) => runChunk(chunk, i + idx + 1))
    );
    for (let j = 0; j < results.length; j++) {
      const r = results[j];
      if (r.status === 'fulfilled') {
        runLogs.push(r.value.log);
        allSanitizedRaw.push(...r.value.items);
      } else {
        const errMsg = r.reason?.message || String(r.reason);
        console.error(`  Chunk ${i + j + 1} error:`, errMsg);
        failedChunks.push({ chunk: i + j + 1, error: errMsg });
      }
    }
  }

  // Save anonymized raw data (JSON + CSV) — zero personal data
  fs.writeFileSync(path.join(RAW_DIR, 'reviews-raw.json'), JSON.stringify(allSanitizedRaw, null, 2));
  writeCsv(
    path.join(RAW_DIR, 'reviews-raw.csv'),
    ['review_id', 'place_id', 'published_at', 'stars', 'original_language', 'text', 'original_text', 'owner_reply_text', 'owner_reply_date', 'error'],
    allSanitizedRaw
  );

  // Per-cafe counts
  const cafeIds = new Set(cafes.map((c) => c.place_id));
  const countsByCafe = new Map();
  for (const r of allSanitizedRaw) {
    if (r.error && !r.stars) continue;
    if (!r.place_id || !cafeIds.has(r.place_id)) continue;
    const stars = Number(r.stars || 0);
    if (stars < 1 || stars > 5) continue;
    countsByCafe.set(r.place_id, (countsByCafe.get(r.place_id) || 0) + 1);
  }

  const failedOrZero = cafes
    .filter((c) => (countsByCafe.get(c.place_id) || 0) === 0)
    .map((c) => ({
      place_id: c.place_id,
      name: c.name,
      city: c.city,
      google_review_count: c.google_review_count,
      reason: c.google_review_count === 0 ? 'zero_reviews_on_google' : 'scraper_returned_zero',
    }));

  const totalCost = runLogs.reduce((s, l) => s + l.usage_usd, 0);
  const reviewsLog = {
    run_date: runDate,
    tool: 'Apify compass/google-maps-reviews-scraper (personalData: false)',
    max_reviews_per_cafe: maxReviews,
    cafes_total: cafes.length,
    cafes_attempted: cafesToScrape.length,
    cafes_with_reviews: countsByCafe.size,
    cafes_failed_or_zero: failedOrZero.length,
    total_raw_records: allSanitizedRaw.length,
    total_apify_cost_usd: +totalCost.toFixed(4),
    failed_chunks: failedChunks,
    runs: runLogs,
    failed_or_zero_cafes: failedOrZero,
    reviews_retrieved_per_cafe: Object.fromEntries(countsByCafe),
  };

  fs.writeFileSync(path.join(RAW_DIR, 'reviews-log.json'), JSON.stringify(reviewsLog, null, 2));
  console.log(`\nSaved ${allSanitizedRaw.length} raw anonymized records across ${countsByCafe.size}/${cafes.length} cafes. Total Apify cost: $${totalCost.toFixed(4)}`);
  if (failedOrZero.length > 0) {
    console.log(`Cafes with 0 reviews retrieved: ${failedOrZero.length}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
