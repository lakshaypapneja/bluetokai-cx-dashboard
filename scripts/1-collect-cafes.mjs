import fs from 'node:fs';
import path from 'node:path';
import { writeCsv } from './utils.mjs';

const ROOT = process.cwd();
const RAW_DIR = path.join(ROOT, 'data', 'raw');
const DATA_DIR = path.join(ROOT, 'data');

fs.mkdirSync(RAW_DIR, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

const GOOGLE_PLACES_API_KEY = process.env.GOOGLE_PLACES_API_KEY?.trim();
if (!GOOGLE_PLACES_API_KEY) {
  console.error('Error: GOOGLE_PLACES_API_KEY is required in .env');
  process.exit(1);
}

// Comprehensive city & metro-zone queries across India so dense metros don't hit Google Places' 60-result pagination cap
const SEARCH_QUERIES = [
  // Delhi NCR
  'Blue Tokai Coffee Roasters New Delhi',
  'Blue Tokai Coffee Roasters South Delhi',
  'Blue Tokai Coffee Roasters North Delhi',
  'Blue Tokai Coffee Roasters West Delhi',
  'Blue Tokai Coffee Roasters East Delhi',
  'Blue Tokai Coffee Roasters Gurugram',
  'Blue Tokai Coffee Roasters Gurgaon',
  'Blue Tokai Coffee Roasters Noida',
  'Blue Tokai Coffee Roasters Greater Noida',
  'Blue Tokai Coffee Roasters Faridabad',
  'Blue Tokai Coffee Roasters Ghaziabad',
  // Maharashtra
  'Blue Tokai Coffee Roasters Mumbai',
  'Blue Tokai Coffee Roasters Bandra Mumbai',
  'Blue Tokai Coffee Roasters Andheri Mumbai',
  'Blue Tokai Coffee Roasters Lower Parel Mumbai',
  'Blue Tokai Coffee Roasters South Mumbai',
  'Blue Tokai Coffee Roasters Powai Mumbai',
  'Blue Tokai Coffee Roasters Navi Mumbai',
  'Blue Tokai Coffee Roasters Thane',
  'Blue Tokai Coffee Roasters Pune',
  'Blue Tokai Coffee Roasters Nagpur',
  'Blue Tokai Coffee Roasters Nashik',
  // Karnataka
  'Blue Tokai Coffee Roasters Bengaluru',
  'Blue Tokai Coffee Roasters Koramangala Bengaluru',
  'Blue Tokai Coffee Roasters Indiranagar Bengaluru',
  'Blue Tokai Coffee Roasters Whitefield Bengaluru',
  'Blue Tokai Coffee Roasters HSR Layout Bengaluru',
  'Blue Tokai Coffee Roasters Jayanagar Bengaluru',
  'Blue Tokai Coffee Roasters Mysuru',
  'Blue Tokai Coffee Roasters Mangaluru',
  // Telangana & Andhra Pradesh
  'Blue Tokai Coffee Roasters Hyderabad',
  'Blue Tokai Coffee Roasters Banjara Hills Hyderabad',
  'Blue Tokai Coffee Roasters Gachibowli Hyderabad',
  'Blue Tokai Coffee Roasters Visakhapatnam',
  // West Bengal & East
  'Blue Tokai Coffee Roasters Kolkata',
  'Blue Tokai Coffee Roasters Bhubaneswar',
  'Blue Tokai Coffee Roasters Guwahati',
  'Blue Tokai Coffee Roasters Patna',
  // North (Punjab, Chandigarh, Uttarakhand, UP, Rajasthan, HP)
  'Blue Tokai Coffee Roasters Chandigarh',
  'Blue Tokai Coffee Roasters Mohali',
  'Blue Tokai Coffee Roasters Panchkula',
  'Blue Tokai Coffee Roasters Ludhiana',
  'Blue Tokai Coffee Roasters Amritsar',
  'Blue Tokai Coffee Roasters Jalandhar',
  'Blue Tokai Coffee Roasters Dehradun',
  'Blue Tokai Coffee Roasters Lucknow',
  'Blue Tokai Coffee Roasters Jaipur',
  'Blue Tokai Coffee Roasters Udaipur',
  'Blue Tokai Coffee Roasters Agra',
  'Blue Tokai Coffee Roasters Kanpur',
  'Blue Tokai Coffee Roasters Varanasi',
  'Blue Tokai Coffee Roasters Shimla',
  // West & Central (Gujarat, MP, Goa)
  'Blue Tokai Coffee Roasters Ahmedabad',
  'Blue Tokai Coffee Roasters Surat',
  'Blue Tokai Coffee Roasters Vadodara',
  'Blue Tokai Coffee Roasters Indore',
  'Blue Tokai Coffee Roasters Bhopal',
  'Blue Tokai Coffee Roasters Goa',
  // South (TN, Kerala)
  'Blue Tokai Coffee Roasters Chennai',
  'Blue Tokai Coffee Roasters Coimbatore',
  'Blue Tokai Coffee Roasters Kochi',
  'Blue Tokai Coffee Roasters Thiruvananthapuram',
];

const CITY_NORMALIZE = new Map([
  ['gurgaon', 'Gurugram'],
  ['gurugram', 'Gurugram'],
  ['bangalore', 'Bengaluru'],
  ['bengaluru', 'Bengaluru'],
  ['new delhi', 'Delhi'],
  ['delhi', 'Delhi'],
  ['bombay', 'Mumbai'],
  ['mumbai', 'Mumbai'],
  ['calcutta', 'Kolkata'],
  ['kolkata', 'Kolkata'],
  ['secunderabad', 'Hyderabad'],
  ['hyderabad', 'Hyderabad'],
  ['pimpri-chinchwad', 'Pune'],
  ['pune', 'Pune'],
  ['navi mumbai', 'Navi Mumbai'],
  ['thane', 'Thane'],
  ['noida', 'Noida'],
  ['greater noida', 'Greater Noida'],
  ['ghaziabad', 'Ghaziabad'],
  ['faridabad', 'Faridabad'],
  ['chandigarh', 'Chandigarh'],
  ['sahibzada ajit singh nagar', 'Mohali'],
  ['mohali', 'Mohali'],
  ['panchkula', 'Panchkula'],
  ['dehradun', 'Dehradun'],
  ['lucknow', 'Lucknow'],
  ['jaipur', 'Jaipur'],
  ['ahmedabad', 'Ahmedabad'],
  ['chennai', 'Chennai'],
  ['kochi', 'Kochi'],
  ['indore', 'Indore'],
  ['ludhiana', 'Ludhiana'],
  ['amritsar', 'Amritsar'],
  ['jalandhar', 'Jalandhar'],
  ['panaji', 'Goa'],
]);

function normalizeCity(rawCity, address = '', name = '') {
  const tryMatch = (val) => {
    if (!val) return null;
    const low = val.trim().toLowerCase();
    if (CITY_NORMALIZE.has(low)) return CITY_NORMALIZE.get(low);
    return val.trim();
  };

  if (rawCity) {
    const norm = tryMatch(rawCity);
    if (norm) return norm;
  }

  const combined = `${address} ${name}`.toLowerCase();
  for (const [alias, canonical] of CITY_NORMALIZE.entries()) {
    if (combined.includes(alias)) return canonical;
  }
  return 'Unknown';
}

function isBlueTokaiCafe(place) {
  const title = (place.title || '').trim();
  if (!title) return { ok: false, reason: 'missing_title' };

  if (!/blue\s*tokai/i.test(title)) {
    return { ok: false, reason: 'non_bluetokai_name' };
  }

  // Must be in India
  const addr = (place.address || '').toLowerCase();
  const isIndiaCountry =
    place.countryCode === 'IN' ||
    addr.includes('india') ||
    (place.lat >= 6 && place.lat <= 37 && place.lng >= 68 && place.lng <= 98);
  if (!isIndiaCountry) {
    return { ok: false, reason: `non_india:${place.countryCode || 'unknown'}` };
  }

  // Exclude corporate offices / warehouses
  if (/head\s*office|corporate\s*office|warehouse|godown|distribution\s*cent/i.test(title)) {
    return { ok: false, reason: 'office_or_warehouse' };
  }

  // Exclude permanently closed
  if (place.businessStatus === 'CLOSED_PERMANENTLY') {
    return { ok: false, reason: 'permanently_closed' };
  }

  // Exclude temporarily closed? Keep track — let's exclude permanently closed only, or check if temporarily closed has reviews.
  if (place.businessStatus === 'CLOSED_TEMPORARILY') {
    return { ok: false, reason: 'temporarily_closed' };
  }

  return { ok: true };
}

async function searchPlaces(query) {
  const found = [];
  let pageToken = undefined;
  let page = 0;

  do {
    const body = {
      textQuery: query,
      languageCode: 'en',
      regionCode: 'IN',
      pageSize: 20,
    };
    if (pageToken) body.pageToken = pageToken;

    const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': GOOGLE_PLACES_API_KEY,
        'X-Goog-FieldMask':
          'places.id,places.displayName,places.formattedAddress,places.addressComponents,places.location,places.rating,places.userRatingCount,places.googleMapsUri,places.businessStatus,places.primaryTypeDisplayName,nextPageToken',
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Places API error (${res.status}) for "${query}": ${errText}`);
    }

    const data = await res.json();
    for (const p of data.places || []) {
      const cityComp = (p.addressComponents || []).find(
        (c) => c.types?.includes('locality') || c.types?.includes('administrative_area_level_3')
      );
      const stateComp = (p.addressComponents || []).find((c) =>
        c.types?.includes('administrative_area_level_1')
      );
      const countryComp = (p.addressComponents || []).find((c) => c.types?.includes('country'));

      found.push({
        place_id: p.id,
        title: p.displayName?.text || '',
        address: p.formattedAddress || '',
        raw_city: cityComp?.longText || null,
        state: stateComp?.longText || null,
        countryCode: countryComp?.shortText || null,
        lat: p.location?.latitude ?? null,
        lng: p.location?.longitude ?? null,
        google_rating: p.rating ?? null,
        google_review_count: p.userRatingCount ?? 0,
        maps_url: p.googleMapsUri || null,
        businessStatus: p.businessStatus || 'OPERATIONAL',
        category: p.primaryTypeDisplayName?.text || null,
        discovered_by_query: query,
      });
    }

    pageToken = data.nextPageToken;
    page++;
    if (pageToken) await new Promise((r) => setTimeout(r, 1200));
  } while (pageToken && page < 3);

  return found;
}

async function main() {
  const runDate = new Date().toISOString();
  const seen = new Map();
  const queryLogs = [];
  const failedQueries = [];

  console.log(`Discovering Blue Tokai Coffee Roasters cafes across ${SEARCH_QUERIES.length} queries...`);

  for (const query of SEARCH_QUERIES) {
    try {
      const items = await searchPlaces(query);
      let newCount = 0;
      for (const item of items) {
        if (!seen.has(item.place_id)) {
          seen.set(item.place_id, item);
          newCount++;
        }
      }
      queryLogs.push({ query, returned: items.length, new_unique: newCount });
      if (newCount > 0) {
        console.log(`  +${newCount} new (total ${seen.size}) <- "${query}"`);
      }
    } catch (err) {
      console.error(`  FAILED "${query}": ${err.message}`);
      failedQueries.push({ query, error: err.message });
    }
  }

  const rawPlaces = Array.from(seen.values());
  fs.writeFileSync(path.join(RAW_DIR, 'cafes-raw.json'), JSON.stringify(rawPlaces, null, 2));
  writeCsv(
    path.join(RAW_DIR, 'cafes-raw.csv'),
    ['place_id', 'title', 'address', 'raw_city', 'state', 'countryCode', 'lat', 'lng', 'google_rating', 'google_review_count', 'businessStatus', 'category', 'maps_url'],
    rawPlaces
  );

  const kept = [];
  const dropped = [];

  for (const p of rawPlaces) {
    const check = isBlueTokaiCafe(p);
    if (!check.ok) {
      dropped.push({ place_id: p.place_id, title: p.title, address: p.address, reason: check.reason });
      continue;
    }
    const city = normalizeCity(p.raw_city, p.address, p.title);
    kept.push({
      place_id: p.place_id,
      name: p.title,
      address: p.address,
      city,
      state: p.state || 'Unknown',
      lat: p.lat,
      lng: p.lng,
      google_rating: p.google_rating,
      google_review_count: Number(p.google_review_count || 0),
      maps_url: p.maps_url,
      category: p.category,
    });
  }

  kept.sort((a, b) => (b.google_review_count || 0) - (a.google_review_count || 0));

  fs.writeFileSync(path.join(DATA_DIR, 'cafes.json'), JSON.stringify(kept, null, 2));
  writeCsv(
    path.join(DATA_DIR, 'cafes.csv'),
    ['place_id', 'name', 'address', 'city', 'state', 'lat', 'lng', 'google_rating', 'google_review_count', 'maps_url'],
    kept
  );

  const byCity = {};
  for (const c of kept) {
    byCity[c.city] = (byCity[c.city] || 0) + 1;
  }

  const log = {
    run_date: runDate,
    tool: 'Google Places API (New) — places:searchText v1',
    queries_count: SEARCH_QUERIES.length,
    failed_queries: failedQueries,
    raw_unique_places_found: rawPlaces.length,
    cafes_kept: kept.length,
    places_dropped: dropped.length,
    dropped_summary: dropped.reduce((acc, d) => {
      acc[d.reason] = (acc[d.reason] || 0) + 1;
      return acc;
    }, {}),
    dropped_items: dropped,
    cafes_by_city: byCity,
    total_google_review_count_sum: kept.reduce((s, c) => s + c.google_review_count, 0),
    query_logs: queryLogs,
  };

  fs.writeFileSync(path.join(RAW_DIR, 'cafes-log.json'), JSON.stringify(log, null, 2));

  console.log(`\nDone! Found ${kept.length} Blue Tokai cafes across ${Object.keys(byCity).length} cities (${dropped.length} non-matching/closed dropped).`);
  console.log(`Total reviews shown on Google across all kept cafes: ${log.total_google_review_count_sum.toLocaleString()}`);
  console.log('Top cities:', Object.entries(byCity).sort((a, b) => b[1] - a[1]).slice(0, 12));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
