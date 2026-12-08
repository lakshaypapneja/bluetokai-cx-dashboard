import fs from 'node:fs';
import path from 'node:path';
import { THEMES, THEME_LABELS, writeCsv } from './utils.mjs';

const ROOT = process.cwd();
const RAW_DIR = path.join(ROOT, 'data', 'raw');
const DATA_DIR = path.join(ROOT, 'data');

const MIN_REVIEWS_FOR_RANK = 15;
const MIN_REVIEWS_PER_WINDOW = 10;
const TREND_DOWN_THRESHOLD = -0.2;

function round2(n) {
  return n === null || n === undefined || Number.isNaN(n) ? null : Math.round(n * 100) / 100;
}

function round1(n) {
  return n === null || n === undefined || Number.isNaN(n) ? null : Math.round(n * 10) / 10;
}

const THEME_SNIPPET_RX = {
  'coffee quality': /\b(coffee|espresso|latte|cappuccino|americano|mocha|cold\s*brew|pour\s*over|cortado|flat\s*white|beans|brew|barista)\b/i,
  'taste/freshness': /\b(taste|tasty|fresh|stale|burnt|watery|bitter|sour|sweet|bland|flavor|flavour|aroma|lukewarm|soggy|dry|cold)\b/i,
  'food': /\b(food|croissant|sandwich|bakery|pastry|cake|brownie|cookie|muffin|toast|salad|wrap|burger|breakfast|snack|sourdough|bagel|puff)\b/i,
  'staff behaviour': /\b(staff|barista|server|waiter|manager|rude|polite|friendly|welcoming|helpful|attentive|courteous|attitude|hospitality)\b/i,
  'service speed': /\b(slow|fast|quick|wait|waiting|delay|delayed|minutes|mins|prompt|late|forever|long\s+time)\b/i,
  'cleanliness': /\b(clean|dirty|hygiene|hygienic|unhygienic|washroom|restroom|toilet|flies|mosquito|insect|dust|messy|tidy|filthy|stain)\b/i,
  'ambience/seating': /\b(ambience|ambiance|vibe|vibes|atmosphere|decor|interior|seating|seat|seats|chair|table|cozy|cosy|spacious|cramped|crowded|outdoor|ac)\b/i,
  'noise': /\b(noise|noisy|loud|music|quiet|peaceful|calm|chaotic|volume|acoustic)\b/i,
  'pricing/value': /\b(price|prices|pricing|expensive|overpriced|costly|pricey|value|worth|affordable|portion|quantity)\b/i,
  'billing/payment': /\b(bill|billing|payment|upi|card|cash|receipt|invoice|overcharge|charged|gst|refund|discount|coupon|offer)\b/i,
  'packaging/online order': /\b(swiggy|zomato|delivery|delivered|online\s+order|packaging|packed|spill|spilled|leaked|takeaway|parcel|missing\s+item|wrong\s+order)\b/i,
  'wifi/work-friendliness': /\b(wifi|wi-fi|internet|working|laptop|plug|socket|charging|power\s+outlet|wfh|meeting|study|remote\s+work)\b/i,
  'parking/location': /\b(parking|park|valet|location|located|accessible|entrance|hard\s+to\s+find|metro)\b/i,
};

// Trim a review quote to <= 18 words, extract the theme-relevant sentence, strip HTML/URLs, and ensure zero personal names
function makeShortAnonymizedQuote(text, theme, maxWords = 18) {
  if (!text) return null;
  let s = text
    .replace(/<br\s*\/?>/gi, '. ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\S+@\S+\.\S+/g, '')
    .replace(/\b\+?\d[\d\s\-()]{7,}\b/g, '')
    .replace(/[⭐★🌟🔥💯😍🤩😊👌❤️📖💻☕🥪🍟🍗🪑✨👍🎀🤎💙🤍😜😄]+/g, '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const sentences = s.split(/(?<=[.!?])\s+/).map((x) => x.trim()).filter(Boolean);
  const rx = THEME_SNIPPET_RX[theme];
  let candidate = (rx && sentences.find((sent) => rx.test(sent))) || sentences[0] || s;

  // Reject quotes that likely mention a person's name
  if (/\b(mr\.|mrs\.|ms\.|thank(s| you)\s+(to\s+)?[A-Z][a-z]+|server,\s*[A-Z][a-z]+|from\s+[A-Z][a-z]+|by\s+[A-Z][a-z]+)\b/.test(candidate) || /[-–—]\s*[A-Z][a-z]+$/.test(candidate)) {
    return null;
  }
  // Reject quotes starting with a capitalized non-standard first word followed by "was/is/has/served/helped"
  if (/^[A-Z][a-z]+\s+(was|is|has|served|helped|made|took|gave)\b/.test(candidate) &&
      !/^(Coffee|Food|Service|Staff|Ambience|Ambiance|Cleanliness|Music|Parking|Wifi|Pricing|Everything|Place|Location|Delivery|Packaging|Taste|Latte|Cappuccino|Espresso|Croissant|Sandwich|Menu|Seating|Cafe|It|This|That|They|There|The)\b/.test(candidate)) {
    return null;
  }
  if (/^[A-Z][a-z]+\s+[A-Z][a-z]+\s+(was|is|has|served|helped|took)\b/.test(candidate)) {
    return null;
  }
  // Skip AI-generated Google summary style snippets
  if (/^Diners like this/i.test(candidate)) return null;

  const words = candidate.split(/\s+/).filter(Boolean);
  if (words.length < 5) return null;
  if (words.length > maxWords) {
    candidate = words.slice(0, maxWords).join(' ').replace(/[,;:\-]+$/, '') + '…';
  }
  return candidate;
}

function main() {
  const cafes = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'cafes.json'), 'utf8'));
  const allReviews = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'reviews_cleaned.json'), 'utf8'));
  const textReviews = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'reviews_text.json'), 'utf8'));
  const ratingOnlyReviews = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'reviews_rating_only.json'), 'utf8'));
  const cafesLog = JSON.parse(fs.readFileSync(path.join(RAW_DIR, 'cafes-log.json'), 'utf8'));
  const reviewsLog = JSON.parse(fs.readFileSync(path.join(RAW_DIR, 'reviews-log.json'), 'utf8'));
  const cleanLog = JSON.parse(fs.readFileSync(path.join(RAW_DIR, 'clean-tag-log.json'), 'utf8'));

  const auditPath = path.join(RAW_DIR, 'manual-audit-result.json');
  const manualAudit = fs.existsSync(auditPath)
    ? JSON.parse(fs.readFileSync(auditPath, 'utf8'))
    : { checked: 0, matched: 0, note: 'Pending manual audit' };

  // Anchor 90-day windows to the latest review timestamp in the collected dataset
  const validDates = allReviews
    .map((r) => (r.published_at ? Date.parse(r.published_at) : NaN))
    .filter((ms) => Number.isFinite(ms));
  const minDateMs = Math.min(...validDates);
  const maxDateMs = Math.max(...validDates);
  const DAY_MS = 24 * 60 * 60 * 1000;

  const recentStartMs = maxDateMs - 90 * DAY_MS;
  const prevStartMs = maxDateMs - 180 * DAY_MS;

  const dateRange = {
    earliest_review: new Date(minDateMs).toISOString().slice(0, 10),
    latest_review: new Date(maxDateMs).toISOString().slice(0, 10),
    recent_90d_start: new Date(recentStartMs).toISOString().slice(0, 10),
    recent_90d_end: new Date(maxDateMs).toISOString().slice(0, 10),
    prev_90d_start: new Date(prevStartMs).toISOString().slice(0, 10),
    prev_90d_end: new Date(recentStartMs - DAY_MS).toISOString().slice(0, 10),
  };

  // Group reviews by cafe
  const reviewsByCafe = new Map();
  const textByCafe = new Map();
  for (const r of allReviews) {
    if (!reviewsByCafe.has(r.place_id)) reviewsByCafe.set(r.place_id, []);
    reviewsByCafe.get(r.place_id).push(r);
  }
  for (const r of textReviews) {
    if (!textByCafe.has(r.place_id)) textByCafe.set(r.place_id, []);
    textByCafe.get(r.place_id).push(r);
  }

  // Per-cafe metrics
  const cafeMetrics = cafes.map((c) => {
    const revs = reviewsByCafe.get(c.place_id) || [];
    const txtRevs = textByCafe.get(c.place_id) || [];
    const collected = revs.length;
    const avgCollected = collected > 0 ? revs.reduce((s, r) => s + r.stars, 0) / collected : null;
    const negCount = revs.filter((r) => r.stars <= 2).length;
    const pctNeg = collected > 0 ? (negCount / collected) * 100 : null;

    // 90-day windows
    const recent = [];
    const prev = [];
    for (const r of revs) {
      if (!r.published_at) continue;
      const ms = Date.parse(r.published_at);
      if (!Number.isFinite(ms)) continue;
      if (ms >= recentStartMs && ms <= maxDateMs) recent.push(r.stars);
      else if (ms >= prevStartMs && ms < recentStartMs) prev.push(r.stars);
    }

    const recentAvg = recent.length > 0 ? recent.reduce((a, b) => a + b, 0) / recent.length : null;
    const prevAvg = prev.length > 0 ? prev.reduce((a, b) => a + b, 0) / prev.length : null;
    const hasEnoughForTrend = recent.length >= MIN_REVIEWS_PER_WINDOW && prev.length >= MIN_REVIEWS_PER_WINDOW;
    const trendDelta = hasEnoughForTrend ? round2(recentAvg - prevAvg) : null;
    const trendingDown = hasEnoughForTrend && trendDelta <= TREND_DOWN_THRESHOLD;

    // Top negative themes for this cafe
    const negThemeCounts = new Map();
    for (const r of txtRevs) {
      for (const tg of r.tags || []) {
        if (tg.sentiment === 'negative') {
          negThemeCounts.set(tg.theme, (negThemeCounts.get(tg.theme) || 0) + 1);
        }
      }
    }
    const topNegativeThemes = Array.from(negThemeCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([theme, count]) => ({ theme, label: THEME_LABELS[theme] || theme, count }));

    // One short anonymized 1-2 star quote for cafes with negative reviews
    let sampleNegativeQuote = null;
    for (const r of txtRevs) {
      if (r.stars > 2) continue;
      const primaryNegTheme = (r.tags || []).find((t) => t.sentiment === 'negative')?.theme || topNegativeThemes[0]?.theme || 'coffee quality';
      const q = makeShortAnonymizedQuote(r.text, primaryNegTheme, 18);
      if (q) {
        sampleNegativeQuote = { quote: q, stars: r.stars, date: r.published_date };
        break;
      }
    }

    return {
      place_id: c.place_id,
      name: c.name,
      address: c.address,
      city: c.city,
      state: c.state,
      lat: c.lat,
      lng: c.lng,
      maps_url: c.maps_url,
      google_rating: c.google_rating,
      google_review_count: c.google_review_count,
      collected_reviews: collected,
      text_reviews: txtRevs.length,
      avg_rating_collected: round2(avgCollected),
      pct_1_2_star: round1(pctNeg),
      neg_1_2_count: negCount,
      recent_90d_count: recent.length,
      recent_90d_avg: round2(recentAvg),
      prev_90d_count: prev.length,
      prev_90d_avg: round2(prevAvg),
      trend_eligible: hasEnoughForTrend,
      trend_delta: trendDelta,
      trending_down: trendingDown,
      top_negative_themes: topNegativeThemes,
      sample_negative_quote: sampleNegativeQuote,
    };
  });

  // Network metrics
  const cafesCovered = cafeMetrics.filter((c) => c.collected_reviews > 0).length;
  const totalGoogleReviewsShown = cafeMetrics.reduce((s, c) => s + c.google_review_count, 0);
  const totalCollected = allReviews.length;
  const networkAvgCollected = totalCollected > 0 ? allReviews.reduce((s, r) => s + r.stars, 0) / totalCollected : null;
  const ratingDist = [1, 2, 3, 4, 5].map((star) => {
    const count = allReviews.filter((r) => r.stars === star).length;
    return {
      stars: star,
      count,
      pct: totalCollected > 0 ? round1((count / totalCollected) * 100) : 0,
    };
  });
  const totalNeg12 = allReviews.filter((r) => r.stars <= 2).length;
  const networkPct12 = totalCollected > 0 ? round1((totalNeg12 / totalCollected) * 100) : 0;
  const trendEligibleCafes = cafeMetrics.filter((c) => c.trend_eligible);
  const trendingDownCafes = cafeMetrics.filter((c) => c.trending_down);
  const trendingUpCafes = cafeMetrics.filter((c) => c.trend_eligible && c.trend_delta >= 0.2);

  // Top 20 & Bottom 20 (min 15 collected reviews)
  const qualifiedForRank = cafeMetrics.filter((c) => c.collected_reviews >= MIN_REVIEWS_FOR_RANK);
  const top20 = [...qualifiedForRank]
    .sort((a, b) => (b.avg_rating_collected - a.avg_rating_collected) || (b.collected_reviews - a.collected_reviews))
    .slice(0, 20);
  const bottom20 = [...qualifiedForRank]
    .sort((a, b) => (a.avg_rating_collected - b.avg_rating_collected) || (b.pct_1_2_star - a.pct_1_2_star) || (b.collected_reviews - a.collected_reviews))
    .slice(0, 20);
  const bottom20Ids = new Set(bottom20.map((c) => c.place_id));

  // City view
  const cityMap = new Map();
  for (const c of cafeMetrics) {
    if (!cityMap.has(c.city)) {
      cityMap.set(c.city, {
        city: c.city,
        cafes_found: 0,
        cafes_covered: 0,
        google_review_count: 0,
        collected_reviews: 0,
        star_sum: 0,
        neg_1_2_count: 0,
        cafes_trending_down: 0,
      });
    }
    const row = cityMap.get(c.city);
    row.cafes_found++;
    if (c.collected_reviews > 0) row.cafes_covered++;
    row.google_review_count += c.google_review_count;
    row.collected_reviews += c.collected_reviews;
    row.neg_1_2_count += c.neg_1_2_count;
    if (c.trending_down) row.cafes_trending_down++;
  }
  for (const r of allReviews) {
    const row = cityMap.get(r.city);
    if (row) row.star_sum += r.stars;
  }
  const cityView = Array.from(cityMap.values())
    .map((row) => ({
      city: row.city,
      cafes_found: row.cafes_found,
      cafes_covered: row.cafes_covered,
      google_review_count: row.google_review_count,
      collected_reviews: row.collected_reviews,
      avg_rating_collected: row.collected_reviews > 0 ? round2(row.star_sum / row.collected_reviews) : null,
      pct_1_2_star: row.collected_reviews > 0 ? round1((row.neg_1_2_count / row.collected_reviews) * 100) : null,
      cafes_trending_down: row.cafes_trending_down,
    }))
    .sort((a, b) => b.collected_reviews - a.collected_reviews);

  // Monthly time view
  const monthMap = new Map();
  for (const r of allReviews) {
    if (!r.published_date) continue;
    const ym = r.published_date.slice(0, 7);
    if (!monthMap.has(ym)) {
      monthMap.set(ym, { month: ym, count: 0, star_sum: 0, neg_count: 0 });
    }
    const m = monthMap.get(ym);
    m.count++;
    m.star_sum += r.stars;
    if (r.stars <= 2) m.neg_count++;
  }
  const monthlyView = Array.from(monthMap.values())
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((m) => ({
      month: m.month,
      review_count: m.count,
      avg_rating_collected: round2(m.star_sum / m.count),
      pct_1_2_star: round1((m.neg_count / m.count) * 100),
    }));

  // Themes (text reviews ONLY) — Network vs Bottom 20
  const bottom20TextReviews = textReviews.filter((r) => bottom20Ids.has(r.place_id));
  const themeStats = THEMES.map((theme) => {
    let mentions = 0;
    let negMentions = 0;
    let posMentions = 0;
    let neuMentions = 0;

    let b20Mentions = 0;
    let b20NegMentions = 0;
    let b20PosMentions = 0;

    const negQuoteCandidates = [];
    const posQuoteCandidates = [];

    for (const r of textReviews) {
      const match = (r.tags || []).find((t) => t.theme === theme);
      if (!match) continue;
      mentions++;
      if (match.sentiment === 'negative') negMentions++;
      else if (match.sentiment === 'positive') posMentions++;
      else neuMentions++;

      const inB20 = bottom20Ids.has(r.place_id);
      if (inB20) {
        b20Mentions++;
        if (match.sentiment === 'negative') b20NegMentions++;
        else if (match.sentiment === 'positive') b20PosMentions++;
      }

      if (match.sentiment === 'negative' && r.stars <= 2 && negQuoteCandidates.length < 40) {
        const q = makeShortAnonymizedQuote(r.text, theme, 18);
        if (q) negQuoteCandidates.push({ quote: q, stars: r.stars, city: r.city, sentiment: 'negative' });
      } else if (match.sentiment === 'positive' && r.stars >= 4 && posQuoteCandidates.length < 30) {
        const q = makeShortAnonymizedQuote(r.text, theme, 18);
        if (q) posQuoteCandidates.push({ quote: q, stars: r.stars, city: r.city, sentiment: 'positive' });
      }
    }

    // Pick 2-3 distinct, concise example quotes (mix of negative + 1 positive if mostly praise, or 2 neg + 1 pos)
    const dedupeQuotes = (arr, limit) => {
      const seen = new Set();
      const out = [];
      for (const item of arr) {
        const key = item.quote.toLowerCase().slice(0, 35);
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(item);
        if (out.length >= limit) break;
      }
      return out;
    };

    const negSharePct = mentions > 0 ? round1((negMentions / mentions) * 100) : 0;
    const posSharePct = mentions > 0 ? round1((posMentions / mentions) * 100) : 0;
    const chosenNeg = dedupeQuotes(negQuoteCandidates, negSharePct >= 40 ? 2 : 1);
    const chosenPos = dedupeQuotes(posQuoteCandidates, negSharePct >= 40 ? 1 : 2);
    const exampleQuotes = [...chosenNeg, ...chosenPos].slice(0, 3);

    return {
      theme,
      label: THEME_LABELS[theme] || theme,
      mentions,
      negative_mentions: negMentions,
      positive_mentions: posMentions,
      neutral_mentions: neuMentions,
      negative_share_pct: negSharePct,
      positive_share_pct: posSharePct,
      network_complaint_rate_pct: textReviews.length > 0 ? round1((negMentions / textReviews.length) * 100) : 0,
      bottom20_mentions: b20Mentions,
      bottom20_negative_mentions: b20NegMentions,
      bottom20_positive_mentions: b20PosMentions,
      bottom20_negative_share_pct: b20Mentions > 0 ? round1((b20NegMentions / b20Mentions) * 100) : 0,
      bottom20_complaint_rate_pct: bottom20TextReviews.length > 0 ? round1((b20NegMentions / bottom20TextReviews.length) * 100) : 0,
      example_quotes: exampleQuotes,
    };
  });

  // Save per-cafe metrics CSV as well
  writeCsv(
    path.join(DATA_DIR, 'cafes_metrics.csv'),
    [
      'place_id', 'name', 'city', 'state', 'lat', 'lng',
      'google_rating', 'google_review_count', 'collected_reviews', 'text_reviews',
      'avg_rating_collected', 'pct_1_2_star', 'recent_90d_count', 'recent_90d_avg',
      'prev_90d_count', 'prev_90d_avg', 'trend_delta', 'trending_down',
    ],
    cafeMetrics
  );

  const dashboardData = {
    meta: {
      brand_name: 'Blue Tokai Coffee Roasters',
      brand_hq: 'Gurugram, Haryana, India (confirmed via bluetokaicoffee.com: Udyog Vihar Phase 2, Sector 20, Gurugram)',
      unit_singular: 'cafe',
      unit_plural: 'cafes',
      source: 'Public Google Maps reviews',
      run_date: reviewsLog.run_date.slice(0, 10),
      run_timestamp: reviewsLog.run_date,
      date_range: dateRange,
      tools: [
        cafesLog.tool,
        ...reviewsLog.tools,
      ],
      min_reviews_for_rank: MIN_REVIEWS_FOR_RANK,
      min_reviews_per_90d_window: MIN_REVIEWS_PER_WINDOW,
      trend_down_threshold: TREND_DOWN_THRESHOLD,
      language_handling: {
        non_english_text_reviews: cleanLog.non_english_text_reviews,
        translated_text_reviews: cleanLog.translated_text_reviews,
        note: 'Non-English text reviews were detected via Google/Apify language metadata and Unicode script checks; Google-provided English translations were used for theme tagging when available, and original language codes were preserved.',
      },
      tagging: {
        ...cleanLog.tagging,
        manual_audit: manualAudit,
      },
      collection_summary: {
        cafes_found: cafes.length,
        cafes_covered: cafesCovered,
        cafes_zero_or_failed: reviewsLog.cafes_failed_or_zero,
        places_dropped_during_discovery: cafesLog.places_dropped,
        dropped_reasons: cafesLog.dropped_summary,
        apify_records: reviewsLog.apify_records,
        google_places_api_records: reviewsLog.google_places_api_records,
      },
    },
    network: {
      cafes_found: cafes.length,
      cafes_covered: cafesCovered,
      total_google_reviews_shown: totalGoogleReviewsShown,
      reviews_collected: totalCollected,
      reviews_with_text: textReviews.length,
      reviews_rating_only: ratingOnlyReviews.length,
      reviews_theme_tagged: textReviews.length,
      avg_rating_collected: round2(networkAvgCollected),
      rating_distribution: ratingDist,
      neg_1_2_count: totalNeg12,
      pct_1_2_star: networkPct12,
      cafes_eligible_for_trend: trendEligibleCafes.length,
      cafes_trending_down: trendingDownCafes.length,
      cafes_trending_up: trendingUpCafes.length,
      qualified_for_rank_count: qualifiedForRank.length,
      bottom20_text_reviews: bottom20TextReviews.length,
    },
    city_view: cityView,
    monthly_view: monthlyView,
    top20,
    bottom20,
    themes: themeStats,
    cafes: cafeMetrics,
  };

  fs.writeFileSync(path.join(DATA_DIR, 'dashboard-data.json'), JSON.stringify(dashboardData, null, 2));
  console.log('\nComputed dashboard-data.json successfully!');
  console.log('Network summary:', JSON.stringify(dashboardData.network, null, 2));
}

main();
