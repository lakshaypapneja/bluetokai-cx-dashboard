import fs from 'node:fs';
import path from 'node:path';
import { getApifyTokens, getAllTokenBudgets, writeCsv } from './utils.mjs';

const ROOT = process.cwd();
const RAW_DIR = path.join(ROOT, 'data', 'raw');
const DATA_DIR = path.join(ROOT, 'data');

const APIFY_TOKENS = getApifyTokens();
const GOOGLE_PLACES_API_KEY = process.env.GOOGLE_PLACES_API_KEY?.trim();

const EXISTING_RUNS = [
  { id: 'jE9G2PoZTAhcvXXj1', chunk: 1 },
  { id: 'EyYAh8xob2quDdQIa', chunk: 2 },
  { id: '4bnhcqHsR16iPehAD', chunk: 3 },
];

// Strip all personal/reviewer-identifying fields immediately upon ingestion
function sanitizeApifyReview(r, fallbackPlaceId) {
  return {
    review_id: r.reviewId || null,
    place_id: r.placeId || r.place_id || fallbackPlaceId || null,
    source_tool: 'apify:compass/google-maps-reviews-scraper',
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

function sanitizePlacesApiReview(r, placeId) {
  return {
    review_id: r.name || null, // Google Places review resource ID (no reviewer name)
    place_id: placeId,
    source_tool: 'google-places-api-v1',
    published_at: r.publishTime || null,
    stars: r.rating ?? null,
    text: r.text?.text || '',
    original_text: r.originalText?.text || r.text?.text || '',
    original_language: r.originalText?.languageCode || r.text?.languageCode || null,
    translated_language: r.text?.languageCode || null,
    owner_reply_text: null,
    owner_reply_date: null,
    error: null,
  };
}

async function pollAndFetchRun(runId, token, cafeByUrl, label) {
  let status = 'RUNNING';
  let usageUsd = 0;
  let datasetId = null;

  while (!['SUCCEEDED', 'FAILED', 'ABORTED', 'TIMED-OUT'].includes(status)) {
    const pollRes = await fetch(
      `https://api.apify.com/v2/actor-runs/${runId}?token=${encodeURIComponent(token)}`
    );
    const pollData = (await pollRes.json()).data;
    status = pollData.status;
    usageUsd = pollData.usageTotalUsd || 0;
    datasetId = pollData.defaultDatasetId;
    console.log(`  [${label}] run=${runId} status=${status} cost=$${usageUsd.toFixed(4)}`);
    if (!['SUCCEEDED', 'FAILED', 'ABORTED', 'TIMED-OUT'].includes(status)) {
      await new Promise((r) => setTimeout(r, 10000));
    }
  }

  let items = [];
  if (datasetId) {
    const itemsRes = await fetch(
      `https://api.apify.com/v2/datasets/${datasetId}/items?token=${encodeURIComponent(token)}&clean=true&format=json`
    );
    if (itemsRes.ok) {
      const raw = await itemsRes.json();
      items = raw.map((r) => {
        const fb = cafeByUrl.get(r.url)?.place_id || cafeByUrl.get(r.searchPageUrl)?.place_id || null;
        return sanitizeApifyReview(r, fb);
      });
    }
  }

  console.log(`  [${label}] finished: ${items.length} records ($${usageUsd.toFixed(4)})`);
  return {
    log: {
      label,
      run_id: runId,
      status,
      usage_usd: +usageUsd.toFixed(4),
      records: items.length,
    },
    items,
  };
}

async function fetchPlacesApiReviews(placeId) {
  const res = await fetch(
    `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?languageCode=en`,
    {
      headers: {
        'X-Goog-Api-Key': GOOGLE_PLACES_API_KEY,
        'X-Goog-FieldMask': 'reviews',
      },
    }
  );
  if (!res.ok) {
    throw new Error(`Places Details ${res.status}: ${(await res.text()).slice(0, 150)}`);
  }
  const data = await res.json();
  return (data.reviews || []).map((r) => sanitizePlacesApiReview(r, placeId));
}

async function main() {
  const runDate = new Date().toISOString();
  const cafes = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'cafes.json'), 'utf8'));
  const cafeById = new Map(cafes.map((c) => [c.place_id, c]));
  const cafeByUrl = new Map(cafes.filter((c) => c.maps_url).map((c) => [c.maps_url, c]));

  // Token #3 (index 2 in 0-based array) is the one running EXISTING_RUNS
  const tok3 = APIFY_TOKENS[2];
  const allSanitizedRaw = [];
  const runLogs = [];

  console.log('1) Collecting datasets from 3 running Apify chunks on Token #3...');
  const existingResults = await Promise.all(
    EXISTING_RUNS.map((r) => pollAndFetchRun(r.id, tok3, cafeByUrl, `Apify Chunk ${r.chunk}`))
  );
  for (const res of existingResults) {
    runLogs.push(res.log);
    allSanitizedRaw.push(...res.items);
  }

  // Count what we have so far per cafe
  const countsByCafe = new Map();
  for (const r of allSanitizedRaw) {
    if (r.error && !r.stars) continue;
    if (!r.place_id || !cafeById.has(r.place_id)) continue;
    const stars = Number(r.stars || 0);
    if (stars < 1 || stars > 5) continue;
    countsByCafe.set(r.place_id, (countsByCafe.get(r.place_id) || 0) + 1);
  }

  const remainingCafes = cafes.filter(
    (c) => c.google_review_count > 0 && c.maps_url && (countsByCafe.get(c.place_id) || 0) === 0
  );
  console.log(`\nAfter initial 3 Apify chunks: ${allSanitizedRaw.length} records across ${countsByCafe.size} cafes. ${remainingCafes.length} cafes still need reviews.`);

  // Check remaining budgets on Token #2 & Token #3 (skip Token #1 which has public-actor-disabled)
  const workingTokens = APIFY_TOKENS.slice(1);
  const budgets = await getAllTokenBudgets(workingTokens);
  for (const b of budgets) {
    console.log(`  Working Apify Token #${b.index + 1}: $${b.remaining.toFixed(2)} remaining`);
  }

  // If any working token has >= $0.18 left, run one more Apify batch on the highest-review remaining cafes
  budgets.sort((a, b) => b.remaining - a.remaining);
  for (const b of budgets) {
    const stillMissing = cafes.filter(
      (c) => c.google_review_count > 0 && c.maps_url && (countsByCafe.get(c.place_id) || 0) === 0
    );
    if (stillMissing.length === 0) break;
    const usable = Math.max(0, b.remaining - 0.05);
    if (usable < 0.15) continue;

    // Estimate ~0.0005 per review; pull 20 reviews/cafe for as many cafes as budget allows
    const maxAffordableReviews = Math.floor(usable / 0.0006);
    const batchCount = Math.min(stillMissing.length, Math.max(5, Math.floor(maxAffordableReviews / 25)));
    const batch = stillMissing.slice(0, batchCount);
    const maxRev = Math.min(40, Math.max(15, Math.floor(maxAffordableReviews / batch.length)));

    console.log(`2) Running bonus Apify chunk on Token #${b.index + 1} ($${usable.toFixed(2)} usable): ${batch.length} cafes x ${maxRev} reviews...`);
    try {
      const startRes = await fetch(
        `https://api.apify.com/v2/acts/compass~google-maps-reviews-scraper/runs?token=${encodeURIComponent(b.token)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            startUrls: batch.map((c) => ({ url: c.maps_url, userData: { place_id: c.place_id } })),
            maxReviews: maxRev,
            reviewsSort: 'newest',
            language: 'en',
            personalData: false,
          }),
        }
      );
      if (!startRes.ok) {
        console.warn(`  Bonus chunk skipped (${startRes.status}): ${(await startRes.text()).slice(0, 150)}`);
        continue;
      }
      const runInfo = (await startRes.json()).data;
      const res = await pollAndFetchRun(runInfo.id, b.token, cafeByUrl, `Apify Bonus Token#${b.index + 1}`);
      runLogs.push(res.log);
      allSanitizedRaw.push(...res.items);
      for (const r of res.items) {
        if (r.error && !r.stars) continue;
        if (!r.place_id || !cafeById.has(r.place_id)) continue;
        const stars = Number(r.stars || 0);
        if (stars >= 1 && stars <= 5) {
          countsByCafe.set(r.place_id, (countsByCafe.get(r.place_id) || 0) + 1);
        }
      }
    } catch (err) {
      console.warn(`  Bonus chunk error: ${err.message}`);
    }
  }

  // 3) For all remaining cafes with google_review_count > 0 and 0 Apify reviews, pull up to 5 public reviews via official Google Places API (New)
  const forPlacesApi = cafes.filter(
    (c) => c.google_review_count > 0 && (countsByCafe.get(c.place_id) || 0) === 0
  );
  let placesApiReviewsCount = 0;
  let placesApiFailures = [];

  if (GOOGLE_PLACES_API_KEY && forPlacesApi.length > 0) {
    console.log(`\n3) Fetching official Google Places API (v1) reviews for remaining ${forPlacesApi.length} cafes (up to 5 reviews/cafe)...`);
    const CONCURRENCY = 8;
    for (let i = 0; i < forPlacesApi.length; i += CONCURRENCY) {
      const wave = forPlacesApi.slice(i, i + CONCURRENCY);
      const results = await Promise.allSettled(
        wave.map(async (c) => ({ cafe: c, items: await fetchPlacesApiReviews(c.place_id) }))
      );
      for (let j = 0; j < results.length; j++) {
        const r = results[j];
        if (r.status === 'fulfilled') {
          const { cafe, items } = r.value;
          allSanitizedRaw.push(...items);
          placesApiReviewsCount += items.length;
          if (items.length > 0) {
            countsByCafe.set(cafe.place_id, (countsByCafe.get(cafe.place_id) || 0) + items.length);
          }
        } else {
          placesApiFailures.push({ place_id: wave[j].place_id, name: wave[j].name, error: r.reason?.message || String(r.reason) });
        }
      }
    }
    console.log(`  Google Places API returned ${placesApiReviewsCount} reviews (${placesApiFailures.length} failures).`);
  }

  // Save anonymized raw data
  fs.writeFileSync(path.join(RAW_DIR, 'reviews-raw.json'), JSON.stringify(allSanitizedRaw, null, 2));
  writeCsv(
    path.join(RAW_DIR, 'reviews-raw.csv'),
    ['review_id', 'place_id', 'source_tool', 'published_at', 'stars', 'original_language', 'text', 'original_text', 'owner_reply_text', 'owner_reply_date', 'error'],
    allSanitizedRaw
  );

  const failedOrZero = cafes
    .filter((c) => (countsByCafe.get(c.place_id) || 0) === 0)
    .map((c) => ({
      place_id: c.place_id,
      name: c.name,
      city: c.city,
      google_review_count: c.google_review_count,
      reason: c.google_review_count === 0 ? 'zero_reviews_on_google' : 'no_reviews_returned',
    }));

  const apifyTotalCost = runLogs.reduce((s, l) => s + l.usage_usd, 0);
  const apifyRecords = allSanitizedRaw.filter((r) => r.source_tool?.startsWith('apify:')).length;
  const placesRecords = allSanitizedRaw.filter((r) => r.source_tool === 'google-places-api-v1').length;

  const reviewsLog = {
    run_date: runDate,
    tools: [
      'Apify compass/google-maps-reviews-scraper (personalData: false)',
      'Google Places API (New) v1 Place Details (reviews field)',
    ],
    cafes_total: cafes.length,
    cafes_with_reviews: countsByCafe.size,
    cafes_failed_or_zero: failedOrZero.length,
    total_raw_records: allSanitizedRaw.length,
    apify_records: apifyRecords,
    google_places_api_records: placesRecords,
    total_apify_cost_usd: +apifyTotalCost.toFixed(4),
    apify_runs: runLogs,
    places_api_failures: placesApiFailures,
    failed_or_zero_cafes: failedOrZero,
    reviews_retrieved_per_cafe: Object.fromEntries(countsByCafe),
  };

  fs.writeFileSync(path.join(RAW_DIR, 'reviews-log.json'), JSON.stringify(reviewsLog, null, 2));
  console.log(`\nDONE! Collected ${allSanitizedRaw.length} raw records (${apifyRecords} Apify + ${placesRecords} Places API) across ${countsByCafe.size}/${cafes.length} cafes. Total Apify cost: $${apifyTotalCost.toFixed(4)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
