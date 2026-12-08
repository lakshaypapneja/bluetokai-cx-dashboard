import fs from 'node:fs';

export const THEMES = [
  'coffee quality',
  'taste/freshness',
  'food',
  'staff behaviour',
  'service speed',
  'cleanliness',
  'ambience/seating',
  'noise',
  'pricing/value',
  'billing/payment',
  'packaging/online order',
  'wifi/work-friendliness',
  'parking/location',
];

export const THEME_LABELS = {
  'coffee quality': 'Coffee Quality',
  'taste/freshness': 'Taste / Freshness',
  'food': 'Food',
  'staff behaviour': 'Staff Behaviour',
  'service speed': 'Service Speed',
  'cleanliness': 'Cleanliness',
  'ambience/seating': 'Ambience / Seating',
  'noise': 'Noise',
  'pricing/value': 'Pricing / Value',
  'billing/payment': 'Billing / Payment',
  'packaging/online order': 'Packaging / Online Order',
  'wifi/work-friendliness': 'Wi-Fi / Work-Friendliness',
  'parking/location': 'Parking / Location',
};

export function csvEscape(value) {
  if (value === null || value === undefined) return '';
  const str = typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function writeCsv(filePath, columns, rows) {
  const header = columns.map(csvEscape).join(',');
  const lines = rows.map((row) => columns.map((col) => csvEscape(row[col])).join(','));
  fs.writeFileSync(filePath, [header, ...lines].join('\n') + '\n', 'utf8');
}

export function getApifyTokens() {
  const rawList = process.env.APIFY_TOKENS || process.env.APIFY_TOKEN || '';
  return rawList
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function getTokenBudget(token) {
  try {
    const res = await fetch(
      `https://api.apify.com/v2/users/me/limits?token=${encodeURIComponent(token)}`
    );
    if (!res.ok) return { token, ok: false, used: 0, max: 5, remaining: 0 };
    const data = (await res.json()).data;
    const used = data?.current?.monthlyUsageUsd ?? 0;
    const max = data?.limits?.maxMonthlyUsageUsd ?? 5;
    return {
      token,
      ok: true,
      used,
      max,
      remaining: Math.max(0, max - used),
    };
  } catch {
    return { token, ok: false, used: 0, max: 5, remaining: 0 };
  }
}

export async function getAllTokenBudgets(tokens) {
  const results = [];
  for (let i = 0; i < tokens.length; i++) {
    const b = await getTokenBudget(tokens[i]);
    results.push({ index: i + 1, ...b });
  }
  return results;
}
