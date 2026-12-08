import fs from 'node:fs';
import path from 'node:path';
import { THEMES, writeCsv } from './utils.mjs';

const ROOT = process.cwd();
const RAW_DIR = path.join(ROOT, 'data', 'raw');
const DATA_DIR = path.join(ROOT, 'data');

const GEMINI_API_KEY = process.env.GEMINI_API_KEY?.trim();
const GEMINI_MODEL = process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash-lite';
const VALID_THEMES = new Set(THEMES);

// Script-based fallback language detection for Indian & international scripts
function detectScriptLanguage(text) {
  if (!text) return 'en';
  if (/[\u0900-\u097F]/.test(text)) return 'hi'; // Devanagari (Hindi/Marathi)
  if (/[\u0980-\u09FF]/.test(text)) return 'bn'; // Bengali
  if (/[\u0A00-\u0A7F]/.test(text)) return 'pa'; // Gurmukhi
  if (/[\u0A80-\u0AFF]/.test(text)) return 'gu'; // Gujarati
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta'; // Tamil
  if (/[\u0C00-\u0C7F]/.test(text)) return 'te'; // Telugu
  if (/[\u0C80-\u0CFF]/.test(text)) return 'kn'; // Kannada
  if (/[\u0D00-\u0D7F]/.test(text)) return 'ml'; // Malayalam
  if (/[\u0600-\u06FF]/.test(text)) return 'ur'; // Arabic/Urdu
  if (/[\u3040-\u30FF\u4E00-\u9FFF]/.test(text)) return 'cjk';
  return 'en';
}

// Deterministic keyword rules fallback (only used if GEMINI_API_KEY missing or a batch fails)
const KEYWORD_RULES = [
  { theme: 'coffee quality', rx: /\b(coffee|espresso|latte|cappuccino|americano|mocha|cold\s*brew|pour\s*over|cortado|flat\s*white|macchiato|roast|barista|beans|caffeine|brew|vietnamese|iced\s*coffee|frappe)\b/i },
  { theme: 'taste/freshness', rx: /\b(taste|tasty|delicious|yummy|fresh|stale|burnt|watery|bitter|sour|sweet|bland|flavor|flavour|aroma|hot|cold|lukewarm|soggy|dry|overcooked|undercooked)\b/i },
  { theme: 'food', rx: /\b(food|croissant|sandwich|bakery|pastry|cake|brownie|cookie|muffin|toast|salad|wrap|burger|breakfast|brunch|snack|panini|sourdough|bagel|dessert|puff|quiche|menu|eat)\b/i },
  { theme: 'staff behaviour', rx: /\b(staff|barista|server|waiter|manager|rude|polite|friendly|welcoming|helpful|attentive|courteous|attitude|behavior|behaviour|hospitality|smile|host|unprofessional|arrogant)\b/i },
  { theme: 'service speed', rx: /\b(slow|fast|quick|wait|waiting|delay|delayed|minutes|mins|prompt|late|took\s+forever|long\s+time|service\s+is\s+slow|quick\s+service|fast\s+service)\b/i },
  { theme: 'cleanliness', rx: /\b(clean|dirty|hygiene|hygienic|unhygienic|washroom|restroom|toilet|flies|mosquito|cockroach|insect|dust|messy|tidy|sanitiz|filthy|stain|table\s+not\s+cleaned)\b/i },
  { theme: 'ambience/seating', rx: /\b(ambience|ambiance|vibe|vibes|atmosphere|decor|interior|seating|seat|seats|chair|table|cozy|cosy|spacious|cramped|crowded|outdoor|aesthetic|lighting|ac|air\s*condition)\b/i },
  { theme: 'noise', rx: /\b(noise|noisy|loud|music|quiet|peaceful|calm|chaotic|volume|acoustic|silent|silent)\b/i },
  { theme: 'pricing/value', rx: /\b(price|prices|pricing|expensive|overpriced|costly|pricey|value|worth|affordable|cheap|portion|quantity|small\s+portion|money|pocket)\b/i },
  { theme: 'billing/payment', rx: /\b(bill|billing|payment|upi|card|cash|receipt|invoice|overcharge|charge|charged|gst|tax|refund|discount|coupon|offer|app\s+point|loyalty)\b/i },
  { theme: 'packaging/online order', rx: /\b(swiggy|zomato|delivery|deliver|delivered|online\s+order|packaging|packed|spill|spilled|leaked|takeaway|take\s*away|parcel|missing\s+item|wrong\s+order)\b/i },
  { theme: 'wifi/work-friendliness', rx: /\b(wifi|wi-fi|internet|work|working|laptop|plug|socket|charging|power\s+outlet|wfh|meeting|study|remote\s+work)\b/i },
  { theme: 'parking/location', rx: /\b(parking|park|valet|location|located|accessible|access|street|road|mall|entrance|find|hard\s+to\s+find|metro)\b/i },
];

function tagWithKeywords(review) {
  const txt = review.text || '';
  const defaultSent = review.stars <= 2 ? 'negative' : review.stars >= 4 ? 'positive' : 'neutral';
  const tags = [];
  for (const rule of KEYWORD_RULES) {
    if (rule.rx.test(txt)) {
      tags.push({ theme: rule.theme, sentiment: defaultSent });
    }
  }
  return { tags, method: 'keyword' };
}

async function tagBatchWithGemini(batch) {
  const items = batch.map((r, idx) => ({
    i: idx,
    stars: r.stars,
    text: r.text.slice(0, 1200),
  }));

  const prompt = `You are a strict, accurate customer-experience analyst tagging Google Maps reviews of Blue Tokai Coffee Roasters cafes.
Allowed themes (use EXACT strings only):
${THEMES.map((t) => `- "${t}"`).join('\n')}

Rules:
1. For each review, list ONLY the themes explicitly mentioned or clearly implied by the review text. If the review text is generic (e.g. "Good", "Nice place", "Loved it") and does not mention any specific theme, return an empty array [].
2. For each matched theme, assign sentiment: "positive", "negative", or "neutral" based on what the review says about THAT specific theme (e.g., "great coffee but overpriced" -> coffee quality: positive, pricing/value: negative).
3. Do NOT guess themes not in the text.
4. Return a JSON array of objects: [{"i": 0, "tags": [{"theme": "...", "sentiment": "positive|negative|neutral"}]}] matching every input index i.`;

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [{ text: `${prompt}\n\nReviews:\n${JSON.stringify(items)}` }],
          },
        ],
        generationConfig: {
          temperature: 0,
          responseMimeType: 'application/json',
        },
      }),
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API ${res.status}: ${errText.slice(0, 300)}`);
  }

  const data = await res.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
  const parsed = JSON.parse(rawText);
  if (!Array.isArray(parsed)) throw new Error('Gemini output is not an array');

  const out = new Map();
  for (const row of parsed) {
    const idx = Number(row?.i);
    if (!Number.isInteger(idx) || idx < 0 || idx >= batch.length) continue;
    const cleanTags = [];
    const seenT = new Set();
    for (const tg of Array.isArray(row.tags) ? row.tags : []) {
      const theme = String(tg?.theme || '').trim().toLowerCase();
      const sentiment = ['positive', 'negative', 'neutral'].includes(tg?.sentiment) ? tg.sentiment : 'neutral';
      if (VALID_THEMES.has(theme) && !seenT.has(theme)) {
        seenT.add(theme);
        cleanTags.push({ theme, sentiment });
      }
    }
    out.set(idx, { tags: cleanTags, method: `llm:${GEMINI_MODEL}` });
  }
  return out;
}

async function main() {
  const cafes = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'cafes.json'), 'utf8'));
  const rawReviews = JSON.parse(fs.readFileSync(path.join(RAW_DIR, 'reviews-raw.json'), 'utf8'));
  const cafeById = new Map(cafes.map((c) => [c.place_id, c]));

  console.log(`Cleaning ${rawReviews.length} raw review records across ${cafes.length} cafes...`);

  const deduped = new Map();
  let droppedError = 0;
  let droppedInvalidStar = 0;
  let droppedUnknownCafe = 0;
  let droppedDuplicate = 0;

  for (const r of rawReviews) {
    if (r.error && !r.stars) {
      droppedError++;
      continue;
    }
    if (!r.place_id || !cafeById.has(r.place_id)) {
      droppedUnknownCafe++;
      continue;
    }
    const stars = Math.round(Number(r.stars || 0));
    if (stars < 1 || stars > 5) {
      droppedInvalidStar++;
      continue;
    }

    const text = (r.text || '').replace(/\s+/g, ' ').trim();
    const originalText = (r.original_text || '').replace(/\s+/g, ' ').trim();
    const publishedMs = r.published_at ? Date.parse(r.published_at) : NaN;
    const publishedIso = Number.isFinite(publishedMs) ? new Date(publishedMs).toISOString() : null;
    const publishedDate = publishedIso ? publishedIso.slice(0, 10) : null;

    const reviewId =
      r.review_id ||
      `${r.place_id}::${publishedDate || 'nodate'}::${stars}::${text.slice(0, 40)}`;

    if (deduped.has(reviewId)) {
      droppedDuplicate++;
      continue;
    }

    const rawLang = (r.original_language || '').trim().toLowerCase() || null;
    const scriptLang = detectScriptLanguage(originalText || text);
    const language = rawLang || scriptLang || 'en';
    const isNonEnglish = Boolean(
      (rawLang && !rawLang.startsWith('en')) || (scriptLang && scriptLang !== 'en')
    );
    const isTranslated = Boolean(
      isNonEnglish && text && originalText && text !== originalText
    );
    const hasText = text.length > 0;
    const cafe = cafeById.get(r.place_id);

    deduped.set(reviewId, {
      review_id: reviewId,
      place_id: r.place_id,
      cafe_name: cafe.name,
      city: cafe.city,
      stars,
      published_at: publishedIso,
      published_date: publishedDate,
      has_text: hasText,
      text,
      original_text: originalText,
      language,
      is_non_english: isNonEnglish,
      is_translated: isTranslated,
      has_owner_reply: Boolean(r.owner_reply_text && r.owner_reply_text.trim().length > 0),
      owner_reply_date: r.owner_reply_date || null,
    });
  }

  const cleaned = Array.from(deduped.values()).sort((a, b) => {
    const da = a.published_at ? Date.parse(a.published_at) : 0;
    const db = b.published_at ? Date.parse(b.published_at) : 0;
    return db - da;
  });

  const textReviews = cleaned.filter((r) => r.has_text);
  const ratingOnlyReviews = cleaned.filter((r) => !r.has_text);
  const nonEnglishTextCount = textReviews.filter((r) => r.is_non_english).length;
  const translatedTextCount = textReviews.filter((r) => r.is_translated).length;

  console.log(`Cleaned: ${cleaned.length} reviews (${textReviews.length} with text, ${ratingOnlyReviews.length} rating-only).`);
  console.log(`Dropped: ${droppedDuplicate} dupes, ${droppedError} error rows, ${droppedInvalidStar} invalid stars, ${droppedUnknownCafe} unknown cafe.`);
  console.log(`Non-English text reviews: ${nonEnglishTextCount} (${translatedTextCount} translated to English by Google/Apify).`);

  // Theme tagging ONLY on text reviews
  const cachePath = path.join(RAW_DIR, 'theme-cache.json');
  const cache = fs.existsSync(cachePath) ? JSON.parse(fs.readFileSync(cachePath, 'utf8')) : {};

  const toTag = textReviews.filter((r) => !cache[r.review_id] || !String(cache[r.review_id].method || '').startsWith('llm:'));
  console.log(`Theme tagging ${textReviews.length} text reviews (${toTag.length} needing LLM tagging)...`);

  let llmFailedBatches = 0;
  if (GEMINI_API_KEY && toTag.length > 0) {
    const BATCH_SIZE = 60;
    const DELAY_MS = 3000;
    const batches = [];
    for (let i = 0; i < toTag.length; i += BATCH_SIZE) {
      batches.push(toTag.slice(i, i + BATCH_SIZE));
    }

    let doneCount = 0;
    for (let i = 0; i < batches.length; i++) {
      const batch = batches[i];
      const bNum = i + 1;
      for (let attempt = 1; attempt <= 4; attempt++) {
        try {
          const map = await tagBatchWithGemini(batch);
          for (let k = 0; k < batch.length; k++) {
            const res = map.get(k) || tagWithKeywords(batch[k]);
            cache[batch[k].review_id] = res;
          }
          break;
        } catch (err) {
          if (attempt === 4) {
            console.error(`  Batch ${bNum}/${batches.length} failed after 4 tries: ${err.message} -> keyword fallback`);
            llmFailedBatches++;
            for (const r of batch) {
              cache[r.review_id] = tagWithKeywords(r);
            }
          } else {
            const waitMs = attempt === 1 ? 15000 : attempt === 2 ? 35000 : 65000;
            console.warn(`  Batch ${bNum}/${batches.length} retry ${attempt} after ${waitMs / 1000}s (${err.message.slice(0, 80)})`);
            await new Promise((r) => setTimeout(r, waitMs));
          }
        }
      }
      doneCount += batch.length;
      if (bNum % 5 === 0 || bNum === batches.length) {
        console.log(`  Tagged ${doneCount}/${toTag.length} (batch ${bNum}/${batches.length})...`);
        fs.writeFileSync(cachePath, JSON.stringify(cache));
      }
      if (i < batches.length - 1) {
        await new Promise((r) => setTimeout(r, DELAY_MS));
      }
    }
    fs.writeFileSync(cachePath, JSON.stringify(cache));
  } else if (!GEMINI_API_KEY) {
    console.log('No GEMINI_API_KEY found; using deterministic keyword rules.');
    for (const r of toTag) {
      cache[r.review_id] = tagWithKeywords(r);
    }
    fs.writeFileSync(cachePath, JSON.stringify(cache));
  }

  let llmTaggedCount = 0;
  let keywordTaggedCount = 0;
  for (const r of textReviews) {
    const entry = cache[r.review_id] || { tags: [], method: 'none' };
    r.tags = entry.tags;
    r.tag_method = entry.method;
    if (String(entry.method).startsWith('llm:')) llmTaggedCount++;
    else keywordTaggedCount++;
  }

  // Save separated & combined cleaned datasets (zero personal data)
  const csvCols = [
    'review_id',
    'place_id',
    'cafe_name',
    'city',
    'stars',
    'published_date',
    'has_text',
    'language',
    'is_non_english',
    'is_translated',
    'has_owner_reply',
    'text',
  ];

  fs.writeFileSync(path.join(DATA_DIR, 'reviews_cleaned.json'), JSON.stringify(cleaned, null, 2));
  writeCsv(path.join(DATA_DIR, 'reviews_cleaned.csv'), csvCols, cleaned);

  fs.writeFileSync(path.join(DATA_DIR, 'reviews_text.json'), JSON.stringify(textReviews, null, 2));
  writeCsv(
    path.join(DATA_DIR, 'reviews_text.csv'),
    [...csvCols, 'themes_json', 'tag_method'],
    textReviews.map((r) => ({ ...r, themes_json: JSON.stringify(r.tags || []) }))
  );

  fs.writeFileSync(path.join(DATA_DIR, 'reviews_rating_only.json'), JSON.stringify(ratingOnlyReviews, null, 2));
  writeCsv(
    path.join(DATA_DIR, 'reviews_rating_only.csv'),
    ['review_id', 'place_id', 'cafe_name', 'city', 'stars', 'published_date', 'has_owner_reply'],
    ratingOnlyReviews
  );

  // Refresh the deterministic 50-review sample with the updated tags for manual human audit
  const samplePath = path.join(RAW_DIR, 'manual-audit-sample-50.json');
  {
    // Deterministic PRNG (mulberry32) seeded with 20261208
    let seed = 20261208;
    const rand = () => {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pool = [...textReviews];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const sample50 = pool.slice(0, 50).map((r, idx) => ({
      sample_no: idx + 1,
      review_id: r.review_id,
      stars: r.stars,
      language: r.language,
      text: r.text,
      assigned_tags: r.tags,
      tag_method: r.tag_method,
    }));
    fs.writeFileSync(samplePath, JSON.stringify(sample50, null, 2));
    console.log(`Wrote 50-review manual audit sample -> ${samplePath}`);
  }

  const cleanLog = {
    cleaned_at: new Date().toISOString(),
    raw_records: rawReviews.length,
    cleaned_reviews: cleaned.length,
    reviews_with_text: textReviews.length,
    reviews_rating_only: ratingOnlyReviews.length,
    reviews_theme_tagged: textReviews.length,
    non_english_text_reviews: nonEnglishTextCount,
    translated_text_reviews: translatedTextCount,
    dropped: {
      duplicates: droppedDuplicate,
      error_rows: droppedError,
      invalid_stars: droppedInvalidStar,
      unknown_cafe: droppedUnknownCafe,
    },
    tagging: {
      primary_method: GEMINI_API_KEY ? `LLM (${GEMINI_MODEL})` : 'Keyword rules',
      llm_tagged_count: llmTaggedCount,
      keyword_fallback_count: keywordTaggedCount,
      llm_failed_batches: llmFailedBatches,
    },
  };
  fs.writeFileSync(path.join(RAW_DIR, 'clean-tag-log.json'), JSON.stringify(cleanLog, null, 2));
  console.log('Done cleaning & tagging:', JSON.stringify(cleanLog.tagging));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
