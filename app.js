// AI 수준 트래커 공개본. 데이터(data.js)는 source/update_data.py로 갱신한다. 이 파일은 직접 고친다.
{
  const DATA = window.AIT_DATA || {};
  const calcs = {}, draws = [], cache = {};
  let started = false;
  const data = (id) => {
    if (cache[id]) return cache[id];
    if (calcs[id]) {
      const ins = calcs[id].inputs.map(data);
      if (ins.some((d) => d.status !== 'ok')) return { status: 'error', data: null };
      try { cache[id] = { status: 'ok', data: calcs[id].fn(...ins.map((d) => d.data)) }; }
      catch (e) { console.error(id, e); cache[id] = { status: 'error', data: null }; }
      return cache[id];
    }
    if (Array.isArray(DATA[id])) return (cache[id] = { status: 'ok', data: DATA[id] });
    return { status: 'error', data: null };
  };
  const redraw = (only) => {
    if (!started) return;
    for (const [name, fn] of draws) {
      if (only && name !== only) continue;
      document.querySelectorAll('[data-draw="' + name + '"]').forEach((el) => {
        if (el.closest('[hidden]')) return;
        try { fn(el); } catch (e) { console.error(name, e); }
      });
    }
  };
  window.dash = {
    colors: ['var(--ait-c1)', 'var(--ait-c2)', 'var(--ait-c3)', 'var(--ait-c4)'],
    data,
    calc: (id, def) => { calcs[id] = def; },
    draw: (name, fn) => { if (typeof fn === 'function') draws.push([name, fn]); else redraw(name); },
    // 주소 끝을 #이름 으로 바꾼다. 같은 id의 화면으로 화면이 튀지 않게 잠깐 id를 비운다.
    setLink: (name) => {
      try {
        if (decodeURIComponent(location.hash.slice(1)) === name) return;
        const el = document.getElementById(name);
        if (el) el.removeAttribute('id');
        location.hash = name;
        if (el) el.id = name;
      } catch (e) { /* 주소를 못 바꿔도 화면은 그대로 동작 */ }
    },
    params: () => ({}), setParams: () => {}, resetParams: () => {}, onData: () => {},
  };
  let queued = false;
  const soon = () => { if (queued) return; queued = true; queueMicrotask(() => { queued = false; redraw(); }); };
  const viewObserver = new MutationObserver((ms) => {
    if (ms.some((m) => m.target.matches && m.target.matches('.ait-view, .ait-panel'))) soon();
  });
  let width = 0, timer = 0;
  const sizeObserver = new ResizeObserver((es) => {
    const w = Math.round(es[0].contentRect.width);
    if (w === width) return;
    width = w;
    clearTimeout(timer);
    timer = setTimeout(redraw, 120);
  });
  window.__aitStart = () => {
    started = true;
    viewObserver.observe(document.body, { attributes: true, attributeFilter: ['hidden'], subtree: true });
    const root = document.querySelector('.ait');
    if (root) { width = Math.round(root.getBoundingClientRect().width); sizeObserver.observe(root); }
    redraw();
  };
}

// 고정 기준값: METR 2026-11 과제 묶음(TH1.1+TH2)에서 가장 긴 과제의 길이(분)
const LIMIT_MIN = 12000;
// 최근 추세 계산 시작점: 추론 모델(o1-preview)이 나온 2024년 9월
const RECENT_FROM = '2024-09-01';

const toYear = (iso) => {
  const t = Date.parse(iso + 'T00:00:00Z');
  const y = new Date(t).getUTCFullYear();
  const a = Date.UTC(y, 0, 1), b = Date.UTC(y + 1, 0, 1);
  return y + (t - a) / (b - a);
};
const fromYear = (v) => {
  const y = Math.floor(v);
  const a = Date.UTC(y, 0, 1), b = Date.UTC(y + 1, 0, 1);
  return new Date(a + (v - y) * (b - a));
};
// 최소제곱 직선 y = a + b·x 와 결정계수 R²
const fitLine = (xs, ys) => {
  const n = xs.length;
  const mx = xs.reduce((s, v) => s + v, 0) / n, my = ys.reduce((s, v) => s + v, 0) / n;
  let sxy = 0, sxx = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; }
  const b = sxy / sxx, a = my - b * mx;
  let ssr = 0, sst = 0;
  for (let i = 0; i < n; i++) { ssr += (ys[i] - a - b * xs[i]) ** 2; sst += (ys[i] - my) ** 2; }
  return { a, b, r2: 1 - ssr / sst };
};
const round1 = (v) => Math.round(v * 10) / 10;
const round2 = (v) => Math.round(v * 100) / 100;
const numOrNull = (v) => (v == null || v === '' ? null : +v);
const parseEci = (r) => ({ ...r, eci: +r.eci, ci_low: numOrNull(r.ci_low), ci_high: numOrNull(r.ci_high) });
const parseMetr = (r) => ({
  ...r, horizon_min: +r.horizon_min, low95_min: +r.low95_min, high95_min: +r.high95_min,
  frontier: r.frontier === true || r.frontier === 'true',
});

dash.calc('eci_frontier', {
  title: 'ECI 최고 기록을 세운 모델',
  description: '출시일 순으로 보아, 그때까지의 최고 ECI를 넘어선 모델만 고른 목록',
  inputs: ['eci'],
  fn: (eci) => {
    const rows = eci.map((r) => ({ model: r.model, org: r.org, date: r.date, eci: +r.eci }))
      .sort((p, q) => (p.date < q.date ? -1 : p.date > q.date ? 1 : q.eci - p.eci));
    const records = [];
    let best = -Infinity;
    for (const r of rows) if (r.eci > best) { best = r.eci; records.push(r); }
    return records;
  },
});

dash.calc('eci_summary', {
  title: 'ECI 요약 지표',
  description: '1~3위 모델, 1위의 오차 범위 안에 든 모델 수, 최고 기록 상승 속도(2024년 9월 이후 직선 회귀), 공개 모델이 뒤처진 기간과 그 공개 모델의 순위',
  inputs: ['eci', 'eci_frontier'],
  fn: (eci, frontier) => {
    if (!eci.length || !frontier.length) return [];
    const rows = eci.map(parseEci);
    const ranked = [...rows].sort((p, q) => q.eci - p.eci);
    const [first, second, third] = ranked;
    const recent = frontier.filter((r) => r.date >= RECENT_FROM);
    const fit = fitLine(recent.map((r) => toYear(r.date)), recent.map((r) => r.eci));
    const openIdx = ranked.findIndex((r) => r.weights === 'open');
    const bestOpen = openIdx >= 0 ? ranked[openIdx] : null;
    const caught = bestOpen
      ? rows.filter((r) => r.weights === 'closed' && r.eci >= bestOpen.eci).sort((p, q) => (p.date < q.date ? -1 : 1))[0] || null
      : null;
    const lagDays = caught ? (Date.parse(bestOpen.date) - Date.parse(caught.date)) / 864e5 : null;
    return [{
      leader: first.model, leader_org: first.org, leader_date: first.date, leader_eci: first.eci,
      leader_ci_low: first.ci_low, leader_ci_high: first.ci_high,
      second: second.model, second_eci: second.eci, third: third.model, third_eci: third.eci,
      top3_gap: round1(first.eci - third.eci),
      third_in_leader_ci: first.ci_low != null && third.eci >= first.ci_low,
      band_count: first.ci_low == null ? 0 : ranked.slice(1, 10).filter((r) => r.eci >= first.ci_low).length,
      rate_per_year: round1(fit.b), rate_r2: round2(fit.r2), rate_n: recent.length,
      open_model: bestOpen ? bestOpen.model : null, open_org: bestOpen ? bestOpen.org : null,
      open_date: bestOpen ? bestOpen.date : null, open_eci: bestOpen ? bestOpen.eci : null,
      open_rank: bestOpen ? openIdx + 1 : null,
      caught_by: caught ? caught.model : null, caught_org: caught ? caught.org : null,
      caught_date: caught ? caught.date : null, caught_eci: caught ? caught.eci : null,
      open_lag_months: lagDays == null ? null : Math.round(lagDays / 30.4375),
    }];
  },
});

dash.calc('metr_summary', {
  title: 'METR 시간 지평 요약',
  description: '당시 가장 앞선 모델(frontier)만으로 log₂(시간 지평)을 출시 시점에 직선 회귀해 구한 두 배 기간과 최장 시간 지평',
  inputs: ['metr'],
  fn: (metr) => {
    if (!metr.length) return [];
    const rows = metr.map(parseMetr);
    const front = rows.filter((r) => r.frontier).sort((p, q) => (p.released < q.released ? -1 : 1));
    const fit = fitLine(front.map((r) => toYear(r.released)), front.map((r) => Math.log2(r.horizon_min)));
    const top = [...rows].sort((p, q) => q.horizon_min - p.horizon_min)[0];
    const reach = fromYear((Math.log2(LIMIT_MIN) - fit.a) / fit.b);
    return [{
      doubling_months: round1(12 / fit.b), fit_r2: round2(fit.r2), fit_n: front.length,
      fit_a: fit.a, fit_b: fit.b, fit_from: front[0].released, fit_to: front[front.length - 1].released,
      top_model: top.model, top_date: top.released, top_hours: round1(top.horizon_min / 60),
      top_low_hours: round1(top.low95_min / 60), top_high_hours: Math.round(top.high95_min / 60),
      first_model: front[0].model, first_date: front[0].released, first_min: round1(front[0].horizon_min),
      growth_x: Math.round(top.horizon_min / front[0].horizon_min),
      reach_limit_month: reach.toISOString().slice(0, 7),
    }];
  },
});

// ---------- 표시 형식 ----------
const fmt1 = d3.format(',.1f');
const fmtInt = d3.format(',');
const fmtNum = (v) => (v == null ? '—' : fmt1(v));
const fmtCount = (v) => (v == null ? '—' : fmtInt(v));
const fmtDate = (iso) => { if (!iso) return '—'; const [y, m, d] = iso.split('-').map(Number); return `${y}년 ${m}월 ${d}일`; };
const fmtMonth = (ym) => { if (!ym) return '—'; const [y, m] = ym.split('-').map(Number); return `${y}년 ${m}월`; };
const fmtTrim = d3.format(',.1~f');
const fmtDur = (min) => (min < 60 ? `${fmtTrim(min)}분` : min < 60000 ? `${fmtTrim(min / 60)}시간` : `${fmtInt(Math.round(min / 60))}시간`);
const text = (v) => (v == null ? '—' : String(v));
const parseDay = (iso) => new Date(iso + 'T00:00:00Z');
const make = (tag, txt, cls) => { const n = document.createElement(tag); if (txt != null) n.textContent = txt; if (cls) n.className = cls; return n; };
// 사람의 근무 시간(하루 8시간, 1주 40시간, 1달 160시간)으로 바꿔 읽기
const humanScale = (hours) => {
  if (hours == null) return '—';
  if (hours < 1) return '사람이 1시간 안에 끝내는 일';
  if (hours < 6) return '사람이 몇 시간 걸리는 일';
  if (hours < 12) return '사람이 하루쯤 걸리는 일';
  if (hours < 30) return '사람이 며칠 걸리는 일';
  if (hours < 80) return '사람이 1주쯤 걸리는 일';
  if (hours < 130) return '사람이 2~3주 걸리는 일';
  if (hours < 250) return '사람이 한 달쯤 걸리는 일';
  return '사람이 한 달 넘게 걸리는 일';
};

// 색: 최고·선두 = 첫째 계열 색, 공개 모델 = 둘째 계열 색 (사이트 전체에서 같은 뜻)
document.querySelectorAll('.ait').forEach((r) => {
  r.style.setProperty('--ait-accent', dash.colors[0]);
  r.style.setProperty('--ait-open', dash.colors[1]);
});
document.querySelectorAll('.ait-sw[data-color], .ait-sw-bar[data-color]').forEach((e) => { e.style.background = dash.colors[+e.getAttribute('data-color')]; });
document.querySelectorAll('.ait-sw[data-color-var]').forEach((e) => { e.style.background = `var(${e.getAttribute('data-color-var')})`; });
document.querySelectorAll('.ait-sw-muted').forEach((e) => { e.style.background = 'var(--cds-chart-muted)'; });

// ---------- 문장·카드 속 숫자 ----------
const FIELDS = {
  'leader': ['eci_summary', 'leader', text],
  'leader-org': ['eci_summary', 'leader_org', text],
  'leader-eci': ['eci_summary', 'leader_eci', fmtNum],
  'second': ['eci_summary', 'second', text],
  'third': ['eci_summary', 'third', text],
  'top3-gap': ['eci_summary', 'top3_gap', fmtNum],
  'band-count': ['eci_summary', 'band_count', fmtCount],
  'rate': ['eci_summary', 'rate_per_year', fmtNum],
  'open-model': ['eci_summary', 'open_model', text],
  'open-org': ['eci_summary', 'open_org', text],
  'open-eci': ['eci_summary', 'open_eci', fmtNum],
  'open-rank': ['eci_summary', 'open_rank', fmtCount],
  'open-lag': ['eci_summary', 'open_lag_months', fmtCount],
  'caught-by': ['eci_summary', 'caught_by', text],
  'doubling': ['metr_summary', 'doubling_months', fmtNum],
  'top-model': ['metr_summary', 'top_model', text],
  'top-hours': ['metr_summary', 'top_hours', fmtNum],
  'top-low': ['metr_summary', 'top_low_hours', fmtNum],
  'top-high': ['metr_summary', 'top_high_hours', fmtCount],
  'top-human': ['metr_summary', 'top_hours', humanScale],
  'first-date': ['metr_summary', 'first_date', (v) => (v ? fmtMonth(v.slice(0, 7)) : '—')],
  'first-min': ['metr_summary', 'first_min', fmtNum],
  'growth-x': ['metr_summary', 'growth_x', fmtCount],
  'reach-limit': ['metr_summary', 'reach_limit_month', fmtMonth],
  'last-update': ['meta', 'fetched', fmtDate],
};
const firstRow = (id) => { const d = dash.data(id); return { d, row: d.status === 'ok' && Array.isArray(d.data) && d.data.length ? d.data[0] : null }; };
for (const [name, [src, field, format]] of Object.entries(FIELDS)) {
  dash.draw(name, (el) => {
    const { d, row } = firstRow(src);
    el.textContent = row ? format(row[field]) : '—';
    if (d.status !== 'loading') el.classList.remove('dash-skeleton');
  });
}
dash.draw('limit-hours', (el) => { el.textContent = fmtInt(LIMIT_MIN / 60); });
// METR이 마지막으로 잰 모델(출시일 기준)
dash.draw('metr-last', (el) => {
  const d = dash.data('metr');
  if (d.status !== 'ok' || !d.data.length) { el.textContent = '—'; return; }
  const last = d.data.reduce((p, q) => (q.released > p.released ? q : p));
  el.textContent = `${last.model}(${fmtMonth(last.released.slice(0, 7))} 출시)`;
});

// ---------- 갱신 상태 ----------
const STALE_DAYS = 60;
const daysSince = (iso) => Math.floor((Date.now() - new Date(iso + 'T00:00:00').getTime()) / 86400000);

// 마지막 갱신이 오래되면 머리에 알림
dash.draw('stale', (el) => {
  const { row } = firstRow('meta');
  const days = row && row.fetched ? daysSince(row.fetched) : 0;
  el.classList.toggle('is-off', !(days > STALE_DAYS));
  if (days > STALE_DAYS) el.textContent = `자료가 오래됐어요. 마지막 갱신이 ${fmtDate(row.fetched)}(${days}일 전)이라, 지금은 더 앞선 모델이 나와 있을 수 있어요.`;
});

// 지난 갱신과 비교한 한 줄. 같은 날 갱신이면 숨긴다.
dash.draw('since-last', (el) => {
  const { row } = firstRow('meta');
  const p = row && row.previous;
  const e = dash.data('eci'), m = dash.data('metr');
  el.classList.add('is-off');
  if (!p || !p.fetched || p.fetched >= row.fetched || e.status !== 'ok' || m.status !== 'ok') return;
  const lead = e.data.reduce((a, b) => (b.eci > a.eci ? b : a));
  const top = m.data.reduce((a, b) => (b.horizon_min > a.horizon_min ? b : a));
  const diff = lead.eci - p.leader_eci;
  const parts = [];
  if (lead.model !== p.leader) parts.push(`1위가 ${p.leader}에서 ${lead.model}(으)로 바뀌었고`);
  parts.push(Math.abs(diff) < 0.05 ? '1위 점수는 그대로' : `1위 점수는 ${diff > 0 ? '+' : '−'}${Math.abs(diff).toFixed(1)}점`);
  const r = top.horizon_min / p.top_horizon_min;
  parts.push(Math.abs(r - 1) < 0.005 ? '가장 긴 일의 길이는 그대로예요' : `가장 긴 일의 길이는 ${r.toFixed(1)}배가 됐어요`);
  el.textContent = `지난 갱신(${fmtDate(p.fetched)})과 비교하면 ${parts.join(', ')}.`;
  el.classList.remove('is-off');
});

// 데이터에 따라 둘 중 한 문장만 보이기
dash.draw('overlap-verdict', (el) => {
  const { row } = firstRow('eci_summary');
  const box = el.parentElement;
  if (!box) return;
  box.querySelectorAll(':scope > .ait-v-in').forEach((n) => { n.hidden = !(row && row.third_in_leader_ci); });
  box.querySelectorAll(':scope > .ait-v-out').forEach((n) => { n.hidden = !(row && !row.third_in_leader_ci); });
});
dash.draw('band-verdict', (el) => {
  const { row } = firstRow('eci_summary');
  const box = el.parentElement;
  if (!box) return;
  box.querySelectorAll(':scope > .ait-b-some').forEach((n) => { n.hidden = !(row && row.band_count > 0); });
  box.querySelectorAll(':scope > .ait-b-none').forEach((n) => { n.hidden = !(row && row.band_count === 0); });
});

// ---------- 차트 공통 ----------
function tipLines(lines) {
  return lines.map(([t, cls]) => { const div = document.createElement('div'); if (cls) div.className = cls; div.textContent = t; return div; });
}
function placeTip(box, tip, x, y) {
  tip.hidden = false;
  const w = box.clientWidth, tw = tip.offsetWidth, th = tip.offsetHeight;
  let left = x + 14; if (left + tw > w) left = x - tw - 14; if (left < 0) left = Math.max(0, w - tw);
  let top = y - th - 12; if (top < 0) top = y + 14;
  tip.style.left = left + 'px'; tip.style.top = top + 'px';
}
function failMessage(el, status) {
  const p = document.createElement('p');
  p.className = 'ait-msg';
  p.textContent = status === 'error' ? '데이터를 불러오지 못했어요.' : '—';
  el.replaceChildren(p);
  if (status !== 'loading') el.classList.remove('dash-skeleton');
}
function measure(svg, labels, cls) {
  const t = svg.append('text').attr('visibility', 'hidden');
  if (cls) t.attr('class', cls);
  let max = 0;
  for (const s of labels) { t.text(s); max = Math.max(max, t.node().getComputedTextLength() || s.length * 7); }
  t.remove();
  return max;
}
function hoverLayer(svg, el, m, W, H, pts, maxDist, linesFor) {
  const focus = svg.append('circle').attr('r', 9).attr('fill', 'none').style('stroke', 'var(--color-fg)').attr('stroke-width', 2).attr('visibility', 'hidden');
  const tip = document.createElement('div'); tip.className = 'ait-tip'; tip.hidden = true; el.appendChild(tip);
  const delaunay = d3.Delaunay.from(pts, (p) => p.px, (p) => p.py);
  const hide = () => { focus.attr('visibility', 'hidden'); tip.hidden = true; };
  svg.append('rect').attr('x', m.left).attr('y', m.top).attr('width', W - m.left - m.right).attr('height', H - m.top - m.bottom)
    .attr('fill', 'transparent')
    .on('pointermove', (ev) => {
      const [px, py] = d3.pointer(ev);
      const p = pts[delaunay.find(px, py)];
      if (!p || Math.hypot(p.px - px, p.py - py) > maxDist) { hide(); return; }
      focus.attr('cx', p.px).attr('cy', p.py).attr('visibility', 'visible');
      tip.replaceChildren(...tipLines(linesFor(p.row)));
      const scale = el.clientWidth / W;
      placeTip(el, tip, p.px * scale, p.py * scale);
    })
    .on('pointerleave', hide);
}
const boxesOverlap = (a, b, pad = 8) => a.x < b.x + b.width + pad && b.x < a.x + a.width + pad && a.y < b.y + b.height && b.y < a.y + a.height;
const eciTip = (r, extra = []) => [
  [r.model, 'ait-tip-h'],
  [`${r.org}, ${r.weights === 'open' ? '공개 모델' : r.weights === 'closed' ? '비공개 모델' : '공개 여부 미상'}, ${fmtDate(r.date)}`, 'ait-tip-m'],
  [`종합 점수 ${fmt1(r.eci)}점`],
  [r.ci_low == null ? '척도의 기준 모델(오차 범위 없음)' : `오차 범위 ${fmt1(r.ci_low)}~${fmt1(r.ci_high)}점`, 'ait-tip-m'],
  ...extra,
];

// ---------- 자세히: 상위 5개 모델의 점수와 오차 범위 ----------
dash.draw('leader-range', (el) => {
  const d = dash.data('eci');
  if (d.status !== 'ok' || !d.data.length) { failMessage(el, d.status); return; }
  el.classList.remove('dash-skeleton');
  const rows = d.data.map(parseEci).sort((p, q) => q.eci - p.eci).slice(0, 5);
  const lead = rows[0];
  const W = Math.max(280, el.clientWidth), rowH = 46;
  el.replaceChildren();
  const m = { top: 6, right: 56, bottom: 30, left: 0 };
  const H = m.top + rows.length * rowH + m.bottom;
  const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('height', H)
    .attr('role', 'img').attr('aria-label', `종합 점수 상위 ${rows.length}개 모델의 점수와 오차 범위. 1위 ${lead.model}`);
  m.left = Math.ceil(measure(svg, rows.map((r) => r.model), 'ait-lbl')) + 16;
  const lo = d3.min(rows, (r) => r.ci_low ?? r.eci), hi = d3.max(rows, (r) => r.ci_high ?? r.eci);
  const x = d3.scaleLinear().domain([lo - 0.6, hi + 0.6]).range([m.left, W - m.right]);
  const yOf = (i) => m.top + i * rowH + rowH / 2;
  if (lead.ci_low != null) {
    svg.append('rect').attr('x', x(lead.ci_low)).attr('width', x(lead.ci_high) - x(lead.ci_low))
      .attr('y', m.top).attr('height', rows.length * rowH).attr('rx', 6)
      .style('fill', 'var(--ait-accent)').attr('fill-opacity', 0.13);
  }
  svg.append('g').attr('transform', `translate(0,${H - m.bottom + 6})`)
    .call(d3.axisBottom(x).ticks(Math.max(3, Math.floor((W - m.left - m.right) / 70))).tickSize(0).tickPadding(6).tickFormat(d3.format('d')))
    .call((g) => g.select('.domain').remove());
  rows.forEach((r, i) => {
    const y = yOf(i);
    svg.append('text').attr('class', i === 0 ? 'ait-lbl' : null).attr('x', m.left - 14).attr('y', y + 4).attr('text-anchor', 'end').text(r.model);
    if (r.ci_low != null) {
      svg.append('line').attr('x1', x(r.ci_low)).attr('x2', x(r.ci_high)).attr('y1', y).attr('y2', y)
        .style('stroke', i === 0 ? 'var(--ait-accent)' : 'var(--color-fg-muted)').attr('stroke-width', 2).attr('stroke-linecap', 'round');
    }
    svg.append('circle').attr('cx', x(r.eci)).attr('cy', y).attr('r', 6.5)
      .style('fill', i === 0 ? 'var(--ait-accent)' : r.weights === 'open' ? 'var(--ait-open)' : 'var(--color-fg)')
      .style('stroke', 'var(--color-panel)').attr('stroke-width', 2);
    svg.append('text').attr('class', i === 0 ? 'ait-lbl' : null).attr('x', W - m.right + 12).attr('y', y + 4).text(fmt1(r.eci));
  });
  hoverLayer(svg, el, m, W, H, rows.map((r, i) => ({ row: r, px: x(r.eci), py: yOf(i) })), 40, (r) => eciTip(r));
});

// ---------- 자세히: 일의 길이를 근무 시간 칸으로 ----------
dash.draw('horizon-ruler', (el) => {
  const { d, row: s } = firstRow('metr_summary');
  if (!s) { failMessage(el, d.status); return; }
  el.classList.remove('dash-skeleton');
  const topH = s.top_hours, firstH = s.first_min / 60;
  // 칸 하나의 크기: 가장 긴 기록이 10칸 안에 들어가도록 하루 → 1주 → 1달 순으로 키운다
  const unit = topH <= 72 ? { h: 8, cell: '하루 근무 8시간', group: 5, mark: (k) => `${k}주` }
    : topH <= 360 ? { h: 40, cell: '1주 근무 40시간', group: 4, mark: (k) => `${k}달` }
    : { h: 160, cell: '한 달 근무 160시간', group: 12, mark: (k) => `${k}년` };
  const n = Math.max(10, Math.ceil(topH / unit.h) + 1);
  const W = Math.max(280, el.clientWidth);
  el.replaceChildren();
  const bands = [
    { model: s.first_model, date: s.first_date, hours: firstH, lead: false },
    { model: s.top_model, date: s.top_date, hours: topH, lead: true },
  ];
  const cellH = 30, gap = 3, groupGap = 12, blockH = 26 + cellH + 22;
  const H = bands.length * blockH + 28;
  const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('height', H)
    .attr('role', 'img').attr('aria-label', `사람 근무 시간으로 본 일의 길이: ${s.first_model} ${fmtDur(s.first_min)}, ${s.top_model} ${fmtDur(topH * 60)}`);
  const groups = Math.floor((n - 1) / unit.group);
  const cw = (W - (n - 1) * gap - groups * groupGap) / n;
  const cx = (i) => i * (cw + gap) + Math.floor(i / unit.group) * groupGap;
  bands.forEach((b, k) => {
    const y0 = k * blockH;
    svg.append('text').attr('class', 'ait-lbl').attr('x', 0).attr('y', y0 + 15).text(b.model);
    svg.append('text').attr('x', W).attr('y', y0 + 15).attr('text-anchor', 'end')
      .text(`${fmtMonth(b.date.slice(0, 7))} · `).append('tspan').attr('class', 'ait-lbl').style('fill', 'var(--color-fg)').style('font-weight', 'var(--cds-font-weight-medium)').text(fmtDur(b.hours * 60));
    for (let i = 0; i < n; i++) {
      const x = cx(i), y = y0 + 24;
      svg.append('rect').attr('x', x).attr('y', y).attr('width', cw).attr('height', cellH).attr('rx', 4).style('fill', 'var(--cds-chart-grid)');
      const frac = Math.max(0, Math.min(1, (b.hours - i * unit.h) / unit.h));
      if (frac > 0) {
        svg.append('rect').attr('x', x).attr('y', y).attr('width', Math.max(2.5, frac * cw)).attr('height', cellH).attr('rx', frac * cw < 8 ? 1.5 : 4)
          .style('fill', b.lead ? 'var(--ait-accent)' : 'var(--color-fg-muted)');
      }
    }
  });
  // 칸 아래 이름표: 묶음이 끝나는 곳마다
  for (let k = 1; k * unit.group <= n; k++) {
    const i = k * unit.group - 1;
    svg.append('text').attr('x', cx(i) + cw).attr('y', H - 22).attr('text-anchor', 'end').text(unit.mark(k));
  }
  svg.append('text').attr('x', 0).attr('y', H - 4).text(`칸 하나 = ${unit.cell}`);
});

// ---------- 자세히: 비공개 모델이 닿은 날과 공개 모델이 나온 날 ----------
dash.draw('open-timeline', (el) => {
  const { d, row: s } = firstRow('eci_summary');
  if (!s) { failMessage(el, d.status); return; }
  el.classList.remove('dash-skeleton');
  el.replaceChildren();
  if (!s.open_model || !s.caught_date) { el.appendChild(make('p', '비교할 공개 모델이 없어요.', 'ait-msg')); return; }
  const t0 = parseDay(s.caught_date), t1 = parseDay(s.open_date);
  const span = Math.max(30, (t1 - t0) / 864e5);
  const W = Math.max(280, el.clientWidth), H = 196;
  const m = { left: 8, right: 8 };
  const x = d3.scaleUtc().domain([new Date(+t0 - span * 0.22 * 864e5), new Date(+t1 + span * 0.22 * 864e5)]).range([m.left, W - m.right]);
  const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('height', H)
    .attr('role', 'img').attr('aria-label', `${s.caught_by}(비공개)가 ${fmtDate(s.caught_date)}에 닿은 점수에 ${s.open_model}(공개)이 ${fmtDate(s.open_date)}에 닿음`);
  const axisY = 150;
  const months = Math.round((x.domain()[1] - x.domain()[0]) / (30.4 * 864e5));
  const every = W < 420 ? Math.max(2, Math.ceil(months / 4)) : Math.max(1, Math.ceil(months / 9));
  svg.append('g').attr('transform', `translate(0,${axisY})`)
    .call(d3.axisBottom(x).ticks(d3.utcMonth.every(every)).tickSize(5).tickPadding(7)
      .tickFormat((dt, i) => (i === 0 || dt.getUTCMonth() === 0 ? d3.utcFormat('%Y년 %-m월')(dt) : d3.utcFormat('%-m월')(dt))));
  // 뒤처진 기간 띠
  svg.append('rect').attr('x', x(t0)).attr('width', x(t1) - x(t0)).attr('y', axisY - 8).attr('height', 16).attr('rx', 8)
    .style('fill', 'var(--color-fg)').attr('fill-opacity', 0.08);
  const lanes = [
    { t: t0, y: 34, name: s.caught_by, sub: `비공개, ${fmtDate(s.caught_date)}`, color: 'var(--color-fg)', anchor: 'start', dx: 14 },
    { t: t1, y: 92, name: s.open_model, sub: `공개, ${fmtDate(s.open_date)}`, color: 'var(--ait-open)', anchor: 'end', dx: -14 },
  ];
  lanes.forEach((l) => {
    svg.append('line').attr('x1', x(l.t)).attr('x2', x(l.t)).attr('y1', l.y).attr('y2', axisY)
      .style('stroke', 'var(--color-fg-muted)').attr('stroke-dasharray', '2 3');
    svg.append('circle').attr('cx', x(l.t)).attr('cy', l.y).attr('r', 7).style('fill', l.color).style('stroke', 'var(--color-panel)').attr('stroke-width', 2);
    svg.append('circle').attr('cx', x(l.t)).attr('cy', axisY).attr('r', 3.5).style('fill', l.color);
    const tx = Math.max(0, Math.min(W, x(l.t) + l.dx));
    svg.append('text').attr('class', 'ait-lbl').attr('x', tx).attr('y', l.y - 3).attr('text-anchor', l.anchor).text(l.name);
    svg.append('text').attr('x', tx).attr('y', l.y + 14).attr('text-anchor', l.anchor).text(l.sub);
  });
  svg.append('text').attr('x', (x(t0) + x(t1)) / 2).attr('y', axisY - 14).attr('text-anchor', 'middle').text('뒤처진 기간');
});

// ---------- 지표 1: 종합 점수 차트 ----------
dash.draw('eci-chart', (el) => {
  const src = dash.data('eci'), fr = dash.data('eci_frontier');
  if (src.status !== 'ok' || fr.status !== 'ok' || !src.data.length || !Array.isArray(fr.data) || !fr.data.length) {
    failMessage(el, src.status === 'error' || fr.status === 'error' ? 'error' : src.status);
    return;
  }
  el.classList.remove('dash-skeleton');
  const rows = src.data.map((r) => ({ ...parseEci(r), t: parseDay(r.date) }));
  const records = fr.data.map((r) => ({ ...r, t: parseDay(r.date) }));
  const isRecord = new Set(records.map((r) => r.model));
  const W = Math.max(280, el.clientWidth), H = 400;
  el.replaceChildren();
  const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('height', H)
    .attr('role', 'img').attr('aria-label', `모델 ${rows.length}개의 출시일별 종합 점수와 최고 기록선`);
  const tMax = d3.max(rows, (r) => r.t);
  const x0 = new Date(Date.UTC(d3.min(rows, (r) => r.t).getUTCFullYear(), 0, 1));
  const y = d3.scaleLinear().domain([d3.min(rows, (r) => r.eci) - 4, d3.max(rows, (r) => r.eci) + 8]).nice();
  const yTicks = y.ticks(6);
  const m = { top: 28, right: 16, bottom: 30, left: Math.ceil(measure(svg, yTicks.map(String))) + 12 };
  const x = d3.scaleUtc().domain([x0, new Date(+tMax + 25 * 864e5)]).range([m.left, W - m.right]);
  y.range([H - m.bottom, m.top]);
  svg.append('text').attr('x', 0).attr('y', 12).text('종합 점수');
  svg.append('g').attr('transform', `translate(${m.left},0)`)
    .call(d3.axisLeft(y).tickValues(yTicks).tickSize(-(W - m.left - m.right)).tickPadding(8))
    .call((g) => g.select('.domain').remove());
  svg.append('g').attr('transform', `translate(0,${H - m.bottom})`)
    .call(d3.axisBottom(x).ticks(d3.utcYear.every(1)).tickFormat(d3.utcFormat('%Y년')).tickSize(4).tickPadding(6));
  // 그 밖의 모델(흐리게) → 공개 모델 → 최고 기록 모델 순으로 겹쳐 그림
  const others = rows.filter((r) => !isRecord.has(r.model));
  svg.append('g').selectAll('circle').data(others.filter((r) => r.weights !== 'open')).join('circle')
    .attr('cx', (r) => x(r.t)).attr('cy', (r) => y(r.eci)).attr('r', 3)
    .style('fill', 'var(--cds-chart-muted)').attr('fill-opacity', 0.7);
  svg.append('g').selectAll('circle').data(others.filter((r) => r.weights === 'open')).join('circle')
    .attr('cx', (r) => x(r.t)).attr('cy', (r) => y(r.eci)).attr('r', 3)
    .style('fill', dash.colors[1]).attr('fill-opacity', 0.65);
  // 최고 기록선: 다음 기록이 나올 때까지 그 값이 유지되므로 계단 모양
  const stepData = [...records, { t: tMax, eci: records[records.length - 1].eci }];
  svg.append('path').datum(stepData)
    .attr('d', d3.line().x((r) => x(r.t)).y((r) => y(r.eci)).curve(d3.curveStepAfter))
    .attr('fill', 'none').style('stroke', dash.colors[0]).attr('stroke-width', 2);
  const recRows = rows.filter((r) => isRecord.has(r.model));
  svg.append('g').selectAll('circle').data(recRows).join('circle')
    .attr('cx', (r) => x(r.t)).attr('cy', (r) => y(r.eci)).attr('r', 5)
    .style('fill', dash.colors[0]).style('stroke', 'var(--color-panel)').attr('stroke-width', 1.5);
  // 이름 표시: 각 해가 시작될 때의 최고 기록 모델과 현재 1위
  const lead = rows.reduce((p, q) => (q.eci > p.eci ? q : p));
  const named = [];
  const years = d3.range(x0.getUTCFullYear() + 1, tMax.getUTCFullYear() + 1);
  for (const yr of years) {
    const cut = Date.UTC(yr, 0, 1);
    const holder = [...records].reverse().find((r) => +r.t < cut);
    if (holder && holder.model !== lead.model && !named.includes(holder)) named.push(holder);
  }
  // 현재 1위 이름을 먼저 놓고, 이미 놓인 이름과 겹치는 이름은 생략
  const placed = [];
  const overlaps = (b) => placed.some((p) => boxesOverlap(b, p));
  const leadLbl = svg.append('text').attr('class', 'ait-lbl').attr('x', x(lead.t) - 8).attr('y', y(lead.eci) - 10)
    .attr('text-anchor', 'end').text(`${lead.model} · ${fmt1(lead.eci)}점`);
  placed.push(leadLbl.node().getBBox());
  // 1위 가까이의 이름은 점과 겹쳐 읽기 어려우므로 생략
  if (W >= 560) named.filter((r) => x(lead.t) - x(r.t) > (W - m.left - m.right) / 3).forEach((r) => {
    const t = svg.append('text').attr('class', 'ait-lbl').attr('x', x(r.t) + 6).attr('y', y(r.eci) - 10).text(r.model);
    const b = t.node().getBBox();
    if (b.x + b.width > W - m.right || overlaps(b)) t.remove(); else placed.push(b);
  });
  hoverLayer(svg, el, m, W, H, rows.map((r) => ({ row: r, px: x(r.t), py: y(r.eci) })), 36,
    (r) => eciTip(r, isRecord.has(r.model) ? [['나왔을 때 최고 기록', 'ait-tip-m']] : []));
});

// ---------- 지표 2: 혼자 해내는 일의 길이 차트 ----------
const METR_TICKS = [[5, '5분'], [30, '30분'], [120, '2시간'], [480, '8시간'], [2400, '40시간'], [9600, '160시간'], [60000, '1,000시간']];
const METR_REFS = [[480, '하루 근무'], [2400, '1주 근무'], [9600, '1달 근무']];
dash.draw('metr-chart', (el) => {
  const src = dash.data('metr'), sm = dash.data('metr_summary');
  if (src.status !== 'ok' || sm.status !== 'ok' || !src.data.length || !Array.isArray(sm.data) || !sm.data.length) {
    failMessage(el, src.status === 'error' || sm.status === 'error' ? 'error' : src.status);
    return;
  }
  el.classList.remove('dash-skeleton');
  const s = sm.data[0];
  const rows = src.data.map((r) => ({ ...parseMetr(r), t: parseDay(r.released) }));
  const W = Math.max(280, el.clientWidth), H = 400;
  el.replaceChildren();
  const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('height', H)
    .attr('role', 'img').attr('aria-label', `모델 ${rows.length}개가 혼자 해내는 일의 길이, 약 ${s.doubling_months}개월마다 두 배`);
  // 세로축은 오차 범위 대신 측정값이 잘 보이도록 잡고, 넘치는 오차 막대는 위쪽을 자른다
  const yMin = Math.min(3, d3.min(rows, (r) => r.low95_min) * 0.8);
  const yMax = Math.max(20000, d3.max(rows, (r) => r.horizon_min) * 4);
  const y = d3.scaleLog().domain([yMin, yMax]);
  const ticks = METR_TICKS.filter(([v]) => v >= yMin && v <= yMax);
  const m = { top: 28, right: 16, bottom: 30, left: Math.ceil(measure(svg, ticks.map((t) => t[1]))) + 12 };
  const tMin = d3.min(rows, (r) => r.t), tMax = d3.max(rows, (r) => r.t);
  const x = d3.scaleUtc().domain([new Date(+tMin - 60 * 864e5), new Date(+tMax + 60 * 864e5)]).range([m.left, W - m.right]);
  y.range([H - m.bottom, m.top]);
  const labelOf = new Map(ticks);
  svg.append('text').attr('x', 0).attr('y', 12).text('사람이 걸리는 시간');
  svg.append('g').attr('transform', `translate(${m.left},0)`)
    .call(d3.axisLeft(y).tickValues(ticks.map((t) => t[0])).tickFormat((v) => labelOf.get(v)).tickSize(-(W - m.left - m.right)).tickPadding(8))
    .call((g) => g.select('.domain').remove());
  const narrow = W - m.left - m.right < 460;
  svg.append('g').attr('transform', `translate(0,${H - m.bottom})`)
    .call(d3.axisBottom(x).ticks(narrow ? d3.utcYear.every(1) : d3.utcMonth.every(6))
      .tickFormat((dt) => (dt.getUTCMonth() === 0 ? d3.utcFormat('%Y년')(dt) : d3.utcFormat('%-m월')(dt))).tickSize(4).tickPadding(6));
  // 추세선: 회귀에 쓴 기간 안에서만 그림 (이 눈금에서는 직선)
  const yAt = (iso) => 2 ** (s.fit_a + s.fit_b * toYear(iso));
  svg.append('line')
    .attr('x1', x(parseDay(s.fit_from))).attr('y1', y(yAt(s.fit_from)))
    .attr('x2', x(parseDay(s.fit_to))).attr('y2', y(yAt(s.fit_to)))
    .style('stroke', 'var(--color-fg-muted)').attr('stroke-width', 1.5).attr('stroke-dasharray', '5 4');
  const colorOf = (r) => (r.frontier ? dash.colors[0] : 'var(--cds-chart-muted)');
  svg.append('g').selectAll('line').data(rows).join('line')
    .attr('x1', (r) => x(r.t)).attr('x2', (r) => x(r.t))
    .attr('y1', (r) => y(Math.max(r.low95_min, yMin))).attr('y2', (r) => y(Math.min(r.high95_min, yMax)))
    .style('stroke', colorOf).attr('stroke-width', 3).attr('opacity', 0.3).attr('stroke-linecap', 'round');
  // 위쪽이 잘린 오차 막대에는 작은 화살표
  svg.append('g').selectAll('path').data(rows.filter((r) => r.high95_min > yMax)).join('path')
    .attr('d', (r) => `M${x(r.t) - 4},${m.top + 6} L${x(r.t)},${m.top} L${x(r.t) + 4},${m.top + 6}`)
    .attr('fill', 'none').style('stroke', colorOf).attr('stroke-width', 1.5).attr('opacity', 0.6);
  svg.append('g').selectAll('circle').data([...rows].sort((p, q) => p.frontier - q.frontier)).join('circle')
    .attr('cx', (r) => x(r.t)).attr('cy', (r) => y(r.horizon_min)).attr('r', (r) => (r.frontier ? 5 : 4))
    .style('fill', colorOf).style('stroke', 'var(--color-panel)').attr('stroke-width', 1.5);
  const first = rows.reduce((p, q) => (q.t < p.t ? q : p));
  const top = rows.reduce((p, q) => (q.horizon_min > p.horizon_min ? q : p));
  const modelBoxes = [
    svg.append('text').attr('class', 'ait-lbl').attr('x', x(first.t) + 10).attr('y', y(first.horizon_min) + 4).text(`${first.model} · ${fmtDur(first.horizon_min)}`),
    svg.append('text').attr('class', 'ait-lbl').attr('x', x(top.t) - 10).attr('y', y(top.horizon_min) - 12).attr('text-anchor', 'end').text(`${top.model} · ${fmtDur(top.horizon_min)}`),
  ].map((t) => t.node().getBBox());
  // 근무 시간 기준선 이름: 모델 이름과 겹치면 생략
  METR_REFS.filter(([v]) => v >= yMin && v <= yMax).forEach(([v, label]) => {
    const t = svg.append('text').attr('x', m.left + 6).attr('y', y(v) - 5).text(label);
    if (modelBoxes.some((b) => boxesOverlap(t.node().getBBox(), b, 24))) t.remove();
  });
  hoverLayer(svg, el, m, W, H, rows.map((r) => ({ row: r, px: x(r.t), py: y(r.horizon_min) })), 40, (r) => [
    [r.model, 'ait-tip-h'],
    [fmtDate(r.released), 'ait-tip-m'],
    [`사람이 ${fmtDur(r.horizon_min)} 걸리는 일을 절반쯤 성공`],
    [`오차 범위 ${fmtDur(r.low95_min)} ~ ${fmtDur(r.high95_min)}`, 'ait-tip-m'],
    [r.frontier ? '나왔을 때 가장 앞선 모델(추세 계산에 포함)' : '나왔을 때 가장 앞서지는 않음(추세 계산에서 제외)', 'ait-tip-m'],
  ]);
});

// ---------- 표 ----------
function cell(tr, value, cls) { const td = document.createElement('td'); if (cls) td.className = cls; if (value != null) td.textContent = value; tr.appendChild(td); return td; }
function failRow(el, status, span) {
  const tr = document.createElement('tr'); cell(tr, status === 'error' ? '데이터를 불러오지 못했어요.' : '—'); tr.firstChild.colSpan = span; el.appendChild(tr);
}
const keyEnc = (s) => String(s).replace(/[%&=,]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

// AI 랭킹: 상위 10개, 오차 범위를 같은 눈금의 막대로
dash.draw('top-rows', (el) => {
  const d = dash.data('eci');
  el.replaceChildren();
  if (d.status !== 'ok' || !d.data.length) { failRow(el, d.status, 4); return; }
  const rows = d.data.map(parseEci).sort((p, q) => q.eci - p.eci).slice(0, 10);
  const lead = rows[0];
  const lo = d3.min(rows, (r) => r.ci_low ?? r.eci), hi = d3.max(rows, (r) => r.ci_high ?? r.eci);
  const made = rows.map((r, i) => {
    const tr = document.createElement('tr');
    tr.setAttribute('data-key', keyEnc(r.model));
    if (i === 0) tr.className = 'is-lead';
    cell(tr, String(i + 1), 'num ait-rk-n');
    const mc = cell(tr, null, 'ait-rk-model');
    mc.appendChild(make('span', r.model, 'ait-rk-name'));
    const sub = make('span', r.org, 'ait-rk-sub');
    if (r.weights === 'open') sub.appendChild(make('span', '공개 모델', 'ait-badge'));
    mc.appendChild(sub);
    cell(tr, fmt1(r.eci), 'num ait-rk-score');
    const rc = cell(tr, null, 'ait-rk-range');
    el.appendChild(tr);
    return { r, rc, i };
  });
  // 막대 칸의 폭은 표가 그려진 뒤에 잰다
  const w = Math.max(90, made[0].rc.clientWidth || 160), h = 20, pad = 8;
  const x = d3.scaleLinear().domain([lo - 0.3, hi + 0.3]).range([pad, w - pad]);
  made.forEach(({ r, rc, i }) => {
    const svg = d3.select(rc).append('svg').attr('viewBox', `0 0 ${w} ${h}`).attr('height', h)
      .attr('role', 'img').attr('aria-label', r.ci_low == null ? `${r.model}: 기준 모델, 오차 범위 없음` : `${r.model}: 오차 범위 ${fmt1(r.ci_low)}~${fmt1(r.ci_high)}점`);
    if (lead.ci_low != null) svg.append('rect').attr('x', x(lead.ci_low)).attr('width', x(lead.ci_high) - x(lead.ci_low)).attr('y', 0).attr('height', h)
      .style('fill', 'var(--ait-accent)').attr('fill-opacity', 0.13);
    if (r.ci_low != null) svg.append('line').attr('x1', x(r.ci_low)).attr('x2', x(r.ci_high)).attr('y1', h / 2).attr('y2', h / 2)
      .style('stroke', i === 0 ? 'var(--ait-accent)' : 'var(--color-fg-muted)').attr('stroke-width', 2).attr('stroke-linecap', 'round');
    svg.append('circle').attr('cx', x(r.eci)).attr('cy', h / 2).attr('r', 5.5)
      .style('fill', i === 0 ? 'var(--ait-accent)' : r.weights === 'open' ? 'var(--ait-open)' : 'var(--color-fg)')
      .style('stroke', 'var(--color-panel)').attr('stroke-width', 1.5);
    rc.appendChild(make('small', r.ci_low == null ? '기준 모델' : `${fmt1(r.ci_low)}~${fmt1(r.ci_high)}`));
  });
});

// 종합 점수: 최고 기록을 세운 모델 표
dash.draw('eci-rows', (el) => {
  const src = dash.data('eci'), fr = dash.data('eci_frontier');
  el.replaceChildren();
  if (src.status !== 'ok' || fr.status !== 'ok') { failRow(el, src.status === 'ok' ? fr.status : src.status, 5); return; }
  const byModel = new Map(src.data.map((r) => [r.model, parseEci(r)]));
  [...fr.data].reverse().forEach((f) => {
    const r = byModel.get(f.model) || parseEci(f);
    const tr = document.createElement('tr');
    cell(tr, r.model);
    cell(tr, r.org);
    cell(tr, r.date.replaceAll('-', '.'));
    cell(tr, fmt1(r.eci), 'num');
    cell(tr, r.ci_low == null ? '기준 모델' : `${fmt1(r.ci_low)}~${fmt1(r.ci_high)}`, 'num');
    el.appendChild(tr);
  });
});

dash.draw('metr-rows', (el) => {
  const d = dash.data('metr');
  el.replaceChildren();
  if (d.status !== 'ok') { failRow(el, d.status, 5); return; }
  const f2 = d3.format(',.2~f');
  [...d.data].sort((p, q) => (p.released < q.released ? -1 : 1)).forEach((r) => {
    const tr = document.createElement('tr');
    cell(tr, r.model);
    cell(tr, r.released.replaceAll('-', '.'));
    cell(tr, f2(+r.horizon_min), 'num');
    cell(tr, f2(+r.low95_min), 'num');
    cell(tr, f2(+r.high95_min), 'num');
    el.appendChild(tr);
  });
});

// ---------- 뉴스 ----------
// 단위가 붙은 숫자(17.5%, 1,083개, 172.35점...)만 주황으로 강조한다. 모델 이름 속 숫자(GPT-6.3)는 건드리지 않는다.
const NUM_RE = /(?<![\w.\-])\d[\d,]*(?:\.\d+)?(?:%p|%|점|배|개월|개|편|시간|달러|분|명)/g;
const MARK_RE = new RegExp(`${NUM_RE.source}|\\(추측\\)|추측:`, 'g');
const richText = (s) => {
  const frag = document.createDocumentFragment();
  s = String(s);
  let last = 0;
  for (const m of s.matchAll(MARK_RE)) {
    if (m.index > last) frag.appendChild(document.createTextNode(s.slice(last, m.index)));
    if (m[0].includes('추측')) frag.appendChild(make('span', m[0].replace(/[()]/g, ''), 'ait-pen'));
    else frag.appendChild(make('b', m[0], 'ait-num'));
    last = m.index + m[0].length;
  }
  if (last < s.length) frag.appendChild(document.createTextNode(s.slice(last)));
  return frag;
};
const newsItems = (d) => [...d.data].sort((p, q) => (p.date < q.date ? 1 : p.date > q.date ? -1 : 0)); // 같은 날짜는 data.js 순서(앞이 최신)
const lines = (body) => String(body || '').split('\n').map((s) => s.trim()).filter(Boolean);
const isFresh = (iso) => daysSince(iso) <= 3;
const dateChip = (r, first) => {
  const p = make('p', null, 'ait-log-date');
  p.appendChild(make('span', fmtDate(r.date)));
  if (first && isFresh(r.date)) p.appendChild(make('span', 'new!', 'ait-new'));
  return p;
};
dash.draw('log', (el) => {
  const d = dash.data('updates');
  if (d.status !== 'ok') { failMessage(el, d.status); return; }
  el.classList.remove('dash-skeleton');
  const list = (title, body, cls) => {
    const items = lines(body);
    const box = make('div', null, cls);
    if (!items.length) return null;
    box.appendChild(make('h4', title));
    const ul = make('ul');
    items.forEach((s) => { const li = make('li'); li.appendChild(richText(s)); ul.appendChild(li); });
    box.appendChild(ul);
    return box;
  };
  const items = newsItems(d);
  if (!items.length) { el.replaceChildren(make('p', '아직 기록이 없어요. 새 발표가 나오면 여기에 추가해요.', 'ait-msg')); return; }
  el.replaceChildren(...items.map((r, i) => {
    const art = make('article', null, 'ait-log-item' + (i === 0 ? ' is-latest' : ''));
    art.appendChild(dateChip(r, i === 0));
    const body = make('div', null, 'ait-log-body');
    body.appendChild(make('h3', r.title));
    const facts = list('확인된 사실', r.facts, 'ait-log-facts');
    if (facts) body.appendChild(facts);
    const read = list('해석', r.interpretation, 'ait-log-read');
    if (read) body.appendChild(read);
    const links = lines(r.links);
    if (links.length) {
      const p = make('p', null, 'ait-log-links');
      p.appendChild(make('span', '출처', 'ait-log-links-h'));
      links.forEach((s) => {
        const [label, url] = s.split('|');
        // "기관 · 제목" 은 기관 이름을 굵게
        const [org, ...rest] = label.trim().split(' · ');
        const node = url && /^https?:\/\//.test(url.trim()) ? make('a') : make('span', null, 'ait-log-src');
        if (node.tagName === 'A') { node.href = url.trim(); node.target = '_blank'; node.rel = 'noopener'; }
        if (rest.length) node.append(make('b', org), document.createTextNode(' ' + rest.join(' '))); else node.textContent = url ? org : s;
        p.appendChild(node);
      });
      body.appendChild(p);
    }
    // 웹사이트판에서는 소식마다 따로 열리는 페이지로 가는 링크를 단다
    const perma = window.AIT_WEB && window.AIT_WEB.news && window.AIT_WEB.news[r.title];
    if (perma) { const a = make('a', '이 소식만 따로 보기', 'ait-log-perma'); a.href = perma; body.appendChild(a); }
    art.appendChild(body);
    return art;
  }));
});

// 홈: 가장 최근 소식 한 장
dash.draw('latest', (el) => {
  const d = dash.data('updates');
  if (d.status !== 'ok' || !d.data.length) { el.hidden = true; return; }
  const items = newsItems(d), r = items[0];
  const top = make('div', null, 'ait-latest-top');
  top.appendChild(make('span', '최신 소식', 'ait-latest-k'));
  top.appendChild(dateChip(r, true));
  const first = lines(r.facts)[0] || '';
  const p = make('p', null, 'ait-latest-p'); p.appendChild(richText(first));
  const more = make('button', `소식 ${items.length}개 모두 보기`, 'ait-latest-more');
  more.type = 'button'; more.setAttribute('data-goto', 'news-view');
  el.replaceChildren(top, make('h2', r.title, 'ait-latest-h'), p, more);
  // 새 소식이 있으면 탭에 점 표시
  const dot = document.querySelector('.ait-tab-dot');
  if (dot) dot.classList.toggle('is-on', isFresh(r.date));
});

// ---------- 직업 찾기 ----------
// 대화가 이보다 적은 직업(전체 대화 중 비율, %)은 맡기기/같이 하기 비율을 보여 주지 않는다.
const JOB_MIN_SHARE = 0.05;
let jobPick = '소프트웨어 개발자', jobFilter = '';
const jobMatch = (j, q) => !q || j.ko.replace(/\s/g, '').includes(q.replace(/\s/g, '')) || j.en.toLowerCase().includes(q.toLowerCase()) || j.group.includes(q);
dash.draw('job-chips', (el) => {
  const d = dash.data('jobs');
  if (d.status !== 'ok') { failMessage(el, d.status); return; }
  const dl = document.getElementById('job-list');
  if (dl && !dl.childElementCount) d.data.forEach((j) => { const o = document.createElement('option'); o.value = j.ko; dl.appendChild(o); });
  const groups = [];
  d.data.forEach((j) => { if (!jobMatch(j, jobFilter)) return; let g = groups.find((x) => x.name === j.group); if (!g) groups.push(g = { name: j.group, jobs: [] }); g.jobs.push(j); });
  if (!groups.length) { el.replaceChildren(make('p', `"${jobFilter}"에 맞는 직업이 아직 없어요. 비슷한 말로 찾아보세요.`, 'ait-msg')); return; }
  el.replaceChildren(...groups.map((g) => {
    const box = make('div', null, 'ait-job-group');
    box.appendChild(make('p', g.name, 'ait-job-gname'));
    const row = make('div', null, 'ait-chips');
    g.jobs.forEach((j) => {
      const b = make('button', j.ko, 'ait-chip ait-job-chip');
      b.type = 'button'; b.setAttribute('data-job', j.ko); b.setAttribute('aria-pressed', j.ko === jobPick ? 'true' : 'false');
      row.appendChild(b);
    });
    box.appendChild(row);
    return box;
  }));
});
dash.draw('job-card', (el) => {
  const d = dash.data('jobs');
  if (d.status !== 'ok') { failMessage(el, d.status); return; }
  const j = d.data.find((x) => x.ko === jobPick) || d.data[0];
  const top = make('div', null, 'ait-job-top');
  top.appendChild(make('span', j.group, 'ait-job-tag'));
  top.appendChild(make('h3', j.ko, 'ait-job-name'));
  top.appendChild(make('p', `가장 가까운 미국 직업: ${j.en}`, 'ait-job-en'));
  const stats = make('div', null, 'ait-job-stats');
  // 1) AI가 실제로 쓰이는 일
  const s1 = make('div', null, 'ait-job-stat');
  s1.appendChild(make('p', 'AI가 실제로 쓰이는 일', 'ait-job-k'));
  if (j.exposure == null) {
    s1.appendChild(make('p', '자료 없음', 'ait-job-v is-none'));
  } else {
    const pct = Math.round(j.exposure * 100);
    const v = make('p', null, 'ait-job-v'); v.appendChild(make('b', String(pct))); v.appendChild(make('span', '%')); s1.appendChild(v);
    const bar = make('div', null, 'ait-job-bar'); const fill = make('i'); fill.style.width = Math.max(pct, 1) + '%'; bar.appendChild(fill); s1.appendChild(bar);
    s1.appendChild(make('p', pct < 5 ? '아직 AI가 거의 안 닿는 일이 대부분이에요.' : pct < 25 ? '일부 일에만 AI가 쓰이고 있어요.' : pct < 50 ? '꽤 많은 일에 AI가 쓰이고 있어요.' : '절반 넘는 일에 AI가 쓰이고 있어요.', 'ait-job-note'));
  }
  stats.appendChild(s1);
  // 2) 맡기기 vs 같이 하기
  const s2 = make('div', null, 'ait-job-stat');
  s2.appendChild(make('p', 'AI한테 쓸 때', 'ait-job-k'));
  if (j.share == null || j.share < JOB_MIN_SHARE || j.aug == null) {
    s2.appendChild(make('p', '대화가 적어요', 'ait-job-v is-none'));
    s2.appendChild(make('p', '이 직업 일과 관련된 대화가 아직 적어서, 맡기기와 같이 하기 비율은 믿고 보기 어려워 빼 뒀어요.', 'ait-job-note'));
  } else {
    const aug = Math.round(j.aug), auto = 100 - aug;
    const split = make('div', null, 'ait-job-split');
    const a = make('i', null, 'is-aug'); a.style.width = aug + '%';
    const b = make('i', null, 'is-auto'); b.style.width = auto + '%';
    split.append(a, b);
    const legend = make('div', null, 'ait-job-legend');
    const l1 = make('span', null, 'is-aug'); l1.append(make('b', `${aug}%`), document.createTextNode(' 같이 하기'));
    const l2 = make('span', null, 'is-auto'); l2.append(make('b', `${auto}%`), document.createTextNode(' 맡기기'));
    legend.append(l1, l2);
    s2.append(split, legend);
    const verdict = make('p', null, 'ait-job-note');
    verdict.appendChild(richText(aug >= 60 ? '같이 하는 쪽이 훨씬 많아요. 사람이 방향을 잡고 AI가 돕는 모습이에요.'
      : aug >= 50 ? '같이 하는 쪽이 조금 더 많아요.'
      : auto >= 60 ? '통째로 맡기는 쪽이 더 많아요. 그만큼 사람이 결과를 확인하는 일이 중요해져요(추측).'
      : '맡기기와 같이 하기가 비슷해요.'));
    s2.appendChild(verdict);
  }
  stats.appendChild(s2);
  const src = make('p', '출처: Anthropic 「Labor market impacts of AI」(2026.3.5), Anthropic Economic Index 2026년 5월 자료(2026.6.26 공개). 미국 기준이에요.', 'ait-job-src');
  const parts = [top, stats, src];
  const page = window.AIT_WEB && window.AIT_WEB.jobs && window.AIT_WEB.jobs[j.ko];
  if (page) { const a = make('a', `${j.ko} 자세히 보기: 다른 직업과 비교, AI로 대체될지`, 'ait-job-more'); a.href = page; parts.push(a); }
  el.replaceChildren(...parts);
});
document.addEventListener('click', (ev) => {
  const b = ev.target.closest && ev.target.closest('[data-job]');
  if (!b) return;
  jobPick = b.getAttribute('data-job');
  dash.draw('job-chips'); dash.draw('job-card');
  const card = document.getElementById('job-card');
  if (card && card.getBoundingClientRect().top > window.innerHeight * 0.6) card.scrollIntoView({ block: 'start', behavior: 'smooth' });
});
document.addEventListener('input', (ev) => {
  if (!ev.target || ev.target.id !== 'job-q') return;
  jobFilter = ev.target.value.trim();
  const d = dash.data('jobs');
  if (d.status === 'ok') {
    const exact = d.data.find((j) => j.ko === jobFilter);
    if (exact) { jobPick = exact.ko; dash.draw('job-card'); }
  }
  dash.draw('job-chips');
});
document.addEventListener('keydown', (ev) => {
  if (!ev.target || ev.target.id !== 'job-q' || ev.key !== 'Enter') return;
  ev.preventDefault();
  const d = dash.data('jobs');
  const hit = d.status === 'ok' && d.data.find((j) => jobMatch(j, ev.target.value.trim()));
  if (hit) { jobPick = hit.ko; dash.draw('job-chips'); dash.draw('job-card'); }
});

// ---------- 맡겨 보기 ----------
const TRY_TICKS = [[1, '1분'], [10, '10분'], [60, '1시간'], [480, '하루'], [2400, '1주'], [9600, '1달'], [120000, '1년'], [1200000, '10년']];
const MAX_TRY_MIN = 100000 * 60;
dash.draw('try-result', (el) => {
  const src = dash.data('metr'), sm = dash.data('metr_summary');
  if (src.status !== 'ok' || sm.status !== 'ok' || !src.data.length || !Array.isArray(sm.data) || !sm.data.length) {
    failMessage(el, src.status === 'error' || sm.status === 'error' ? 'error' : src.status);
    return;
  }
  const s = sm.data[0];
  const amountEl = document.getElementById('try-amount'), unitEl = document.getElementById('try-unit');
  const amount = amountEl ? parseFloat(amountEl.value) : NaN;
  const unit = unitEl ? +unitEl.value || 60 : 60;
  el.replaceChildren();
  if (!Number.isFinite(amount) || amount <= 0) { el.appendChild(make('p', '0보다 큰 숫자를 넣으면 결과가 나와요.', 'ait-msg')); return; }
  const mins = amount * unit;
  if (mins > MAX_TRY_MIN) { el.appendChild(make('p', '너무 긴 시간이에요. 10만 시간 이하로 넣어 주세요.', 'ait-msg')); return; }
  const rows = src.data.map(parseMetr);
  const front = rows.filter((r) => r.frontier).sort((p, q) => (p.released < q.released ? -1 : 1));
  const top = rows.reduce((p, q) => (q.horizon_min > p.horizon_min ? q : p));
  const lines = make('ul', null, 'ait-try-lines');
  const line = (txt, guess) => { const li = make('li'); if (guess) li.appendChild(make('span', '추측:', 'ait-guess')); li.appendChild(document.createTextNode(txt)); lines.appendChild(li); };
  let verdict;
  if (mins <= top.horizon_min) {
    verdict = '지금 가장 앞선 AI가 절반쯤 해내는 길이 안에 있어요.';
    const firstReach = front.find((r) => r.horizon_min >= mins);
    if (firstReach && firstReach === front[0]) line(`METR이 처음 잰 ${fmtMonth(front[0].released.slice(0, 7))}의 ${front[0].model}도 이미 이 길이의 일을 절반쯤 해냈어요.`);
    else if (firstReach) line(`${fmtMonth(firstReach.released.slice(0, 7))}에 나온 ${firstReach.model}부터 이 길이의 일을 절반쯤 해내기 시작했어요.`);
    line(`가장 긴 기록은 ${top.model}의 사람 기준 ${fmtDur(top.horizon_min)}이에요. 이보다 짧은 일일수록 성공할 가능성이 높아져요.`);
  } else if (mins > LIMIT_MIN) {
    verdict = '이 길이는 METR이 잰 범위 밖이라, AI가 언제쯤 해낼지 계산하지 않아요.';
    const ratio = mins / top.horizon_min;
    line(`측정된 가장 긴 기록(${top.model}, 사람 기준 ${fmtDur(top.horizon_min)})의 약 ${ratio < 10 ? fmt1(ratio) : fmtInt(Math.round(ratio))}배 길이예요.`);
    line(`METR 과제 가운데 가장 긴 것이 사람 기준 ${fmtInt(LIMIT_MIN / 60)}시간이에요. 이보다 긴 일은 지금 추세선을 그 너머까지 늘여야만 날짜가 나와서, 믿을 만한 계산이 아니에요.`);
  } else {
    verdict = '아직 이 길이의 일을 절반쯤 해내는 AI는 측정되지 않았어요.';
    const ratio = mins / top.horizon_min;
    const ratioText = ratio < 1.1 ? '보다 조금 긴 일이에요.' : `의 약 ${ratio < 10 ? fmt1(ratio) : fmtInt(Math.round(ratio))}배 길이예요.`;
    line(`측정된 가장 긴 기록(${top.model}, 사람 기준 ${fmtDur(top.horizon_min)})${ratioText}`);
    const reach = fromYear((Math.log2(mins) - s.fit_a) / s.fit_b);
    if (+reach > Date.now()) line(`지금 추세(약 ${fmt1(s.doubling_months)}개월마다 두 배)가 이어진다면 ${fmtMonth(reach.toISOString().slice(0, 7))}쯤 이 길이에 닿아요. 일자리가 그때 사라진다는 뜻은 아니에요(아래 설명 참고).`, true);
    else line('지금 추세대로라면 이미 이 길이에 닿았을 시기예요. 아직 측정되지 않은 최신 모델이 해낼 수도 있어요.', true);
  }
  el.appendChild(make('p', verdict, 'ait-try-verdict'));
  // 한 줄 눈금: 1분부터 1년(또는 넣은 값)까지, 한 칸마다 몇 배씩 커짐
  const box = make('div', null, 'ait-try-track');
  el.appendChild(box);
  const W = Math.max(280, box.clientWidth || el.clientWidth), H = 112;
  const dMax = Math.max(120000, mins * 2);
  const x = d3.scaleLog().domain([1, dMax]).range([8, W - 8]).clamp(true);
  const svg = d3.select(box).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('height', H)
    .attr('role', 'img').attr('aria-label', `넣은 일 ${fmtDur(mins)}, 가장 긴 기록 ${fmtDur(top.horizon_min)}`);
  const lineY = 58;
  svg.append('rect').attr('x', x(1)).attr('width', x(top.horizon_min) - x(1)).attr('y', lineY - 12).attr('height', 24).attr('rx', 12)
    .style('fill', 'var(--ait-accent)').attr('fill-opacity', 0.13);
  svg.append('line').attr('x1', x(1)).attr('x2', x(dMax)).attr('y1', lineY).attr('y2', lineY).style('stroke', 'var(--cds-chart-axis)');
  // 눈금 이름: 겹치면 건너뜀
  let lastRight = -Infinity;
  TRY_TICKS.filter(([v]) => v <= dMax).forEach(([v, label]) => {
    svg.append('line').attr('x1', x(v)).attr('x2', x(v)).attr('y1', lineY + 14).attr('y2', lineY + 19).style('stroke', 'var(--cds-chart-axis)');
    const t = svg.append('text').attr('x', x(v)).attr('y', lineY + 34).attr('text-anchor', 'middle').text(label);
    const b = t.node().getBBox();
    if (b.x < lastRight + 10 || b.x < 0 || b.x + b.width > W) t.remove(); else lastRight = b.x + b.width;
  });
  const pts = front.map((r, i) => ({ row: r, px: x(r.horizon_min), py: lineY, i }));
  svg.append('g').selectAll('circle').data(pts).join('circle')
    .attr('cx', (p) => p.px).attr('cy', lineY).attr('r', (p) => (p.row === top ? 6 : 4.5))
    .style('fill', 'var(--ait-accent)').attr('fill-opacity', (p) => 0.35 + 0.65 * (p.i / Math.max(1, pts.length - 1)))
    .style('stroke', 'var(--color-panel)').attr('stroke-width', 1.5);
  // 넣은 일의 위치
  const mx = x(mins);
  svg.append('line').attr('x1', mx).attr('x2', mx).attr('y1', 22).attr('y2', lineY + 12).style('stroke', 'var(--color-fg)').attr('stroke-width', 2);
  const lbl = svg.append('text').attr('class', 'ait-lbl').attr('y', 14).text(`넣은 일: ${fmtDur(mins)}`);
  const lw = lbl.node().getComputedTextLength() || 80;
  lbl.attr('x', Math.max(0, Math.min(W - lw, mx - lw / 2)));
  hoverLayer(svg, box, { left: 0, right: 0, top: 0, bottom: 0 }, W, H, pts, 18, (r) => [
    [r.model, 'ait-tip-h'], [fmtDate(r.released), 'ait-tip-m'], [`사람이 ${fmtDur(r.horizon_min)} 걸리는 일을 절반쯤 성공`],
  ]);
  const legend = make('ul', null, 'ait-legend');
  [['ait-sw-band', '지금 가장 앞선 AI가 절반쯤 해내는 길이'], ['ait-sw', 'METR이 잰 모델(오른쪽일수록 최근)'], ['ait-sw-mark', '넣은 일']].forEach(([cls, t]) => {
    const li = make('li'); const sw = make('span', null, cls);
    if (cls === 'ait-sw') sw.style.background = 'var(--ait-accent)';
    li.append(sw, t); legend.appendChild(li);
  });
  el.appendChild(legend);
  el.appendChild(lines);
});

// ---------- 홈: 블록 탑 ----------
// 블록 1개 = 사람이 하루(8시간) 걸리는 일. 캐릭터 크기는 늘 같고, 값은 탑의 높이로만 보여 준다.
// 가장 긴 기록이 블록 6개를 넘으면 단위를 1주(40시간), 그다음 1달(160시간)로 바꾼다.
const TOWER_UNITS = [
  { min: 480, name: '하루', hours: '8시간', block: '일', max: 6 },
  { min: 2400, name: '1주', hours: '40시간', block: '주', max: 6 },
  { min: 9600, name: '한 달', hours: '160시간', block: '달', max: Infinity },
];
const AI_SVG = '<svg width="52" height="62" viewBox="0 0 52 62" aria-hidden="true"><line x1="26" y1="2" x2="26" y2="12" style="stroke:var(--pen)" stroke-width="2.5" stroke-linecap="round"/><circle cx="26" cy="4" r="4" style="fill:var(--pen)"/><rect x="3" y="12" width="46" height="50" rx="10" style="fill:var(--pen)"/><rect x="11" y="22" width="30" height="18" rx="6" style="fill:var(--sheet)"/><circle cx="20" cy="31" r="3" style="fill:var(--ink)"/><circle cx="32" cy="31" r="3" style="fill:var(--ink)"/></svg>';
const HUMAN_SVG = '<svg width="44" height="58" viewBox="0 0 44 58" aria-hidden="true"><circle cx="22" cy="13" r="11" style="fill:var(--shade)"/><path d="M4 58 C4 36 12 28 22 28 C32 28 40 36 40 58 Z" style="fill:var(--shade)"/><circle cx="18" cy="12" r="1.8" style="fill:var(--ink)"/><circle cx="26" cy="12" r="1.8" style="fill:var(--ink)"/></svg>';
const GHOST_SVG = '<svg width="44" height="53" viewBox="0 0 52 62" aria-hidden="true"><line x1="26" y1="2" x2="26" y2="12" style="stroke:var(--pencil)" stroke-width="2.5" stroke-dasharray="3 3"/><rect x="3" y="12" width="46" height="50" rx="10" fill="none" style="stroke:var(--pencil)" stroke-width="2.5" stroke-dasharray="5 4"/><text x="26" y="44" text-anchor="middle" font-size="20" font-weight="700" style="fill:var(--pencil)">?</text></svg>';
const fmtRatio = (v) => (v >= 1 ? fmt1(v) : v >= 0.1 ? d3.format('.2f')(v) : d3.format('.1~g')(v));
let TOWER_STATE = null; // 이미지 카드가 지금 화면의 블록 탑을 그대로 쓰도록
const REDUCE = matchMedia('(prefers-reduced-motion: reduce)');
const TW_ANIM = { built: false, full: -1, idx: -1, aiTop: null }; // 직전 모습을 기억해 바뀐 만큼만 움직인다
// 숫자를 0(또는 from)에서 최종값까지 올린다. 끝나면 원래 글자를 그대로 되돌린다.
function countUp(el, { from = 0, dur = 900 } = {}) {
  const text = el.textContent;
  const all = [...text.matchAll(/-?[\d,]*\.?\d+/g)], m = all[all.length - 1]; // 마지막 숫자(예: '1주 … 약 0.38배'의 0.38)
  if (REDUCE.matches || !m) return;
  const to = Number(m[0].replace(/,/g, '')), dec = (m[0].split('.')[1] || '').length;
  const t0 = performance.now(), ease = (t) => 1 - (1 - t) ** 3;
  const step = (now) => {
    if (el.textContent !== text && el.dataset.counting !== '1') return; // 그사이 다시 그려졌으면 손 떼기
    const t = Math.min((now - t0) / dur, 1);
    el.dataset.counting = t < 1 ? '1' : '';
    el.textContent = t < 1 ? text.replace(m[0], (from + (to - from) * ease(t)).toFixed(dec)) : text;
    if (t < 1) requestAnimationFrame(step);
  };
  // 올라가는 중간 숫자를 화면 읽기 프로그램이 읽지 않도록, 최종 문장을 이름으로 붙여 둔다
  const holder = el.closest('h1, h2, h3, p') || el;
  holder.setAttribute('aria-label', holder.textContent);
  setTimeout(() => holder.removeAttribute('aria-label'), dur + 100);
  el.dataset.counting = '1';
  requestAnimationFrame(step);
}
dash.draw('tower', (el) => {
  const src = dash.data('metr'), eci = dash.data('eci');
  const stage = el.querySelector('[data-tw="stage"]');
  if (src.status !== 'ok' || !src.data.length) { failMessage(stage, src.status); return; }
  const front = src.data.map(parseMetr).filter((r) => r.frontier).sort((p, q) => (p.released < q.released ? -1 : 1));
  if (!front.length) { failMessage(stage, 'error'); return; }
  const slider = el.querySelector('#tower-when');
  const last = front.length - 1;
  if (slider.max !== String(last)) { slider.max = String(last); slider.value = String(last); }
  const idx = Math.max(0, Math.min(last, Math.round(+slider.value)));
  const r = front[idx];
  const maxMin = d3.max(front, (x) => x.horizon_min);
  const unit = TOWER_UNITS.find((u) => maxMin / u.min <= u.max) || TOWER_UNITS[TOWER_UNITS.length - 1];
  const n = r.horizon_min / unit.min, lo = r.low95_min / unit.min, hi = r.high95_min / unit.min;
  const BH = 44, TOP = 330, CAP = TOP / BH;
  const latest = idx === last;
  const when = fmtMonth(r.released.slice(0, 7));
  // 아직 METR이 재지 않았지만, 측정된 가장 앞선 모델보다 종합 점수가 높거나 같은 새 모델
  const lastMeasured = d3.max(src.data, (x) => x.released);
  const topEci = eci.status === 'ok' ? eci.data.find((x) => x.model === r.model) : null;
  const waiting = latest && eci.status === 'ok' && topEci
    ? eci.data.filter((x) => x.date > lastMeasured && +x.eci >= +topEci.eci).sort((p, q) => q.eci - p.eci)
    : [];

  el.querySelector('[data-tw="kicker"]').textContent = latest ? `METR이 잰 AI 중 가장 앞선 모델: ${r.model}` : `${when}, 당시 가장 앞선 AI: ${r.model}`;
  const head = el.querySelector('[data-tw="head"]');
  head.replaceChildren('사람이 ', make('em', `${unit.name} 걸리는 일의 약 ${fmtRatio(n)}배`), ' 길이를 절반쯤 해내요');
  el.querySelector('[data-tw="start"]').textContent = fmtMonth(front[0].released.slice(0, 7));
  el.querySelector('[data-tw="end"]').textContent = fmtMonth(front[last].released.slice(0, 7));
  TOWER_STATE = { r, n, lo, hi, unit, when, latest, waiting: waiting.length };
  const note = `블록 1개 = 사람이 ${unit.name}(${unit.hours}) 걸리는 일이에요. AI가 이 길이의 일을 절반쯤(50%) 성공한다는 뜻이고, 사람보다 몇 배 똑똑하다는 뜻은 아니에요. 점선은 오차 범위라 실제로는 더 짧거나 훨씬 길 수 있어요.`
    + (waiting.length ? ` 물음표는 종합 점수가 더 높은데 아직 METR이 재지 않은 새 모델 ${waiting.length}개(${waiting.length <= 4 ? waiting.map((w) => w.model).join(', ') : waiting[0].model + ' 등'})예요.` : '');
  el.querySelector('[data-tw="note"]').textContent = note;
  slider.setAttribute('aria-valuetext', `${when} ${r.model}: 사람 기준 ${fmtDur(r.horizon_min)}, ${unit.name} 블록 약 ${fmtRatio(n)}개`);

  stage.classList.remove('dash-skeleton');
  stage.setAttribute('aria-label', `사람 ${unit.name}(${unit.hours}) 블록 1개와, ${r.model}의 블록 약 ${fmtRatio(n)}개(사람 기준 ${fmtDur(r.horizon_min)})를 쌓아 비교한 그림. 오차 범위 ${fmtDur(r.low95_min)}~${fmtDur(r.high95_min)}.`);
  const parts = [make('div', null, 'ait-tw-ground')];
  // 사람: 블록 1개 위
  const human = make('div', null, 'ait-tw-col');
  human.style.cssText = 'left: 0; width: 64px;';
  const hb = make('div', unit.name, 'ait-tw-block');
  hb.style.cssText = `height: ${BH}px; background: var(--cds-chart-muted); color: var(--color-fg);`;
  human.append(hb);
  human.insertAdjacentHTML('beforeend', HUMAN_SVG);
  parts.push(human);
  // AI: 블록 탑 위
  const ai = make('div', null, 'ait-tw-col');
  ai.style.cssText = 'left: 92px; width: 84px;';
  const full = Math.floor(n), frac = n - full;
  for (let i = 0; i < full; i++) {
    const b = make('div', `${i + 1}${unit.block}`, 'ait-tw-block');
    b.style.cssText = `height: ${BH}px; background: var(--pen); color: var(--sheet);${i ? ` border-top: 3px solid var(--color-panel);` : ''}`;
    ai.append(b);
  }
  if (frac > 0.001 || full === 0) {
    const h = Math.max(2, frac * BH);
    const b = make('div', null, 'ait-tw-block');
    b.style.cssText = `height: ${full ? h + 3 : h}px; background: var(--pen);${full ? ' border-top: 3px solid var(--color-panel);' : ''}`;
    ai.append(b);
  }
  ai.insertAdjacentHTML('beforeend', AI_SVG);
  const glow = make('div', null, 'ait-tw-glow');
  glow.style.left = '134px';
  parts.push(glow, ai);
  // 오차 범위: 점선. 위로 넘치면 화살표
  const loPx = lo * BH, hiPx = Math.min(hi, CAP) * BH;
  const range = make('div', null, 'ait-tw-range');
  range.style.cssText = `left: 186px; bottom: ${48 + loPx}px; height: ${Math.max(2, hiPx - loPx)}px;`;
  parts.push(range);
  if (hi > CAP) {
    const arrow = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    arrow.setAttribute('width', '14'); arrow.setAttribute('height', '10'); arrow.setAttribute('viewBox', '0 0 14 10'); arrow.setAttribute('aria-hidden', 'true');
    arrow.style.cssText = `position: absolute; left: 180px; top: ${340 - 48 - TOP - 10 + 48}px;`;
    arrow.innerHTML = '<path d="M1 9 L7 2 L13 9" fill="none" style="stroke:var(--pencil)" stroke-width="2"/>';
    parts.push(arrow);
  }
  const rl = make('div', null, 'ait-tw-small');
  rl.append('오차', make('br'), '범위');
  rl.style.cssText += `left: 194px; bottom: ${Math.max(52, 48 + Math.min(hiPx, TOP - 40) - 30)}px;`;
  parts.push(rl);
  // 측정 대기
  if (waiting.length) {
    const g = make('div', null, 'ait-tw-col ait-tw-ghost');
    g.style.cssText = 'right: 0; width: 52px;';
    g.insertAdjacentHTML('beforeend', GHOST_SVG);
    parts.push(g);
  }
  // 바닥 아래 이름표
  const l1 = make('div', null, 'ait-tw-lbl');
  l1.style.cssText = 'left: -8px; width: 80px; color: var(--color-fg-muted);';
  l1.append('사람', make('br'), `${unit.name} ${unit.hours}`);
  const l2 = make('div', null, 'ait-tw-lbl');
  l2.style.cssText = 'left: 64px; width: 140px;';
  l2.append(make('b', r.model.replace(/^Claude /, '')), make('span', fmtDur(r.horizon_min).replace(/^/, '약 ')));
  parts.push(l1, l2);
  if (waiting.length) {
    const l3 = make('div', null, 'ait-tw-lbl');
    l3.style.cssText = 'right: -6px; width: 64px; color: var(--color-fg-muted);';
    l3.append('측정 대기', make('br'), `${waiting.length}개`);
    parts.push(l3);
  }
  // ----- 움직임 -----
  const oldSvg = stage.querySelector('.ait-tw-ai svg');
  const oldTop = oldSvg ? oldSvg.getBoundingClientRect().top : null;
  ai.classList.add('ait-tw-ai');
  const blocks = [...ai.querySelectorAll('.ait-tw-block')];
  blocks.forEach((b, i) => b.style.setProperty('--i', String(i)));
  stage.replaceChildren(...parts);
  const visible = stage.getBoundingClientRect().height > 0;
  if (!REDUCE.matches && visible) {
    const svg = ai.querySelector('svg');
    if (!TW_ANIM.built) {
      // 처음: 블록을 아래부터 차례로 쌓고, 캐릭터와 이름표는 그 뒤에
      TW_ANIM.built = true;
      const base = 320, after = base + blocks.length * 70 + 380;
      stage.style.setProperty('--base', `${base}ms`);
      stage.style.setProperty('--after', `${after}ms`);
      stage.classList.add('tw-build');
      setTimeout(() => stage.classList.remove('tw-build'), after + 1300);
      countUp(head.querySelector('em'), { dur: after });
    } else if (TW_ANIM.idx !== idx) {
      // 슬라이더: 새로 생긴 블록만 떨어지고, 캐릭터는 원래 높이에서 새 높이로 미끄러진다
      blocks.forEach((b, i) => { if (i >= TW_ANIM.full) { b.style.setProperty('--i', String(i - TW_ANIM.full)); b.classList.add('is-new'); } });
      if (svg && oldTop !== null) {
        const dy = oldTop - svg.getBoundingClientRect().top;
        if (Math.abs(dy) > 0.5) {
          svg.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 450, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
        }
      }
      if (latest && svg) setTimeout(() => { svg.classList.add('is-cheer'); glow.classList.add('is-flash'); }, 460);
      // 제목 숫자는 직전 값에서 새 값으로 굴러가고, 위 이름표는 살짝 바뀌는 티를 낸다
      countUp(head.querySelector('em'), { from: TW_ANIM.n, dur: 450 });
      el.querySelector('[data-tw="kicker"]').animate([{ opacity: 0.2, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 300, easing: 'ease-out' });
    }
  }
  TW_ANIM.full = Math.ceil(n - 0.001); TW_ANIM.idx = idx; TW_ANIM.n = n;
});
(() => {
  const s = document.getElementById('tower-when');
  if (s) s.addEventListener('input', () => dash.draw('tower'));
})();

// ---------- 블록 탑 이미지 카드 (채널 캐러셀 규칙: 검정 바탕, 주황 글씨) ----------
// 액자 안에서는 파일 내려받기가 막혀 있어서, 이미지를 화면에 띄우고 길게 눌러(오른쪽 클릭) 저장하게 한다.
const CARD = { bg: '#0B0B0B', orange: '#FF6B1A', white: '#F4F4F4', grey: '#9A9A9A', dim: '#2A2A2A', muted: '#5C5C5C' };
const CARD_FONT = '"Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
const svgImage = (svg) => new Promise((ok, no) => {
  const img = new Image();
  img.onload = () => ok(img); img.onerror = no;
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" '));
});
// 바닥선(gy) 위에 사람 블록 1개, AI 블록 탑, 오차 범위 점선, 측정 대기 물음표를 그린다. k는 확대 배율.
async function drawTowerCard(ctx, st, x0, gy, k, maxH) {
  const [aiImg, huImg, ghImg] = await Promise.all([svgImage(AI_SVG), svgImage(HUMAN_SVG), svgImage(GHOST_SVG)]);
  const cap = st.unit.max === Infinity ? 6.2 : st.unit.max + 0.2;
  const BH = Math.min(44 * k, (maxH - 70 * k) / cap);
  const font = (w, px) => `${w} ${Math.round(px)}px ${CARD_FONT}`;
  // 바닥
  ctx.fillStyle = CARD.muted; ctx.fillRect(x0 - 10 * k, gy, 300 * k, 2 * k);
  // 사람
  const hx = x0, hw = 64 * k;
  ctx.fillStyle = CARD.dim; ctx.fillRect(hx, gy - BH, hw, BH);
  ctx.fillStyle = CARD.white; ctx.font = font(600, 13 * k); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(st.unit.name, hx + hw / 2, gy - BH / 2);
  ctx.drawImage(huImg, hx + hw / 2 - 22 * k, gy - BH - 58 * k, 44 * k, 58 * k);
  // AI 탑
  const ax = x0 + 92 * k, aw = 84 * k, gap = 3 * k;
  const full = Math.floor(st.n), frac = st.n - full;
  let y = gy;
  for (let i = 0; i < full; i++) {
    ctx.fillStyle = CARD.orange; ctx.fillRect(ax, y - BH, aw, BH - (i ? gap : 0));
    ctx.fillStyle = CARD.bg; ctx.font = font(700, 13 * k);
    ctx.fillText(`${i + 1}${st.unit.block}`, ax + aw / 2, y - BH / 2 - (i ? gap / 2 : 0));
    y -= BH;
  }
  if (frac > 0.001 || full === 0) {
    const h = Math.max(2 * k, frac * BH);
    ctx.fillStyle = CARD.orange; ctx.fillRect(ax, y - h, aw, h - (full ? gap : 0) > 0 ? h - (full ? gap : 0) : h);
    y -= h;
  }
  ctx.drawImage(aiImg, ax + aw / 2 - 26 * k, y - 62 * k, 52 * k, 62 * k);
  // 오차 범위
  const top = gy - Math.min(st.hi, cap) * BH, bot = gy - st.lo * BH, rx = x0 + 192 * k;
  ctx.strokeStyle = CARD.grey; ctx.lineWidth = 2 * k; ctx.setLineDash([5 * k, 5 * k]);
  ctx.beginPath(); ctx.moveTo(rx, bot); ctx.lineTo(rx, top); ctx.stroke(); ctx.setLineDash([]);
  ctx.beginPath(); ctx.moveTo(rx - 7 * k, bot); ctx.lineTo(rx + 7 * k, bot); ctx.stroke();
  if (st.hi > cap) { ctx.beginPath(); ctx.moveTo(rx - 7 * k, top + 8 * k); ctx.lineTo(rx, top); ctx.lineTo(rx + 7 * k, top + 8 * k); ctx.stroke(); }
  else { ctx.beginPath(); ctx.moveTo(rx - 7 * k, top); ctx.lineTo(rx + 7 * k, top); ctx.stroke(); }
  ctx.fillStyle = CARD.grey; ctx.font = font(500, 12 * k); ctx.textAlign = 'left';
  ctx.fillText('오차', rx + 10 * k, top + 12 * k); ctx.fillText('범위', rx + 10 * k, top + 28 * k);
  // 측정 대기
  if (st.waiting) {
    ctx.drawImage(ghImg, x0 + 236 * k, gy - 53 * k, 44 * k, 53 * k);
  }
  // 바닥 아래 이름표
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  ctx.fillStyle = CARD.grey; ctx.font = font(500, 13 * k);
  ctx.fillText('사람', hx + hw / 2, gy + 12 * k); ctx.fillText(`${st.unit.name} ${st.unit.hours}`, hx + hw / 2, gy + 30 * k);
  ctx.fillStyle = CARD.white; ctx.font = font(700, 14 * k);
  ctx.fillText(st.r.model.replace(/^Claude /, ''), ax + aw / 2, gy + 12 * k);
  ctx.fillStyle = CARD.orange; ctx.font = font(600, 13 * k);
  ctx.fillText(`약 ${fmtDur(st.r.horizon_min)}`, ax + aw / 2, gy + 30 * k);
  if (st.waiting) {
    ctx.fillStyle = CARD.grey; ctx.font = font(500, 13 * k);
    ctx.fillText('측정 대기', x0 + 258 * k, gy + 12 * k); ctx.fillText(`${st.waiting}개`, x0 + 258 * k, gy + 30 * k);
  }
}
// 1080×1350 세로 카드
async function renderTowerCard(st) {
  await document.fonts.ready;
  const W = 1080, H = 1350, P = 88;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const font = (w, px) => `${w} ${px}px ${CARD_FONT}`;
  ctx.fillStyle = CARD.bg; ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
  ctx.fillStyle = CARD.orange; ctx.font = font(700, 32); ctx.fillText('졸업할 때쯤', P, 128);
  ctx.fillStyle = CARD.grey; ctx.font = font(500, 32);
  ctx.fillText(st.latest ? `METR이 잰 가장 앞선 AI · ${st.r.model}` : `${st.when}, 당시 가장 앞선 AI · ${st.r.model}`, P, 196);
  ctx.font = font(800, 76);
  ctx.fillStyle = CARD.white; ctx.fillText('사람이', P, 310);
  ctx.fillStyle = CARD.orange; ctx.fillText(`${st.unit.name} 걸리는 일의 약 ${fmtRatio(st.n)}배`, P, 404);
  ctx.fillStyle = CARD.white; ctx.fillText('길이를 절반쯤 해내요', P, 498);
  await drawTowerCard(ctx, st, (W - 300 * 2.3) / 2 + 10, 1090, 2.3, 590);
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = CARD.grey; ctx.font = font(500, 28);
  ctx.fillText(`블록 1개 = 사람이 ${st.unit.name}(${st.unit.hours}) 걸리는 일. 성공률 50% 기준이에요.`, P, 1250);
  ctx.fillText('자료: METR · AI 수준 트래커 @by.graduation', P, 1294);
  return cv;
}
// 링크 미리보기용 1200×630 가로 카드
async function renderThumb(st) {
  await document.fonts.ready;
  const W = 1200, H = 630, P = 64;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const font = (w, px) => `${w} ${px}px ${CARD_FONT}`;
  ctx.fillStyle = CARD.bg; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = CARD.orange; ctx.font = font(700, 26); ctx.fillText('졸업할 때쯤 · AI 수준 트래커', P, 92);
  ctx.font = font(800, 54);
  ctx.fillStyle = CARD.white; ctx.fillText('사람이', P, 210);
  ctx.fillStyle = CARD.orange; ctx.fillText(`${st.unit.name} 걸리는 일의`, P, 280); ctx.fillText(`약 ${fmtRatio(st.n)}배`, P, 350);
  ctx.fillStyle = CARD.white; ctx.fillText('길이를 절반쯤', P, 420); ctx.fillText('해내요', P, 490);
  ctx.fillStyle = CARD.grey; ctx.font = font(500, 22); ctx.fillText(`${st.r.model} · 자료: METR`, P, 560);
  await drawTowerCard(ctx, st, 660, 520, 1.6, 470);
  return cv;
}
// 홈 타일 숫자는 처음 보일 때 한 번 올라간다
(() => {
  if (!('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    io.unobserve(e.target);
    if (/\d/.test(e.target.textContent)) countUp(e.target);
  }), { threshold: 0.6 });
  // 그려진 뒤에 관찰을 건다
  setTimeout(() => document.querySelectorAll('[data-draw="open-lag"], #kpi-leader [data-draw="leader-eci"]').forEach((el) => io.observe(el)), 300);
})();
// 첫 화면 제목을 어절로 나눠 차례로 올린다. 원문은 aria-label로 남긴다.
(() => {
  const t = document.querySelector('.ait-title');
  if (!t || REDUCE.matches) return;
  const words = t.textContent.trim().split(/\s+/);
  t.setAttribute('aria-label', t.textContent.trim());
  t.replaceChildren(...words.flatMap((w, i) => {
    const s = make('span', w, 'tw-w'); s.setAttribute('aria-hidden', 'true'); s.style.setProperty('--w', String(i));
    return i ? [' ', s] : [s];
  }));
})();
// 스크롤하면 구역이 차례로 올라온다. 한 번 보이면 끝.
(() => {
  if (REDUCE.matches || !('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    e.target.classList.add('in'); io.unobserve(e.target);
  }), { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
  const groups = ['.ait-tiles > .ait-tile', '.ait-home-actions', '#metrics .ait-panel', '#ranking', '#try > *', '#sources > *', '.ait-log-item', '.ait-terms > *', '.ait-footer'];
  groups.forEach((sel) => document.querySelectorAll(sel).forEach((el, i) => {
    if (el.classList.contains('ait-vh')) return; // 화면 제목은 바로 보이게
    el.classList.add('rv'); el.style.setProperty('--d', `${Math.min(i, 5) * 80}ms`); io.observe(el);
  }));
  // End 키·주소 이동으로 한 번에 건너뛴 구역은 관찰자가 놓치므로, 화면보다 위에 있는 것도 함께 보이게 한다
  let ticking = false;
  const sweep = () => {
    ticking = false;
    const line = innerHeight * 0.94;
    document.querySelectorAll('.rv:not(.in)').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.height && r.top < line) { el.classList.add('in'); io.unobserve(el); }
    });
  };
  const soonSweep = () => { if (!ticking) { ticking = true; requestAnimationFrame(sweep); } };
  addEventListener('scroll', soonSweep, { passive: true });
  addEventListener('hashchange', () => setTimeout(soonSweep, 50));
  document.documentElement.classList.add('js-rv');
})();
window.__aitThumb = async () => (TOWER_STATE ? (await renderThumb(TOWER_STATE)).toDataURL('image/png') : null);
(() => {
  const btn = document.getElementById('tower-shot');
  const box = document.getElementById('shot');
  if (!btn || !box) return;
  const img = box.querySelector('img');
  let url = '';
  const close = () => { box.hidden = true; btn.focus(); };
  btn.addEventListener('click', async () => {
    if (!TOWER_STATE) return;
    btn.disabled = true;
    try {
      const cv = await renderTowerCard(TOWER_STATE);
      const blob = await new Promise((ok) => cv.toBlob(ok, 'image/png'));
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(blob);
      img.src = url;
      img.alt = `${TOWER_STATE.r.model}의 블록 탑 이미지 카드(1080×1350)`;
      box.hidden = false;
      box.querySelector('.ait-shot-close').focus();
    } catch (e) { console.error('card', e); }
    finally { btn.disabled = false; }
  });
  box.querySelector('.ait-shot-close').addEventListener('click', close);
  box.addEventListener('click', (e) => { if (e.target === box) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !box.hidden) close(); });
})();

// ---------- 화면 이동 ----------
(() => {
  const root = document.querySelector('.ait');
  if (!root) return;
  const SUB_OF_HOME = new Set(['about-leader', 'about-horizon', 'about-open']);
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let current = null;
  const locate = (id) => {
    if (!id) return null;
    const el = document.getElementById(id);
    if (!el || !root.contains(el)) return null;
    const view = el.closest('.ait-view');
    return view ? { el, view, panel: el.closest('.ait-panel') } : null;
  };
  const setSelected = (btns, on) => btns.forEach((b) => {
    const sel = on(b);
    b.setAttribute('aria-selected', sel ? 'true' : 'false');
    b.setAttribute('tabindex', sel ? '0' : '-1');
  });
  function go(id, opts = {}) {
    let loc = locate(id);
    if (!loc) { id = 'home'; loc = locate('home'); if (!loc) return; }
    const { el, view } = loc;
    root.querySelectorAll('.ait-view').forEach((v) => { v.hidden = v !== view; });
    let panel = loc.panel;
    const panels = view.querySelectorAll('.ait-panel');
    if (panels.length) {
      if (!panel) panel = [...panels].find((p) => !p.hidden) || panels[0];
      panels.forEach((p) => { p.hidden = p !== panel; });
      setSelected(view.querySelectorAll('.ait-seg [role="tab"]'), (b) => b.getAttribute('data-goto') === panel.id);
    }
    const tabId = SUB_OF_HOME.has(view.id) ? 'home' : view.id;
    setSelected(root.querySelectorAll('.ait-tab'), (b) => b.getAttribute('data-goto') === tabId);
    root.classList.toggle('is-home', view.id === 'home');
    current = id;
    if (opts.link !== false && typeof dash.setLink === 'function') dash.setLink(id);
    if (opts.scroll !== false) {
      const target = el === view || el === panel ? root : el;
      if (target.getBoundingClientRect().top < 0 || target !== root) target.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
    }
    if (opts.focus) {
      const h = (panel || view).querySelector('h2');
      if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
    }
  }
  root.addEventListener('click', (ev) => {
    if (ev.target.closest('[contenteditable="true"], a, input, select, summary')) return;
    const b = ev.target.closest('[data-goto]');
    if (!b || !root.contains(b)) return;
    ev.preventDefault();
    const inTabs = b.closest('[role="tablist"]');
    go(b.getAttribute('data-goto'), { focus: !inTabs && !b.classList.contains('ait-brand') });
  });
  root.addEventListener('keydown', (ev) => {
    const t = ev.target.closest && ev.target.closest('[role="tab"]');
    if (!t) return;
    const tabs = [...t.closest('[role="tablist"]').querySelectorAll('[role="tab"]')];
    let i = tabs.indexOf(t);
    if (ev.key === 'ArrowRight') i = (i + 1) % tabs.length;
    else if (ev.key === 'ArrowLeft') i = (i - 1 + tabs.length) % tabs.length;
    else if (ev.key === 'Home') i = 0;
    else if (ev.key === 'End') i = tabs.length - 1;
    else return;
    ev.preventDefault();
    tabs[i].focus();
    go(tabs[i].getAttribute('data-goto'), { scroll: false });
  });
  // 링크로 들어오면 그 화면을 연다
  const fromHash = () => { try { return decodeURIComponent(location.hash.slice(1)); } catch (e) { return ''; } };
  const start = fromHash();
  go(locate(start) ? start : 'home', { link: false, scroll: false });
  window.addEventListener('hashchange', () => { const h = fromHash(); if (h && h !== current && locate(h)) go(h, { link: false }); });

  // 맡겨 보기: 입력이 바뀌면 결과만 다시 그린다
  const redrawTry = () => dash.draw('try-result');
  const amountEl = document.getElementById('try-amount'), unitEl = document.getElementById('try-unit');
  if (amountEl) amountEl.addEventListener('input', redrawTry);
  if (unitEl) unitEl.addEventListener('change', redrawTry);
  root.querySelectorAll('[data-try]').forEach((chip) => chip.addEventListener('click', () => {
    const [a, u] = chip.getAttribute('data-try').split(',');
    if (amountEl) amountEl.value = a;
    if (unitEl) unitEl.value = u;
    redrawTry();
  }));
  const form = document.getElementById('try-form');
  if (form) form.addEventListener('submit', (ev) => { ev.preventDefault(); redrawTry(); });

  // 인쇄: 모든 화면을 한 페이지씩 펼친다
  let saved = null;
  window.addEventListener('beforeprint', () => {
    if (saved) return;
    saved = [...root.querySelectorAll('.ait-view, .ait-panel')].map((n) => [n, n.hidden]);
    saved.forEach(([n]) => { n.hidden = false; });
  });
  window.addEventListener('afterprint', () => {
    if (!saved) return;
    saved.forEach(([n, h]) => { n.hidden = h; });
    saved = null;
  });
})();

window.__aitStart();
