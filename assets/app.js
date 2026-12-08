/* Blue Tokai Coffee Roasters — Public Review CX Snapshot (Static Client) */
(function () {
  'use strict';

  const fmtInt = (n) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('en-IN'));
  const fmtRating = (n) => (n === null || n === undefined ? 'not enough data' : `${Number(n).toFixed(2)}★`);
  const fmtPct = (n) => (n === null || n === undefined ? '—' : `${Number(n).toFixed(1)}%`);

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function ratingColor(r) {
    if (r === null || r === undefined) return '#9ca3af';
    if (r >= 4.5) return '#15803d';
    if (r >= 4.0) return '#2563eb';
    if (r >= 3.5) return '#d97706';
    return '#b91c1c';
  }

  function ratingBadge(r) {
    if (r === null || r === undefined) return '<span class="badge badge-muted">no data</span>';
    const cls = r >= 4.4 ? 'badge-good' : r >= 3.9 ? 'badge-warn' : 'badge-bad';
    return `<span class="badge ${cls}">${Number(r).toFixed(2)}★</span>`;
  }

  function trendBadge(cafe) {
    if (!cafe.trend_eligible || cafe.trend_delta === null) {
      return '<span class="badge badge-muted">not enough data</span>';
    }
    const sign = cafe.trend_delta > 0 ? '+' : '';
    const cls = cafe.trend_delta <= -0.2 ? 'badge-bad' : cafe.trend_delta >= 0.2 ? 'badge-good' : 'badge-muted';
    return `<span class="badge ${cls}" title="Last 90d: ${cafe.recent_90d_avg}★ (n=${cafe.recent_90d_count}) vs Prior 90d: ${cafe.prev_90d_avg}★ (n=${cafe.prev_90d_count})">${sign}${cafe.trend_delta.toFixed(2)}★</span>`;
  }

  async function init() {
    const res = await fetch('data/dashboard-data.json');
    if (!res.ok) throw new Error(`Failed to load data/dashboard-data.json (${res.status})`);
    const data = await res.json();

    renderHeaderAndKpis(data);
    renderWhatWeCollected(data);
    renderCharts(data);
    renderCityTable(data);
    renderMap(data);
    renderCafeTable(data);
    renderRankTables(data);
    renderThemes(data);
    renderObservations(data);
    renderMethodFooter(data);
  }

  function renderHeaderAndKpis(data) {
    const { meta, network } = data;
    document.getElementById('header-run-date').textContent = meta.run_date;

    document.getElementById('kpi-cafes').textContent = `${fmtInt(network.cafes_covered)} / ${fmtInt(network.cafes_found)}`;
    document.getElementById('kpi-cafes-sub').textContent = `${fmtInt(network.cafes_found)} cafes found across ${data.city_view.length} cities`;

    document.getElementById('kpi-reviews').textContent = fmtInt(network.reviews_collected);
    document.getElementById('kpi-reviews-sub').textContent = `Last ${fmtInt(network.reviews_collected)} most recently posted reviews (of ${fmtInt(network.total_google_reviews_shown)} shown on Google)`;

    document.getElementById('kpi-avg').textContent = fmtRating(network.avg_rating_collected);
    document.getElementById('kpi-avg-sub').textContent = 'Average of collected reviews (not true rating)';

    document.getElementById('kpi-neg').textContent = fmtPct(network.pct_1_2_star);
    document.getElementById('kpi-neg-sub').textContent = `${fmtInt(network.neg_1_2_count)} collected reviews rated 1 or 2 stars`;

    document.getElementById('kpi-trend').textContent = fmtInt(network.cafes_trending_down);
    document.getElementById('kpi-trend-sub').textContent = `Fell ≥0.2★ over 90d (out of ${fmtInt(network.cafes_eligible_for_trend)} eligible cafes)`;
  }

  function renderWhatWeCollected(data) {
    const { meta, network } = data;
    document.getElementById('wc-cafes').textContent = fmtInt(network.cafes_found);
    document.getElementById('wc-collected').textContent = `${fmtInt(network.reviews_collected)} of ${fmtInt(network.total_google_reviews_shown)}`;
    document.getElementById('wc-collected-label').textContent = 'Most recently posted reviews collected (of total shown on Google)';
    document.getElementById('wc-text').textContent = fmtInt(network.reviews_with_text);
    document.getElementById('wc-text-label').textContent = `Reviews with text (${fmtInt(network.reviews_theme_tagged)} theme-tagged)`;
    document.getElementById('wc-rating-only').textContent = fmtInt(network.reviews_rating_only);

    document.getElementById('wc-caveat').innerHTML =
      `These <strong>${fmtInt(network.reviews_collected)} reviews are the most recently added public Google Maps reviews</strong> per cafe (pulled newest-first on <strong>${esc(meta.run_date)}</strong>, spanning <strong>${esc(meta.date_range.earliest_review)}</strong> to <strong>${esc(meta.date_range.latest_review)}</strong>). ` +
      `All ratings shown are the <strong>average of collected reviews</strong>, not the true rating of all customers — public reviews skew toward unusually positive or negative experiences, and review scrapers retrieve only a subset of total reviews shown on Google. ` +
      `Theme counts apply strictly to the <strong>${fmtInt(network.reviews_theme_tagged)}</strong> reviews containing text.`;
  }

  function renderCharts(data) {
    const { meta, network, monthly_view } = data;
    document.getElementById('charts-date-range').textContent =
      `Collected review dates: ${meta.date_range.earliest_review} to ${meta.date_range.latest_review}`;

    // Rating distribution chart
    const dist = network.rating_distribution;
    new Chart(document.getElementById('rating-dist-chart'), {
      type: 'bar',
      data: {
        labels: dist.map((d) => `${d.stars}★`),
        datasets: [
          {
            label: 'Collected reviews',
            data: dist.map((d) => d.count),
            backgroundColor: ['#b91c1c', '#dc2626', '#d97706', '#2563eb', '#15803d'],
            borderRadius: 6,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => {
                const item = dist[ctx.dataIndex];
                return `${fmtInt(item.count)} reviews (${item.pct}%)`;
              },
            },
          },
        },
        scales: {
          y: { beginAtZero: true, grid: { color: '#eef1f5' } },
          x: { grid: { display: false } },
        },
      },
    });

    // Monthly trend chart (last 24 months with data)
    const recentMonths = monthly_view.slice(-24);
    new Chart(document.getElementById('monthly-trend-chart'), {
      data: {
        labels: recentMonths.map((m) => m.month),
        datasets: [
          {
            type: 'line',
            label: 'Avg rating (collected)',
            data: recentMonths.map((m) => m.avg_rating_collected),
            borderColor: '#1d4ed8',
            backgroundColor: '#1d4ed8',
            tension: 0.25,
            pointRadius: 3,
            yAxisID: 'yRating',
          },
          {
            type: 'bar',
            label: 'Reviews collected',
            data: recentMonths.map((m) => m.review_count),
            backgroundColor: 'rgba(148, 163, 184, 0.35)',
            borderRadius: 4,
            yAxisID: 'yVol',
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } },
        },
        scales: {
          yRating: {
            type: 'linear',
            position: 'left',
            min: 1,
            max: 5,
            grid: { color: '#eef1f5' },
            title: { display: true, text: 'Avg ★' },
          },
          yVol: {
            type: 'linear',
            position: 'right',
            beginAtZero: true,
            grid: { display: false },
            title: { display: true, text: 'Volume' },
          },
          x: {
            grid: { display: false },
            ticks: { maxRotation: 45, autoSkip: true, maxTicksLimit: 12 },
          },
        },
      },
    });
  }

  function renderCityTable(data) {
    const tbody = document.getElementById('city-table-body');
    tbody.innerHTML = data.city_view
      .map(
        (c) => `
      <tr>
        <td><strong>${esc(c.city)}</strong></td>
        <td class="num">${fmtInt(c.cafes_covered)} / ${fmtInt(c.cafes_found)}</td>
        <td class="num">${fmtInt(c.collected_reviews)} of ${fmtInt(c.google_review_count)}</td>
        <td class="num">${ratingBadge(c.avg_rating_collected)}</td>
        <td class="num">${fmtPct(c.pct_1_2_star)}</td>
        <td class="num">${c.cafes_trending_down > 0 ? `<span class="badge badge-bad">${c.cafes_trending_down}</span>` : '0'}</td>
      </tr>`
      )
      .join('');
  }

  function renderMap(data) {
    const map = L.map('cafe-map', { scrollWheelZoom: false }).setView([22.5, 78.9], 5);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    }).addTo(map);

    const bounds = [];
    for (const c of data.cafes) {
      if (typeof c.lat !== 'number' || typeof c.lng !== 'number') continue;
      bounds.push([c.lat, c.lng]);
      const color = ratingColor(c.avg_rating_collected);
      const radius = Math.max(5, Math.min(12, 4 + Math.sqrt(c.collected_reviews || 0) * 0.7));
      const marker = L.circleMarker([c.lat, c.lng], {
        radius,
        fillColor: color,
        color: '#ffffff',
        weight: 1.2,
        fillOpacity: 0.85,
      }).addTo(map);

      const trendText = c.trend_eligible
        ? `${c.trend_delta > 0 ? '+' : ''}${c.trend_delta.toFixed(2)}★ (90d)`
        : 'not enough data';

      marker.bindPopup(
        `<div style="min-width:200px;font-size:13px;line-height:1.45;">
          <strong>${esc(c.name)}</strong><br/>
          <span style="color:#6b7280;">${esc(c.city)}</span><br/>
          Collected: <strong>${fmtInt(c.collected_reviews)} of ${fmtInt(c.google_review_count)}</strong> shown on Google<br/>
          Avg (collected): <strong>${fmtRating(c.avg_rating_collected)}</strong> · Google: ${c.google_rating ? `${c.google_rating}★` : '—'}<br/>
          % 1–2★: <strong>${fmtPct(c.pct_1_2_star)}</strong> · 90d trend: ${esc(trendText)}
          ${c.maps_url ? `<br/><a href="${esc(c.maps_url)}" target="_blank" rel="noopener noreferrer">Open in Google Maps →</a>` : ''}
        </div>`
      );
    }
    if (bounds.length > 0) {
      map.fitBounds(bounds, { padding: [24, 24] });
    }
  }

  function renderCafeTable(data) {
    const citySelect = document.getElementById('filter-city');
    const cities = [...new Set(data.cafes.map((c) => c.city))].sort();
    for (const city of cities) {
      const opt = document.createElement('option');
      opt.value = city;
      opt.textContent = city;
      citySelect.appendChild(opt);
    }

    let state = {
      search: '',
      city: '',
      rating: '',
      trend: '',
      sortKey: 'collected_reviews',
      sortDir: 'desc',
      page: 1,
      pageSize: 25,
    };

    const searchInput = document.getElementById('cafe-search');
    const ratingSelect = document.getElementById('filter-rating');
    const trendSelect = document.getElementById('filter-trend');
    const tbody = document.getElementById('cafes-table-body');
    const countEl = document.getElementById('table-count');
    const pageInfo = document.getElementById('pagination-info');
    const prevBtn = document.getElementById('prev-page');
    const nextBtn = document.getElementById('next-page');

    function getFilteredSorted() {
      const q = state.search.trim().toLowerCase();
      let list = data.cafes.filter((c) => {
        if (q && !(`${c.name} ${c.address} ${c.city}`).toLowerCase().includes(q)) return false;
        if (state.city && c.city !== state.city) return false;
        if (state.rating) {
          const r = c.avg_rating_collected;
          if (state.rating === 'none' && r !== null) return false;
          if (state.rating === '4.5+' && !(r !== null && r >= 4.5)) return false;
          if (state.rating === '4.0-4.49' && !(r !== null && r >= 4.0 && r < 4.5)) return false;
          if (state.rating === '3.5-3.99' && !(r !== null && r >= 3.5 && r < 4.0)) return false;
          if (state.rating === '<3.5' && !(r !== null && r < 3.5)) return false;
        }
        if (state.trend) {
          if (state.trend === 'down' && !c.trending_down) return false;
          if (state.trend === 'eligible' && !c.trend_eligible) return false;
          if (state.trend === 'insufficient' && c.trend_eligible) return false;
        }
        return true;
      });

      const dir = state.sortDir === 'asc' ? 1 : -1;
      list.sort((a, b) => {
        const va = a[state.sortKey];
        const vb = b[state.sortKey];
        if (va === null || va === undefined) return 1;
        if (vb === null || vb === undefined) return -1;
        if (typeof va === 'string') return va.localeCompare(vb) * dir;
        return (va - vb) * dir;
      });
      return list;
    }

    function draw() {
      const list = getFilteredSorted();
      const totalPages = Math.max(1, Math.ceil(list.length / state.pageSize));
      if (state.page > totalPages) state.page = totalPages;
      const start = (state.page - 1) * state.pageSize;
      const slice = list.slice(start, start + state.pageSize);

      countEl.textContent = `Showing ${fmtInt(list.length)} of ${fmtInt(data.cafes.length)} cafes`;
      pageInfo.textContent = `Page ${state.page} of ${totalPages}`;
      prevBtn.disabled = state.page <= 1;
      nextBtn.disabled = state.page >= totalPages;

      if (slice.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:#6b7280;padding:24px;">No cafes match the current filters.</td></tr>';
        return;
      }

      tbody.innerHTML = slice
        .map(
          (c) => `
        <tr>
          <td>
            <div class="cafe-name-cell">${c.maps_url ? `<a href="${esc(c.maps_url)}" target="_blank" rel="noopener noreferrer">${esc(c.name)}</a>` : esc(c.name)}</div>
            <div class="cafe-sub-cell">${esc(c.address || '')}</div>
          </td>
          <td>${esc(c.city)}</td>
          <td class="num"><strong>${fmtInt(c.collected_reviews)}</strong> of ${fmtInt(c.google_review_count)}</td>
          <td class="num">${ratingBadge(c.avg_rating_collected)}</td>
          <td class="num">${c.google_rating ? `${Number(c.google_rating).toFixed(1)}★` : '—'}</td>
          <td class="num">${fmtPct(c.pct_1_2_star)}</td>
          <td class="num">${trendBadge(c)}</td>
        </tr>`
        )
        .join('');
    }

    searchInput.addEventListener('input', () => { state.search = searchInput.value; state.page = 1; draw(); });
    citySelect.addEventListener('change', () => { state.city = citySelect.value; state.page = 1; draw(); });
    ratingSelect.addEventListener('change', () => { state.rating = ratingSelect.value; state.page = 1; draw(); });
    trendSelect.addEventListener('change', () => { state.trend = trendSelect.value; state.page = 1; draw(); });
    prevBtn.addEventListener('click', () => { if (state.page > 1) { state.page--; draw(); } });
    nextBtn.addEventListener('click', () => { state.page++; draw(); });

    document.querySelectorAll('th.sortable').forEach((th) => {
      th.addEventListener('click', () => {
        const key = th.dataset.sort;
        if (state.sortKey === key) {
          state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
        } else {
          state.sortKey = key;
          state.sortDir = key === 'name' || key === 'city' ? 'asc' : 'desc';
        }
        document.querySelectorAll('th.sortable').forEach((el) => el.classList.remove('sort-active'));
        th.classList.add('sort-active');
        state.page = 1;
        draw();
      });
    });

    draw();
  }

  function renderRankTables(data) {
    const { meta, network, top20, bottom20, cafes } = data;
    document.getElementById('rank-rule-note').textContent =
      `Minimum ${meta.min_reviews_for_rank} collected reviews required to qualify (${fmtInt(network.qualified_for_rank_count)} of ${fmtInt(network.cafes_found)} cafes qualified).`;

    // Build spotlight of cafes to inspect first (trending down + lowest 8 in Bottom 20, deduped)
    const attentionMap = new Map();
    for (const c of cafes.filter((x) => x.trending_down)) attentionMap.set(c.place_id, { ...c, flag: 'Trending down (90d)' });
    for (const c of bottom20.slice(0, 8)) {
      if (!attentionMap.has(c.place_id)) attentionMap.set(c.place_id, { ...c, flag: 'Lowest recent avg' });
    }
    const attentionList = Array.from(attentionMap.values()).sort((a, b) => a.avg_rating_collected - b.avg_rating_collected);

    document.getElementById('attention-cafes-grid').innerHTML = attentionList
      .map((c) => {
        const complaints = (c.top_negative_themes || [])
          .map((t) => `<span class="badge badge-bad">${esc(t.label)} (${t.count})</span>`)
          .join(' ');
        const quoteHtml = c.sample_negative_quote
          ? `<div class="quote-item neg" style="margin-top:8px;">“${esc(c.sample_negative_quote.quote)}”<span class="quote-meta">${c.sample_negative_quote.stars}★${c.sample_negative_quote.date ? ` · ${esc(c.sample_negative_quote.date)}` : ''}</span></div>`
          : '';
        return `
        <div class="attention-item">
          <div class="attention-head">
            <div>
              <div class="cafe-name-cell">${c.maps_url ? `<a href="${esc(c.maps_url)}" target="_blank" rel="noopener noreferrer">${esc(c.name)}</a>` : esc(c.name)}</div>
              <div class="cafe-sub-cell">${esc(c.city)} · Collected ${fmtInt(c.collected_reviews)} of ${fmtInt(c.google_review_count)} shown on Google</div>
            </div>
            <div class="attention-badges">
              ${ratingBadge(c.avg_rating_collected)}
              <span class="badge badge-bad">${fmtPct(c.pct_1_2_star)} 1–2★</span>
              ${c.trending_down ? `<span class="badge badge-bad">90d: ${c.trend_delta.toFixed(2)}★</span>` : ''}
            </div>
          </div>
          <div class="attention-complaints">
            <span class="ac-label">Top complaints mentioned:</span>
            ${complaints || '<span class="badge badge-muted">No recurring theme</span>'}
          </div>
          ${quoteHtml}
        </div>`;
      })
      .join('');

    document.getElementById('top20-body').innerHTML = top20
      .map(
        (c, i) => `
      <tr>
        <td class="num">${i + 1}</td>
        <td>
          <div class="cafe-name-cell">${esc(c.name)}</div>
          <div class="cafe-sub-cell">${esc(c.city)}</div>
        </td>
        <td class="num">${ratingBadge(c.avg_rating_collected)}</td>
        <td class="num">${c.google_rating ? `${Number(c.google_rating).toFixed(1)}★` : '—'}</td>
        <td class="num">${fmtInt(c.collected_reviews)} of ${fmtInt(c.google_review_count)}</td>
      </tr>`
      )
      .join('');

    document.getElementById('bottom20-body').innerHTML = bottom20
      .map(
        (c, i) => `
      <tr>
        <td class="num">${i + 1}</td>
        <td>
          <div class="cafe-name-cell">${esc(c.name)}</div>
          <div class="cafe-sub-cell">${esc(c.city)}${c.top_negative_themes?.length ? ` · Complaints: ${c.top_negative_themes.map((t) => `${esc(t.label)} (${t.count})`).join(', ')}` : ''}</div>
        </td>
        <td class="num">${ratingBadge(c.avg_rating_collected)}</td>
        <td class="num"><span class="badge badge-bad">${fmtPct(c.pct_1_2_star)}</span></td>
        <td class="num">${fmtInt(c.collected_reviews)} of ${fmtInt(c.google_review_count)}</td>
      </tr>`
      )
      .join('');
  }

  function renderThemes(data) {
    const { meta, network, themes } = data;
    document.getElementById('themes-subtitle').textContent =
      `Tagged ${fmtInt(network.reviews_theme_tagged)} text reviews (${fmtInt(network.bottom20_text_reviews)} in Bottom 20 cafes) using ${meta.tagging.primary_method}.`;

    const sortedByB20Neg = [...themes].sort((a, b) => b.bottom20_complaint_rate_pct - a.bottom20_complaint_rate_pct);

    new Chart(document.getElementById('themes-compare-chart'), {
      type: 'bar',
      data: {
        labels: sortedByB20Neg.map((t) => t.label),
        datasets: [
          {
            label: 'Bottom 20 cafes (% of text reviews)',
            data: sortedByB20Neg.map((t) => t.bottom20_complaint_rate_pct),
            backgroundColor: '#b91c1c',
            borderRadius: 4,
          },
          {
            label: 'All cafes / Network (% of text reviews)',
            data: sortedByB20Neg.map((t) => t.network_complaint_rate_pct),
            backgroundColor: '#94a3b8',
            borderRadius: 4,
          },
        ],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 12 } },
          tooltip: {
            callbacks: {
              label: (ctx) => `${ctx.dataset.label}: ${ctx.raw}%`,
            },
          },
        },
        scales: {
          x: {
            beginAtZero: true,
            grid: { color: '#eef1f5' },
            title: { display: true, text: '% of tagged text reviews with a negative mention' },
          },
          y: { grid: { display: false } },
        },
      },
    });

    const sortedByMentions = [...themes].sort((a, b) => b.mentions - a.mentions);
    document.getElementById('theme-cards').innerHTML = sortedByMentions
      .map((t) => {
        const negW = t.mentions ? (t.negative_mentions / t.mentions) * 100 : 0;
        const neuW = t.mentions ? (t.neutral_mentions / t.mentions) * 100 : 0;
        const posW = t.mentions ? (t.positive_mentions / t.mentions) * 100 : 0;
        const quotesHtml = (t.example_quotes || [])
          .map(
            (q) =>
              `<li class="quote-item ${q.sentiment === 'negative' ? 'neg' : 'pos'}">“${esc(q.quote)}”<span class="quote-meta">${q.stars}★ · ${esc(q.city)}</span></li>`
          )
          .join('');
        return `
        <div class="theme-card">
          <div class="theme-card-head">
            <h4>${esc(t.label)}</h4>
            <span class="badge ${t.negative_share_pct >= 50 ? 'badge-bad' : t.negative_share_pct >= 25 ? 'badge-warn' : 'badge-good'}">${fmtPct(t.negative_share_pct)} negative</span>
          </div>
          <div class="theme-metrics-row">
            <span><strong>${fmtInt(t.mentions)}</strong> mentions</span>
            <span><strong>${fmtInt(t.negative_mentions)}</strong> negative</span>
            <span>Bottom 20 complaint rate: <strong>${fmtPct(t.bottom20_complaint_rate_pct)}</strong> vs Network <strong>${fmtPct(t.network_complaint_rate_pct)}</strong></span>
          </div>
          <div class="bar-track" title="Negative ${negW.toFixed(0)}% · Neutral ${neuW.toFixed(0)}% · Positive ${posW.toFixed(0)}%">
            <div class="bar-neg" style="width:${negW.toFixed(1)}%"></div>
            <div class="bar-neu" style="width:${neuW.toFixed(1)}%"></div>
            <div class="bar-pos" style="width:${posW.toFixed(1)}%"></div>
          </div>
          ${quotesHtml ? `<ul class="quote-list">${quotesHtml}</ul>` : '<p class="card-sub" style="margin:0;">No anonymized short quotes available.</p>'}
        </div>`;
      })
      .join('');
  }

  function renderObservations(data) {
    const { network, city_view, bottom20, themes, cafes } = data;
    const obs = [];

    // 1. Top complaint theme in Bottom 20 vs Network
    const themesByB20Rate = [...themes].sort((a, b) => b.bottom20_complaint_rate_pct - a.bottom20_complaint_rate_pct);
    const topB20Theme = themesByB20Rate[0];
    const secondB20Theme = themesByB20Rate[1];
    if (topB20Theme) {
      obs.push({
        title: `Negative mentions of ${topB20Theme.label.toLowerCase()} and ${secondB20Theme.label.toLowerCase()} are concentrated in Bottom 20 cafes`,
        body: `In the Bottom 20 cafes (${fmtInt(network.bottom20_text_reviews)} tagged text reviews), ${fmtPct(topB20Theme.bottom20_complaint_rate_pct)} of text reviews mention ${topB20Theme.label.toLowerCase()} negatively versus ${fmtPct(topB20Theme.network_complaint_rate_pct)} across the full network. ${secondB20Theme.label} shows a similar gap (${fmtPct(secondB20Theme.bottom20_complaint_rate_pct)} vs. ${fmtPct(secondB20Theme.network_complaint_rate_pct)} network-wide).`,
      });
    }

    // 2. Highest negative-share themes overall
    const highestNegShare = [...themes]
      .filter((t) => t.mentions >= 40)
      .sort((a, b) => b.negative_share_pct - a.negative_share_pct)
      .slice(0, 2);
    if (highestNegShare.length >= 2) {
      obs.push({
        title: `When customers mention ${highestNegShare[0].label.toLowerCase()} or ${highestNegShare[1].label.toLowerCase()}, reviews skew heavily negative`,
        body: `Across all ${fmtInt(network.reviews_theme_tagged)} tagged text reviews, ${fmtPct(highestNegShare[0].negative_share_pct)} of ${highestNegShare[0].label.toLowerCase()} mentions (${fmtInt(highestNegShare[0].negative_mentions)} of ${fmtInt(highestNegShare[0].mentions)}) and ${fmtPct(highestNegShare[1].negative_share_pct)} of ${highestNegShare[1].label.toLowerCase()} mentions (${fmtInt(highestNegShare[1].negative_mentions)} of ${fmtInt(highestNegShare[1].mentions)}) are negative.`,
      });
    }

    // 3. Lowest-rated cafes to inspect first
    const bottom3 = bottom20.slice(0, 3);
    if (bottom3.length > 0) {
      const listStr = bottom3
        .map((c) => `${c.name} (${c.city}: ${c.avg_rating_collected.toFixed(2)}★ avg across ${c.collected_reviews} collected reviews, ${c.pct_1_2_star}% 1–2★)`)
        .join('; ');
      obs.push({
        title: `Lowest-rated qualifying cafes provide a focused starting list for store-level review`,
        body: `Among the ${fmtInt(network.qualified_for_rank_count)} cafes with at least 15 collected reviews, the lowest averages appear at: ${listStr}. Reviews at these locations most frequently mention ${bottom3[0].top_negative_themes.map((t) => t.label.toLowerCase()).join(', ') || 'service and product consistency'}.`,
      });
    }

    // 4. City-level spread among major cities (>= 100 collected reviews)
    const majorCities = city_view.filter((c) => c.collected_reviews >= 100);
    if (majorCities.length >= 2) {
      const sortedCities = [...majorCities].sort((a, b) => a.avg_rating_collected - b.avg_rating_collected);
      const lowestCity = sortedCities[0];
      const highestCity = sortedCities[sortedCities.length - 1];
      obs.push({
        title: `Noticeable spread across high-volume cities (${lowestCity.city} vs. ${highestCity.city})`,
        body: `Among cities with at least 100 collected reviews, ${lowestCity.city} has the lowest average of collected reviews (${lowestCity.avg_rating_collected.toFixed(2)}★ across ${fmtInt(lowestCity.collected_reviews)} collected reviews; ${fmtPct(lowestCity.pct_1_2_star)} 1–2★), while ${highestCity.city} has the highest (${highestCity.avg_rating_collected.toFixed(2)}★ across ${fmtInt(highestCity.collected_reviews)} collected reviews; ${fmtPct(highestCity.pct_1_2_star)} 1–2★).`,
      });
    }

    // 5. 90-day downward movers
    const downCafes = cafes.filter((c) => c.trending_down).sort((a, b) => a.trend_delta - b.trend_delta);
    if (downCafes.length > 0) {
      const examples = downCafes
        .slice(0, 3)
        .map((c) => `${c.name} (${c.city}: ${c.trend_delta.toFixed(2)}★, from ${c.prev_90d_avg.toFixed(2)}★ to ${c.recent_90d_avg.toFixed(2)}★)`)
        .join('; ');
      obs.push({
        title: `${fmtInt(downCafes.length)} cafe${downCafes.length === 1 ? '' : 's'} met the 90-day downward-trend threshold (≤ −0.20★)`,
        body: `Out of ${fmtInt(network.cafes_eligible_for_trend)} cafes with at least 10 reviews in both 90-day windows, ${fmtInt(downCafes.length)} saw their average drop by 0.20★ or more — led by ${examples}. Most cafes did not have enough recent volume in both windows to compute a reliable 90-day trend.`,
      });
    }

    document.getElementById('observations-list').innerHTML = obs
      .map(
        (o, idx) => `
      <article class="obs-item">
        <div class="obs-num">${idx + 1}</div>
        <div class="obs-body">
          <h3>${esc(o.title)}</h3>
          <p>${esc(o.body)}</p>
        </div>
      </article>`
      )
      .join('');
  }

  function renderMethodFooter(data) {
    const { meta, network } = data;
    const audit = meta.tagging.manual_audit || {};
    const auditStr = audit.checked
      ? `${audit.matched} of ${audit.checked} sampled reviews matched on manual inspection (${((audit.matched / audit.checked) * 100).toFixed(0)}% agreement). ${audit.note || ''}`
      : 'Manual audit pending.';

    const blocks = [
      {
        title: 'Data Source & Public Scope',
        body: `Public Google Maps cafe listings and public customer reviews only (no login-only or private data). Reviewer names, profile links, and personal identifiers were excluded at collection time. Brand HQ (${meta.brand_hq}) was confirmed from bluetokaicoffee.com.`,
      },
      {
        title: 'Collection Run Date, Date Range & Tools',
        body: `Run date: ${meta.run_date}. Collected reviews span ${meta.date_range.earliest_review} to ${meta.date_range.latest_review}. Tools used: ${meta.tools.join('; ')}.`,
      },
      {
        title: 'Coverage & Counts',
        body: `Found ${fmtInt(network.cafes_found)} active Blue Tokai cafes in India (${fmtInt(meta.collection_summary.places_dropped_during_discovery)} non-matching, corporate office, or permanently closed listings were dropped). Collected ${fmtInt(network.reviews_collected)} of ${fmtInt(network.total_google_reviews_shown)} total reviews shown on Google across ${fmtInt(network.cafes_covered)} cafes (${fmtInt(meta.collection_summary.cafes_zero_or_failed)} cafes had 0 reviews on Google). Of collected reviews, ${fmtInt(network.reviews_with_text)} contained text and ${fmtInt(network.reviews_rating_only)} were rating-only.`,
      },
      {
        title: 'Language Handling',
        body: `${fmtInt(meta.language_handling.non_english_text_reviews)} text reviews were detected as non-English (${fmtInt(meta.language_handling.translated_text_reviews)} had Google-provided English translations used for theme tagging; language codes were preserved).`,
      },
      {
        title: 'Theme Tagging & Manual Validation',
        body: `Only the ${fmtInt(network.reviews_theme_tagged)} text reviews were theme-tagged across 13 cafe themes using ${meta.tagging.primary_method} (${fmtInt(meta.tagging.llm_tagged_count)} LLM-tagged, ${fmtInt(meta.tagging.keyword_fallback_count)} keyword-rule fallback). Manual check: ${auditStr}`,
      },
      {
        title: '90-Day Trend, Ranking & Selection Limits',
        body: `90-day trend compares ${meta.date_range.recent_90d_start}–${meta.date_range.recent_90d_end} vs. ${meta.date_range.prev_90d_start}–${meta.date_range.prev_90d_end} and is computed only when a cafe has ≥${meta.min_reviews_per_90d_window} reviews in each window (${fmtInt(network.cafes_eligible_for_trend)} cafes qualified). Top 20 / Bottom 20 rankings require ≥${meta.min_reviews_for_rank} collected reviews (${fmtInt(network.qualified_for_rank_count)} cafes qualified). Public reviews skew toward extreme experiences and reflect collected reviews, not all customers.`,
      },
    ];

    document.getElementById('method-grid').innerHTML = blocks
      .map(
        (b) => `
      <div class="method-block">
        <h3>${esc(b.title)}</h3>
        <p>${esc(b.body)}</p>
      </div>`
      )
      .join('');
  }

  init().catch((err) => {
    console.error(err);
    document.querySelector('main').innerHTML =
      `<div class="card" style="margin-top:24px;border-color:#fca5a5;"><h3>Could not load dashboard data</h3><p>${esc(err.message)}</p></div>`;
  });
})();
