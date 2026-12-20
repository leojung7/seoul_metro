// ============================================================================
// SEOUL METRO HUB — APPLICATION ENGINE
// ============================================================================
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const RIDERSHIP = window.RIDERSHIP;
const TRAIN_INTERVALS = window.TRAIN_INTERVALS;

const hub = s => s.ln.length > 1;
const LC = g => D.L[g].c;
const hv = (a, b) => {
  // Never throw on missing/invalid stations: callers treat a non-finite distance as "unusable edge".
  if (!a || !b || !Number.isFinite(a.lat) || !Number.isFinite(a.lng) || !Number.isFinite(b.lat) || !Number.isFinite(b.lng)) return Infinity;
  const p = Math.PI / 180;
  const d = (b.lat - a.lat) * p;
  const e = (b.lng - a.lng) * p;
  const h = Math.sin(d / 2) ** 2 + Math.cos(a.lat * p) * Math.cos(b.lat * p) * Math.sin(e / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};
const hs = s => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const kst = () => new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Seoul" }));
const P2 = n => String(n).padStart(2, "0");

const S = {
  tab: "geo",
  sel: null,
  pin: null,
  lang: "en",
  svgLang: "en",
  fav: JSON.parse(localStorage.getItem("smf") || "[]"),
  route: null,
  hubs: 0,
  pickTarget: null, // 'ra' | 'rb' when picking on map
  lines: { g: "1", all: 0, len: "all", lenN: 6, q: "", tr: 0, cl: "ko", so: "o" },
  day: "wd",
  intervalDay: "DAY"
};

// ---------------------------------------------------------------------------
// i18n: t("English text", {vars}) -> Korean when S.lang === "ko" (table in i18n.js). Missing keys fall back to English
// and are recorded in MISSING so they can be reported.
// ---------------------------------------------------------------------------
const MISSING = new Set();
const t = (k, v) => {
  let out = k;
  if (S.lang === "ko") { const x = (window.KO || {})[k]; if (x !== undefined) out = x; else MISSING.add(k); }
  return v ? out.replace(/\{(\w+)\}/g, (_, n) => (v[n] ?? "")) : out;
};
const LN = g => (S.lang === "ko" ? D.L[g].k : D.L[g].e);          // line label in the current language
const ridershipFor = s => RIDERSHIP.stations[String(s.i)] || null;
const formatRiders = n => n > 0 && n < 1
  ? "<1"
  : Math.round(n).toLocaleString(S.lang === "ko" ? "ko-KR" : "en-US");
const ridersPerDay = d => `${formatRiders(d.dailyRidership)} ${t("riders/day")}`;
const hasHourlyRidership = d => !!d && Array.isArray(d.hourly) && d.hourly.length === 24
  && d.hourly.every(h => Number.isFinite(h.total) && h.total >= 0);
const formatHourRange = hour => String(hour || "").replace("-", "–");
const hasPartialCoverage = d => Number.isFinite(d.coverageDays)
  && Number.isFinite(RIDERSHIP.meta.periodDays)
  && d.coverageDays < RIDERSHIP.meta.periodDays;
function ridershipCategory(d) {
  if (!d || d.rank == null) return null;
  const n = RIDERSHIP.meta.rankedStations;
  const groups = [
    { share: 0.01, stars: 5, label: "Top 1%" },
    { share: 0.05, stars: 4, label: "Top 5%" },
    { share: 0.10, stars: 3, label: "Top 10%" },
    { share: 0.25, stars: 2, label: "Top 25%" }
  ];
  const group = groups.find(x => d.rank <= Math.ceil(n * x.share));
  return group ? `${"★".repeat(group.stars)} ${t(group.label)}` : `★ ${t("Remaining Stations")}`;
}
const ridershipPeriod = () => {
  const [year, month] = RIDERSHIP.meta.sourceMonth.split("-").map(Number);
  return S.lang === "ko" ? `${year}년 ${month}월` : new Date(year, month - 1).toLocaleString("en-US", { month: "short", year: "numeric" });
};
function stationHourlyChartHTML(d) {
  if (!hasHourlyRidership(d)) return `<div class="mu hourly-unavailable">${t("Hourly ridership data unavailable")}</div>`;
  const max = Math.max(...d.hourly.map(h => h.total));
  const baseline = 94, maxHeight = 66, step = 14, barWidth = 9;
  const bars = d.hourly.map((h, index) => {
    const height = max ? h.total / max * maxHeight : 0;
    const x = 10 + index * step, y = baseline - height;
    const title = `${formatHourRange(h.hour)} · ${t("Monthly riders")}: ${formatRiders(h.total)}`;
    return `<g><title>${esc(title)}</title><rect class="hour-bar" data-hour="${esc(h.hour)}" data-value="${h.total}" x="${x}" y="${y.toFixed(2)}" width="${barWidth}" height="${height.toFixed(2)}" rx="2"></rect>${index % 2 === 0 ? `<text class="hour-label" x="${x + barWidth / 2}" y="112">${esc(h.hour.slice(0, 2))}</text>` : ""}</g>`;
  }).join("");
  return `<svg class="hourly-ridership-svg" viewBox="0 0 360 124" role="img" aria-label="${esc(t("Official hourly ridership chart"))}"><title>${esc(t("Official hourly ridership chart"))}</title><line class="chart-axis" x1="6" y1="${baseline}" x2="352" y2="${baseline}"></line>${bars}</svg>`;
}
function stationUsageHTML(s) {
  const d = ridershipFor(s);
  const period = ridershipPeriod();
  if (!d) return `<section class="card station-usage"><b>📊 ${t("Station Usage")}</b><div class="mu">${t("No official ridership data is available for this station.")}</div><div class="mu hourly-unavailable">${t("Hourly ridership data unavailable")}</div><div class="mu">${t("Official monthly source: {month}", { month: period })}</div></section>`;
  const rank = d.rank == null ? t("Not ranked") : `#${d.rank}`;
  const category = ridershipCategory(d);
  const coverage = hasPartialCoverage(d)
    ? `<div class="mu">${t("Coverage: {days} of {total} days", { days: d.coverageDays, total: RIDERSHIP.meta.periodDays })}</div>`
    : "";
  const peak = hasHourlyRidership(d)
    ? `<div><span class="mu">${t("Peak Hour")}</span><b>${esc(formatHourRange(d.peakHour))}</b></div><div><span class="mu">${t("Peak Riders")}</span><b>${formatRiders(d.peakHourRidership)} ${t("riders/day")}</b></div>`
    : "";
  return `<section class="card station-usage"><b>📊 ${t("Station Usage")}</b><div class="usage-grid">
    <div><span class="mu">${t("Average Daily Riders")}</span><b>${ridersPerDay(d)}</b></div>
    <div><span class="mu">${t("Network Rank")}</span><b>${rank}</b></div>
    <div><span class="mu">${t("Category")}</span><b>${category || t("Not ranked")}</b></div>
    ${peak}
  </div>${coverage}${stationHourlyChartHTML(d)}<div class="mu">${t("Official monthly source: {month}", { month: period })}</div></section>`;
}
// "Isu (이수)" in English mode, "이수" in Korean mode. Names that already contain brackets use " · " instead.
const bi = (en, ko) => (S.lang === "ko" ? ko : (en === ko ? en : (/[()]/.test(en + ko) ? `${en} · ${ko}` : `${en} (${ko})`)));
// primary name first in the current language, other language as secondary text
const nameHTML = (ko, en) => (S.lang === "ko" ? `<b>${esc(ko)}</b> <span class="mu">${esc(en)}</span>` : `<b>${esc(en)}</b> <span class="mu">${esc(ko)}</span>`);
const STATIC_ATTRS = ["placeholder", "title", "aria-label"];
function applyStaticI18n() {
  const skip = el => el.closest("#ib, #rres, #lst, #lgrid, #lban, #cov-body, #tt-body, #ac-pop, #route-sum, #pk-list, #pk-line-chips, #mobile-search-results, #fav-list, #lens, #dl, #gl, #gcnt, #cnt, #dnote, #fcnt, #ttl, #sch-lang, #pick-banner-txt, #toast, svg, script, style, [data-noi18n]");
  const tr = (orig) => (S.lang === "ko" ? ((window.KO || {})[orig.trim()] ?? null) : null);
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
  nodes.forEach(n => {
    const el = n.parentElement; if (!el || skip(el)) return;
    if (n.__en === undefined) { if (!n.nodeValue.trim()) return; n.__en = n.nodeValue; }
    const k = tr(n.__en);
    if (k !== null) { const lead = n.__en.match(/^\s*/)[0], trail = n.__en.match(/\s*$/)[0]; n.nodeValue = lead + k + trail; }
    else { if (S.lang === "ko" && /[A-Za-z]{3}/.test(n.__en.replace(/[가-힣]+/g, ""))) MISSING.add(n.__en.trim()); n.nodeValue = n.__en; }
  });
  document.querySelectorAll("[placeholder],[title],[aria-label]").forEach(el => {
    if (skip(el)) return;
    el.__en = el.__en || {};
    STATIC_ATTRS.forEach(a => {
      if (!el.hasAttribute(a)) return;
      if (el.__en[a] === undefined) el.__en[a] = el.getAttribute(a);
      const k = tr(el.__en[a]);
      el.setAttribute(a, k !== null ? k : el.__en[a]);
    });
  });
}
const bdg = s => s.ln.map(g => `<span class="bd" style="background:${LC(g)}">${esc(LN(g))}</span>`).join("");
const isMobile = () => window.matchMedia("(max-width: 900px)").matches;
const esc = v => String(v ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
let toastTimer;
function toast(msg, ms = 2600) {
  const el = $("#toast"); if (!el) return;
  el.textContent = msg; el.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}
const lnk = (u, t) => `<a class="lk" target="_blank" rel="noopener" href="${u}">${t}</a>`;

// ---------------------------------------------------------------------------
// Line-specific display names. One station record, several names (e.g. 총신대입구/이수).
// Internal station index/ID is never duplicated or changed.
// ---------------------------------------------------------------------------
const dnames = (s, g) => {
  const o = g && s && s.displayNames && s.displayNames[g];
  return o ? { ko: o.ko, en: o.en } : { ko: s.ko, en: s.en };
};
const dname = (s, g, lang = S.lang) => dnames(s, g)[lang === "ko" ? "ko" : "en"];
const allDisplayNames = s => (s.displayNames ? Object.entries(s.displayNames).map(([g, n]) => ({ g, ko: n.ko, en: n.en })) : []);
// "4호선 총신대입구(이수) · 7호선 이수(총신대입구)" style label for tooltips / headers.
const lineNamesText = s => (s.displayNames
  ? s.ln.map(g => `${LN(g)} ${dnames(s, g)[S.lang === "ko" ? "ko" : "en"]}`).join(" · ")
  : s.ln.map(g => LN(g)).join(" · "));
// One label per station for contexts with no single line (favorites, generic lists): "총신대입구(이수) · 이수(총신대입구)".
const stationLabel = (s, lang = S.lang, g = null) => {
  if (g) return dname(s, g, lang);
  if (!s.displayNames) return lang === "ko" ? s.ko : s.en;
  const seen = [];
  s.ln.forEach(k => { const n = dname(s, k, lang); if (!seen.includes(n)) seen.push(n); });
  return seen.join(" · ");
};
// Same station, name as used on each line: [{g, ko, en}] (one entry per line; a single entry when all lines share a name).
const lineNameRows = s => s.ln.map(g => ({ g, ...dnames(s, g) }));
// Lines that use the SAME name are shown once: [{ko, en, gs:[lines]}] (e.g. 서울역 -> Seoul Station on 4 lines + "Seoul" on GTX-A)
const lineNameGroups = s => { const m = new Map(); lineNameRows(s).forEach(r => { const k = r.ko + "|" + r.en; if (!m.has(k)) m.set(k, { ko: r.ko, en: r.en, gs: [] }); m.get(k).gs.push(r.g); }); return [...m.values()]; };
const badgesFor = gs => gs.map(lineBadge).join(" ");
const lineBadge = g => `<span class="bd" style="background:${LC(g)}">${esc(LN(g))}</span>`;
const tipHTML = (s, g) => {
  const first = S.lang === "ko" ? "ko" : "en", second = first === "ko" ? "en" : "ko";
  if (g || !s.displayNames) return `<b>${esc(dname(s, g, first))}</b> · ${esc(dname(s, g, second))}<br>${g ? esc(LN(g)) : lineNamesText(s)}`;
  return lineNameGroups(s).map(r => `${badgesFor(r.gs)} <b>${esc(r[first])}</b> · ${esc(r[second])}`).join("<br>");
};
// Name to type into route fields for a station seen from line `g` (falls back to the plain name).
const routeFieldName = (s, g) => dnames(s, g || (S.tab === "lines" ? S.lines.g : null) || null).ko;

// Canonical station resolver shared by search, route inputs, and picker flows.
const stationKeys = s => Object.entries(s.cd || {}).map(([line, code]) => `${line}:${code}`);
const normStationText = v => {
  const base = String(v ?? "").trim().toLocaleLowerCase().replace(/[\s()（）·._'’`\-]/g, "");
  const stripped = base.replace(/(station|역)$/, "");
  return stripped || base;
};
function stationSearchValues(s) {
  const names = allDisplayNames(s).flatMap(n => [n.ko, n.en]);
  return [s.ko, s.en, s.ja, ...names, ...stationKeys(s), ...Object.values(s.cd || {}), ...(s.aliases || [])].filter(Boolean);
}
const SEARCH_VALUE_CACHE = new WeakMap();   // station -> [[raw, normalised], ...] (names never change at runtime)
function stationNormalisedValues(s) {
  let v = SEARCH_VALUE_CACHE.get(s);
  if (!v) { v = stationSearchValues(s).map(raw => [raw, normStationText(raw)]).filter(x => x[1]); SEARCH_VALUE_CACHE.set(s, v); }
  return v;
}
// Same scoring and ordering as always; additionally reports WHICH stored name/alias/code produced the best score ("via").
function searchStationsScored(query, limit = 80) {
  const q = normStationText(query);
  if (!q) return ST.slice(0, limit).map(s => ({ s, via: null }));
  const scored = [];
  for (const s of ST) {
    let best = 0, via = null;
    for (const [raw, v] of stationNormalisedValues(s)) {
      let sc = 0;
      if (v === q) sc = 100;
      else if (v.startsWith(q)) sc = 60;
      else if (v.includes(q)) sc = 20;
      // Station codes are matched literally (e.g. "222", "K110") and rank like exact names.
      if (sc && /^[a-z]?\d+(-\d+)?$/.test(v) && v === q) sc = 95;
      if (sc > best) { best = sc; via = raw; }
    }
    if (best) scored.push({ s, via, sc: best + Math.min(8, s.ln.length * 2) - Math.min(5, s.ko.length / 4) });
  }
  scored.sort((a, b) => b.sc - a.sc || a.s.i - b.s.i);
  return scored.slice(0, limit);
}
function searchStations(query, limit = 80) { return searchStationsScored(query, limit).map(x => x.s); }
function resolveStation(query) { return searchStations(query, 1)[0] || null; }
// Positions come from svg-positions.js (code-verified). The name-matched supplement (svg-positions-extra.js) is accepted
// ONLY when its point lies on a real station symbol of the official artwork (<= 4 units) AND that symbol is not also
// claimed by another station. Anything else is reported as unmatched rather than guessed.
const SVG_SYMBOL_POINTS = (() => {
  const pts = [], walk = v => { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === "object") { if (Number.isFinite(v.x) && Number.isFinite(v.y)) pts.push([v.x, v.y]); else Object.values(v).forEach(walk); } };
  if (typeof SVG_ALL_SYMBOLS !== "undefined") SVG_ALL_SYMBOLS.forEach(q => pts.push([q[0], q[1]]));   // all 767 symbols of the artwork
  else if (typeof SVG_SYMBOLS !== "undefined") walk(SVG_SYMBOLS);
  return pts;
})();
const symbolKey = p => Math.round(p.x) + "," + Math.round(p.y);
const nearestSymbol = p => { let b = Infinity; for (const [x, y] of SVG_SYMBOL_POINTS) { const d = Math.hypot(x - p.x, y - p.y); if (d < b) b = d; } return b; };
let SVG_EXTRA_OK = null;
const SVG_REJECTED_EXTRA = [];
function buildExtraOK() {
  SVG_EXTRA_OK = new Map();
  const claimed = new Map();                                   // symbol -> station indexes with a verified position
  const verifiedPos = s => { for (const key of stationKeys(s)) if (SVG_POSITIONS[key]) return SVG_POSITIONS[key]; return null; };
  ST.forEach(s => { const p = verifiedPos(s); if (p) (claimed.get(symbolKey(p)) || claimed.set(symbolKey(p), []).get(symbolKey(p))).push(s.i); });
  const cands = new Map();                                     // symbol -> candidate station indexes
  const pick = new Map(), src = new Map();
  ST.forEach(s => {
    if (verifiedPos(s)) return;
    // 1) label-offset match (validated by leave-one-out on code-verified stations) has priority
    if (typeof SVG_POSITIONS_LABEL !== "undefined") for (const key of stationKeys(s)) { const p = SVG_POSITIONS_LABEL[key]; if (p) { pick.set(s.i, p); src.set(s.i, "label"); break; } }
    // 2) otherwise the older name-matched supplement, only if it lies on a real station symbol
    if (!pick.has(s.i) && typeof SVG_POSITIONS_EXTRA !== "undefined") for (const key of stationKeys(s)) { const p = SVG_POSITIONS_EXTRA[key]; if (!p) continue;
      if (nearestSymbol(p) > 4) { SVG_REJECTED_EXTRA.push({ ko: s.ko, why: "not on an official station symbol" }); break; }
      pick.set(s.i, p); src.set(s.i, "extra"); break; }
  });
  pick.forEach((p, i) => { const k = symbolKey(p); (cands.get(k) || cands.set(k, []).get(k)).push(i); });
  pick.forEach((p, i) => {
    const k = symbolKey(p), mates = cands.get(k);
    const labelMates = mates.filter(j => src.get(j) === "label");
    const clash = claimed.has(k) || mates.length > 1 && !(src.get(i) === "label" && labelMates.length === 1);
    if (clash) { SVG_REJECTED_EXTRA.push({ ko: ST[i].ko, why: "symbol already used by another station" }); return; }
    SVG_EXTRA_OK.set(i, Object.assign({}, p, { approx: true }));
  });
}
// Two different stations can never sit on one symbol. If the code-verified table says they do (a name collision such
// as the two 양평 stations), keep the one whose geographic position best fits a global geo->schematic affine fit and
// report the other as unmatched.
let SVG_CONFLICT_LOSERS = null;
function buildConflictLosers() {
  SVG_CONFLICT_LOSERS = new Set();
  const placed = [], by = new Map();
  ST.forEach(s => { for (const key of stationKeys(s)) if (SVG_POSITIONS[key]) { const p = SVG_POSITIONS[key]; placed.push([s, p]); (by.get(symbolKey(p)) || by.set(symbolKey(p), []).get(symbolKey(p))).push(s); return; } });
  const groups = [...by.values()].filter(g => g.length > 1);
  if (!groups.length) return;
  // least-squares affine: x = a0 + a1*lng + a2*lat ; y likewise (normal equations, 3x3)
  const solve = (vals) => { const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], B = [0, 0, 0];
    placed.forEach(([s, p], k) => { const r = [1, s.lng, s.lat], v = vals(p); for (let i = 0; i < 3; i++) { B[i] += r[i] * v; for (let j = 0; j < 3; j++) A[i][j] += r[i] * r[j]; } });
    const M = A.map((row, i) => [...row, B[i]]);
    for (let i = 0; i < 3; i++) { let m = i; for (let r = i + 1; r < 3; r++) if (Math.abs(M[r][i]) > Math.abs(M[m][i])) m = r; [M[i], M[m]] = [M[m], M[i]];
      for (let r = 0; r < 3; r++) if (r !== i) { const f = M[r][i] / M[i][i]; for (let c = i; c < 4; c++) M[r][c] -= f * M[i][c]; } }
    return [M[0][3] / M[0][0], M[1][3] / M[1][1], M[2][3] / M[2][2]]; };
  const cx = solve(p => p.x), cy = solve(p => p.y);
  const resid = s => { const p = SVG_POSITIONS[stationKeys(s).find(k => SVG_POSITIONS[k])]; return Math.hypot(cx[0] + cx[1] * s.lng + cx[2] * s.lat - p.x, cy[0] + cy[1] * s.lng + cy[2] * s.lat - p.y); };
  groups.forEach(g => { const ranked = g.slice().sort((a, b) => resid(a) - resid(b)); ranked.slice(1).forEach(x => SVG_CONFLICT_LOSERS.add(x.i)); });
}
function svgPosition(s) {
  if (!s) return null;
  if (!SVG_CONFLICT_LOSERS) buildConflictLosers();
  if (SVG_CONFLICT_LOSERS.has(s.i)) return null;
  for (const key of stationKeys(s)) if (SVG_POSITIONS[key]) return SVG_POSITIONS[key];
  if (!SVG_EXTRA_OK) buildExtraOK();
  return SVG_EXTRA_OK.get(s.i) || null;
}
const SVG_PATH_POINT_CACHE = new Map();
function svgPathPoints(d) {
  if (SVG_PATH_POINT_CACHE.has(d)) return SVG_PATH_POINT_CACHE.get(d);
  const out = []; const re = /([ML])\s*(-?(?:\d+\.?\d*|\.\d+)),\s*(-?(?:\d+\.?\d*|\.\d+))/g;
  let m; while ((m = re.exec(d))) out.push([+m[2], +m[3]]);
  SVG_PATH_POINT_CACHE.set(d, out);
  return out;
}
// Parsed path + segment lengths are computed once per SVG path string.
const SVG_PATH_DATA_CACHE = new Map();
function svgPathData(d) {
  let c = SVG_PATH_DATA_CACHE.get(d);
  if (c) return c;
  const pts = svgPathPoints(d), lens = []; let total = 0;
  for (let i = 0; i < pts.length - 1; i++) { const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); lens.push(l); total += l; }
  c = { pts, lens, total }; SVG_PATH_DATA_CACHE.set(d, c);
  return c;
}
function projectToSegment(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], den = dx * dx + dy * dy;
  const t = den ? Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.y - a[1]) * dy) / den)) : 0;
  const x = a[0] + t * dx, y = a[1] + t * dy;
  return { x, y, t, d: Math.hypot(p.x - x, p.y - y) };
}
const SVG_SEGMENT_CACHE = new Map();
function svgRouteSegment(line, aIndex, bIndex) {
  const key = line + "|" + aIndex + "|" + bIndex;
  if (SVG_SEGMENT_CACHE.has(key)) return SVG_SEGMENT_CACHE.get(key);
  let out = null;
  try { out = computeSvgRouteSegment(line, aIndex, bIndex); }
  catch (err) { console.warn("SVG route segment failed", key, err); }
  SVG_SEGMENT_CACHE.set(key, out);
  return out;
}
function computeSvgRouteSegment(line, aIndex, bIndex) {
  if (!ST[aIndex] || !ST[bIndex]) return null;
  const a = svgPosition(ST[aIndex]), b = svgPosition(ST[bIndex]);
  if (!a || !b) return null;
  let best = null;
  for (const d of (typeof SVG_ROUTE_PATHS !== "undefined" && SVG_ROUTE_PATHS[line]) || []) {
    const { pts, lens } = svgPathData(d); if (pts.length < 2) continue;
    let pa = null, pb = null, offset = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const len = lens[i];
      const qa = projectToSegment(a, pts[i], pts[i + 1]);
      const qb = projectToSegment(b, pts[i], pts[i + 1]);
      if (!pa || qa.d < pa.d) pa = { ...qa, pos: offset + qa.t * len, index: i };
      if (!pb || qb.d < pb.d) pb = { ...qb, pos: offset + qb.t * len, index: i };
      offset += len;
    }
    if (!pa || !pb || pa.d > 35 || pb.d > 35) continue;
    const start = Math.min(pa.pos, pb.pos), end = Math.max(pa.pos, pb.pos);
    if (!best || pa.d + pb.d < best.error) {
      const forward = pa.pos <= pb.pos, first = forward ? pa : pb, last = forward ? pb : pa;
      const clipped = [[first.x, first.y]]; let walked = 0;
      for (let i = 0; i < lens.length; i++) {
        const next = walked + lens[i];
        if (next > start + 0.001 && next < end - 0.001) clipped.push(pts[i + 1]);
        walked = next;
      }
      clipped.push([last.x, last.y]);
      if (!forward) clipped.reverse();
      best = { error: pa.d + pb.d, d: "M " + clipped.map((p, i) => (i ? "L " : "") + p[0] + "," + p[1]).join(" ") };
    }
  }
  return best ? best.d : null;
}
const GEO_AUDIT = (() => {
  let total=0, invalidPoints=0; const invalidLines=[], suspiciousJumps=[];
  Object.entries(D.G || {}).forEach(([g, segments]) => (segments || []).forEach((seg, si) => {
    let prev=null; (seg || []).forEach((pt, pi) => {
      total++; const [lat,lng] = pt || [];
      const valid=Number.isFinite(lat)&&Number.isFinite(lng)&&lat>=-90&&lat<=90&&lng>=-180&&lng<=180;
      if (!valid) { invalidPoints++; invalidLines.push({line:g,segment:si,index:pi,point:pt}); prev=null; return; }
      if (prev) { const km=hv({lat:prev[0],lng:prev[1]},{lat,lng}); if(km>20) suspiciousJumps.push({line:g,segment:si,from:prev,to:pt,distanceKm:+km.toFixed(2)}); }
      prev=pt;
    });
  }));
  return {totalPoints:total, invalidPoints, invalidLines, suspiciousJumps};
})();
const SVG_MATCH_AUDIT = (() => {
  const pos = ST.map(s => ({ s, p: svgPosition(s) }));
  const verified = pos.filter(x => x.p && !x.p.approx), approx = pos.filter(x => x.p && x.p.approx), un = pos.filter(x => !x.p);
  return { total: ST.length, matched: verified.length + approx.length, verified: verified.length, approximate: approx.length, unmatched: un.length,
    unmatchedStations: un.map(({ s }) => ({ id: s.i, ko: s.ko, en: s.en, lines: s.ln, keys: stationKeys(s) })),
    approximateStations: approx.map(({ s }) => ({ id: s.i, ko: s.ko, en: s.en, lines: s.ln })) };
})();

// Internal constant for the route search cost of an interchange walk. It is NOT shown to users.
const WALK = () => 4;

const INTERVAL_PERIODS = [
  { id: "morning", label: "Morning Peak", range: "07:00–09:00" },
  { id: "midday", label: "Midday", range: "10:00–16:00" },
  { id: "evening", label: "Evening Peak", range: "17:00–19:00" },
  { id: "late", label: "Late Evening", range: "20:00+" }
];
const INTERVAL_DIRECTIONS = ["UP", "DOWN", "IN", "OUT"];
function intervalDayData(s, g, day) {
  const stations = TRAIN_INTERVALS && TRAIN_INTERVALS.stations;
  const station = stations && stations[String(s.i)];
  const line = station && station[String(g)];
  return line && line[day] ? line[day] : null;
}
function intervalText(record) {
  if (record && record.basis === "stated-headway" && Number.isFinite(record.averageSeconds)) {
    return `${fmtMin((record.averageSeconds / 60).toFixed(1))} (${t("published")})`;
  }
  return record && record.intervalCount > 0 && Number.isFinite(record.averageSeconds)
    ? fmtMin((record.averageSeconds / 60).toFixed(1))
    : t("Unavailable");
}
// Service clock seconds -> HH:MM (24:10 is shown as 00:10).
const clockText = sec => `${String(Math.floor(sec / 3600) % 24).padStart(2, "0")}:${String(Math.floor(sec % 3600 / 60)).padStart(2, "0")}`;
// Lines added from the multi-operator timetable have no official 상행/하행 wording in the data, so their
// directions are labelled by the most common terminus of the trains in that direction.
function intervalDirectionLabel(g, direction) {
  const labels = TRAIN_INTERVALS && TRAIN_INTERVALS.meta && TRAIN_INTERVALS.meta.directionLabels;
  const dest = labels && labels[g] && labels[g][direction] && labels[g][direction][0];
  return dest ? `→ ${S.lang === "ko" ? dest.ko : dest.en}` : t(direction);
}
function intervalRangeHTML(g, day) {
  const ranges = TRAIN_INTERVALS && TRAIN_INTERVALS.meta && TRAIN_INTERVALS.meta.headwayRanges;
  const byDir = ranges && ranges[g] && ranges[g][day];
  if (!byDir) return "";
  const all = Object.values(byDir);
  const lo = Math.min(...all.map(r => r.minSeconds)), hi = Math.max(...all.map(r => r.maxSeconds));
  const m = sec => (sec / 60).toFixed(1).replace(/\.0$/, "");
  return `<span>${t("Published headway range")}: ${esc(fmtMin(`${m(lo)}–${m(hi)}`))} <small class="mu">(${t("no per-train times in the source")})</small></span>`;
}
function intervalDirectionsHTML(dayData, period, g, day) {
  const range = !dayData && g ? intervalRangeHTML(g, day) : "";
  if (range) return range;
  if (!dayData) return `<span class="mu">${t("Unavailable in supplied timetable")}</span>`;
  const directions = INTERVAL_DIRECTIONS.filter(direction => dayData[direction]);
  if (!directions.length) return `<span class="mu">${t("Unavailable in supplied timetable")}</span>`;
  return directions.map(direction => {
    const rec = dayData[direction][period];
    const detail = rec && rec.departureCount
      ? ` <small class="mu">${rec.departureCount} ${t("trains")} · ${clockText(rec.firstSeconds)}–${clockText(rec.lastSeconds)}</small>`
      : "";
    return `<span><b>${esc(g ? intervalDirectionLabel(g, direction) : t(direction))}</b> ${esc(intervalText(rec))}${detail}</span>`;
  }).join(" · ");
}
function intervalCard(s) {
  const day = S.intervalDay;
  const days = [
    ["DAY", "Weekday"],
    ["SAT", "Saturday"],
    ["END", "Sunday/Holiday"]
  ];
  const dayButtons = days.map(([code, label]) =>
    `<button type="button" class="interval-day-button" data-interval-day="${code}" aria-pressed="${day === code}">${t(label)}</button>`
  ).join("");
  const rows = s.ln.map(g => {
    const dayData = intervalDayData(s, g, day);
    const periods = INTERVAL_PERIODS.map(period =>
      `<div class="interval-row"><span class="interval-period">${t(period.label)} <small>${period.range}</small></span><span class="interval-values">${intervalDirectionsHTML(dayData, period.id, g, day)}</span></div>`
    ).join("");
    return `<section class="interval-line"><div class="interval-line-heading">${lineBadge(g)}</div>${periods}</section>`;
  }).join("");
  return `<section class="card train-interval"><b>🚇 ${t("Typical Train Interval")}</b>
    <div class="interval-day-tabs" role="group" aria-label="${esc(t("Timetable day type"))}">${dayButtons}</div>
    ${rows}
    <div class="mu interval-source">${t("Source")}: ${t("Official timetable")} · ${t("Intervals are averages of consecutive scheduled departures in each direction.")} ${t("Trains and first/last times are counted inside each period.")}</div>
  </section>`;
}

// ============================================================================
// 1. STATION INFO DRAWER
// ============================================================================
const ib = () => $("#ib");
function infoHTML(s) {
  const lat = Number.isFinite(s.lat) ? s.lat.toFixed(5) : "", lng = Number.isFinite(s.lng) ? s.lng.toFixed(5) : "", q = encodeURIComponent(s.ko + "역");
  const codes = Object.entries(s.cd).map(([g, c]) => `<span class="bd" style="background:${LC(g)}">${esc(c)}</span>`).join("");
  const xfer = hub(s) ? `<span class="bd" style="background:#b45309">${t("🔀 Transfer available")}</span>` : "";
  const ja = s.ja && s.ja !== "nan" ? ` · ${esc(s.ja)}` : "";
  // English mode: "Gangnam (강남)"; Korean mode: "강남" with the English name as secondary text.
  const heading = (en, ko, isMain) => S.lang === "ko"
    ? `<h2 class="station-title${isMain ? "" : " station-title-sub"}">${esc(ko)}</h2><div class="mu">${esc(en)}${ja}</div>`
    : `<h2 class="station-title${isMain ? "" : " station-title-sub"}">${esc(bi(en, ko))}</h2>${isMain && ja ? `<div class="mu">${ja.slice(3)}</div>` : ""}`;
  const title = s.displayNames
    ? lineNameGroups(s).map((r, k) => `<div style="margin-top:${k ? 8 : 0}px">${badgesFor(r.gs)}${heading(r.en, r.ko, k === 0)}</div>`).join("")
    : heading(s.en, s.ko, true);
  return `<div class="station-detail-head">
    <div class="station-detail-title">${title}</div>
    <div class="station-detail-actions">
      <button id="ifav" class="station-action" aria-label="${esc(t("⭐ Favorites"))}">${S.fav.includes(s.ko) ? "⭐" : "☆"}</button>
      <button id="ix" class="station-action" title="${esc(t("Close"))}" aria-label="${esc(t("Close"))}">✕</button>
    </div>
  </div>
  <div style="margin:6px 0">${bdg(s)} ${xfer}</div>
  <div class="mu">${t("Station codes")} ${codes}</div>
  ${!svgPosition(s) ? `<div class="rs-warn" role="note">⚠ ${t("No position on the schematic map for this station.")} <button type="button" class="mini-btn" id="igeo">${t("🌍 Show on Geo map")}</button></div>` : ""}
  ${s.geoEst ? `<div class="mu" style="margin-top:4px">≈ ${t("Approximate map position (not surveyed).")}</div>` : ""}
  <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:8px 0">
    <button id="io">${t("🟢 Origin")}</button>
    <button id="id">${t("🔴 Destination")}</button>
    <button id="ig">${t("🌍 Show on map")}</button>
  </div>
  ${stationUsageHTML(s)}
  ${intervalCard(s)}
  <div class="card station-media">
    <b>${t("📷 Maps & media")}</b>
    <div class="mu">${t("Explore photos, videos and local information for this station.")}</div>
    <div class="media-actions">
      ${lnk(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s.ko + "역, Seoul")}`, t("📍 Google Maps & photos (if available)"))}
      ${lnk(`https://www.google.com/search?tbm=isch&q=${encodeURIComponent(s.ko + "역 Seoul station")}`, t("🖼️ Google Images"))}
      ${lnk(`https://www.youtube.com/results?search_query=${encodeURIComponent(s.ko + "역 Seoul station")}`, t("▶ YouTube"))}
      ${lnk("https://map.naver.com/p/search/" + q, t("Naver Map"))}
      ${lnk("https://map.kakao.com/link/search/" + q, t("Kakao Map"))}
    </div>
    <div class="media-actions voice-actions">
      <button type="button" id="speak-ko" class="media-btn">${t("🔊 Hear Korean name")}</button>
      <button type="button" id="speak-en" class="media-btn">${t("🔊 Hear English name")}</button>
      <button type="button" id="copy-station" class="media-btn">${t("📋 Copy station names")}</button>
    </div>
    <div id="media-status" class="mu" aria-live="polite"></div>
    <div class="nearby-links">
      <b>${t("Explore near {name}", { name: esc(S.lang === "ko" ? s.ko : s.en) })}</b>
      <div class="media-actions">
        ${lnk(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent("attractions near " + s.ko + " station Seoul")}`, t("🏛️ Attractions"))}
        ${lnk(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent("restaurants near " + s.ko + " station Seoul")}`, t("🍜 Food"))}
        ${lnk(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent("shopping near " + s.ko + " station Seoul")}`, t("🛍️ Shopping"))}
        ${lnk(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent("cafes near " + s.ko + " station Seoul")}`, t("☕ Cafés"))}
      </div>
    </div>
  </div>
  <div class="mu">${t("WGS84 {lat}, {lng}", { lat, lng })}</div>`;
}

function wireInfo(s) {
  const $i = x => ib()?.querySelector(x) || null;
  const bind = (selector, handler) => { const el = $i(selector); if (el) el.onclick = handler; return el; };
  ib().querySelectorAll("[data-interval-day]").forEach(button => {
    button.onclick = () => {
      S.intervalDay = button.dataset.intervalDay;
      render(s);
    };
  });
  bind("#ifav", () => {
    const k = S.fav.indexOf(s.ko);
    k >= 0 ? S.fav.splice(k, 1) : S.fav.push(s.ko);
    localStorage.setItem("smf", JSON.stringify(S.fav));
    favUI();
    const button = $i("#ifav"); if (button) button.textContent = S.fav.includes(s.ko) ? "⭐" : "☆";
  });
  bind("#ix", () => {
    if (isMobile()) setSheet(null);
    else { S.sel = null; S.pin = null; if (ib()) ib().innerHTML = placeholder(); redraw(); }
  });
  bind("#igeo", () => { tab("geo"); if (MAP) MAP.setView([s.lat, s.lng], 14); });
  bind("#io", () => { const field = $("#ra"); if (field) setRouteField(field, s); tab("route"); });
  bind("#id", () => { const field = $("#rb"); if (field) setRouteField(field, s); tab("route"); });
  bind("#ig", () => { tab("geo"); setTimeout(() => MAP && MAP.setView([s.lat, s.lng], 15), 150); });
  const mediaStatus = $i("#media-status");
  const speak = (text, lang) => {
    if (!("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) {
      if (mediaStatus) mediaStatus.textContent = t("Speech playback is not available in this browser or device.");
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    utterance.rate = 0.88;
    const voices = window.speechSynthesis.getVoices();
    const voice = voices.find(v => v.lang.toLowerCase().startsWith(lang.toLowerCase()));
    if (voice) utterance.voice = voice;
    utterance.onerror = () => { if (mediaStatus) mediaStatus.textContent = t("The selected device could not play this voice."); };
    window.speechSynthesis.speak(utterance);
    if (mediaStatus) mediaStatus.textContent = lang === "ko-KR" ? t("Playing Korean station name…") : t("Playing English station name…");
  };
  bind("#speak-ko", () => speak(s.ko + "역", "ko-KR"));
  bind("#speak-en", () => speak(s.en, "en-US"));
  bind("#copy-station", async () => {
    const value = `${s.ko}역 / ${s.en}`;
    try {
      await navigator.clipboard.writeText(value);
      if (mediaStatus) mediaStatus.textContent = t("Copied: {v}", { v: value });
    } catch {
      const field = document.createElement("textarea");
      field.value = value; field.style.position = "fixed"; field.style.opacity = "0";
      document.body.appendChild(field); field.select();
      const ok = document.execCommand("copy"); field.remove();
      if (mediaStatus) mediaStatus.textContent = ok ? t("Copied: {v}", { v: value }) : t("Copy is unavailable in this browser.");
    }
  });
}

const placeholder = () => `<div class="card"><b>${t("Station information")}</b><br><span class="mu">${t("Tap a station on the map, the Lines list or a search result to see its lines, codes and transfers.")}</span></div>`;
function render(s) { if (!s) { ib().innerHTML = placeholder(); return; } ib().innerHTML = infoHTML(s); wireInfo(s); }
function setSheet(m) {
  const e = $("#info");
  if (!e) return;
  e.classList.remove("peek", "half", "full");
  e.style.transform = ""; e.style.transition = ""; e.style.height = "";
  if (m) e.classList.add(m);
  document.body.dataset.sheet = m || "hidden";
  e.setAttribute("aria-hidden", (m || !isMobile()) ? "false" : "true");
  const body = $("#ib"); if (body && m === "peek") body.scrollTop = 0;
}

function handleStationClick(i, center) {
  if (!Number.isInteger(i) || !ST[i]) { console.warn("Ignored invalid station selection", i); return; }
  if (S.pickTarget) {
    const s = ST[i];
    setRouteField($("#" + S.pickTarget), s);
    finishMapPick();
    tab("route");
    doRoute();
    return;
  }
  select(i, center);
}

function select(i, center) {
  const s = ST[i];
  if (!s) { console.warn("Station selection unavailable", i); return false; }
  S.sel = s;
  S.pin = s;
  render(s);
  if (isMobile() && document.body.dataset.sheet === "hidden") setSheet("peek");
  redraw();
  if (center !== false && S.tab === "sch") focusSch(s);
  if (S.tab === "geo" && MAP && center !== false) MAP.panTo([s.lat, s.lng]);
  return true;
}

let pvT;
function preview(i) {
  if (innerWidth <= 900 || !matchMedia("(hover:hover)").matches) return;
  clearTimeout(pvT);
  pvT = setTimeout(() => { if (!S.sel || S.sel.i !== i) render(ST[i]); }, 90);
}
function unpreview() {
  if (innerWidth <= 900) return;
  clearTimeout(pvT);
  pvT = setTimeout(() => { if (S.pin) render(S.pin); else ib().innerHTML = placeholder(); }, 160);
}

// Apple-Maps-style bottom sheet (mobile only): peek / half / full, live finger-follow drag,
// velocity-aware snapping and swipe-down-to-close. One implementation; CSS owns the resting states.
const sheetEl = $("#info"), sheetHandle = $("#sheet-h"), sheetClose = $("#sheet-x");
const sheetStates = ["hidden", "peek", "half", "full"];
function sheetState() { return document.body.dataset.sheet || "hidden"; }
function sheetVisiblePx(st) {
  const cs = getComputedStyle(document.documentElement);
  const vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
  const full = parseFloat(getComputedStyle(sheetEl).maxHeight) || (vh - 54);
  const peek = parseFloat(cs.getPropertyValue("--sheet-peek")) || 176;
  const half = (parseFloat(cs.getPropertyValue("--sheet-half")) || 0.56) * vh;
  return st === "full" ? full : st === "half" ? Math.min(half, full) : st === "peek" ? Math.min(peek, full) : 0;
}
function cycleSheet(dir) {
  const st = sheetState(), order = ["peek", "half", "full"];
  if (st === "hidden") { setSheet("peek"); return; }
  const i = order.indexOf(st);
  setSheet(dir ? order[Math.max(0, Math.min(2, i + dir))] : order[(i + 1) % 3]);
}
sheetHandle.addEventListener("click", () => { if (!sheetHandle._dragged) cycleSheet(0); sheetHandle._dragged = false; });
sheetHandle.addEventListener("keydown", e => {
  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); cycleSheet(0); }
  else if (e.key === "ArrowUp") { e.preventDefault(); cycleSheet(1); }
  else if (e.key === "ArrowDown") { e.preventDefault(); cycleSheet(-1); }
});
if (sheetClose) sheetClose.addEventListener("click", () => setSheet(null));

// Gesture rules (like Apple Maps): the grab bar always drags the sheet. On the content area in peek/half, swiping UP
// grows the sheet and swiping DOWN at the top shrinks it; in full the content scrolls natively (bar collapses it).
// The sheet follows the finger live by setting its height; on release it snaps (velocity-aware) to hidden/peek/half/full.
let sheetDrag = null;
function sheetStart(e) {
  if (!isMobile() || e.touches.length !== 1) return;
  const st = sheetState();
  if (st === "hidden") return;
  if (e.target.closest("input[type=range], select, textarea, .no-sheet-drag")) return;
  if (e.target.closest("#sheet-x")) return;
  const fromBar = !!e.target.closest("#sheet-bar");
  if (st === "full" && !fromBar) return;   // full: content scrolls natively; the grab bar collapses the sheet
  const y = e.touches[0].clientY;
  sheetDrag = { y0: y, h0: sheetEl.getBoundingClientRect().height, st, fromBar, dragging: fromBar, last: y, lastT: performance.now(), v: 0, moved: false };
}
function sheetMove(e) {
  const d = sheetDrag; if (!d) return;
  const y = e.touches[0].clientY, dy = y - d.y0;
  if (!d.dragging) {
    if (Math.abs(dy) < 6) return;
    const body = $("#ib");
    const atTop = !body || body.scrollTop <= 0;
    if (dy < 0) { d.dragging = true; }                                       // swipe up: grow
    else if (dy > 0 && atTop) { d.dragging = true; }                         // swipe down from top: shrink
    else { sheetDrag = null; return; }                                       // otherwise let the content scroll natively
    d.y0 = y; d.h0 = sheetEl.getBoundingClientRect().height;
  }
  if (e.cancelable) e.preventDefault();
  const now = performance.now();
  d.v = (y - d.last) / Math.max(1, now - d.lastT); d.last = y; d.lastT = now;
  const maxH = sheetVisiblePx("full");
  const h = Math.max(0, Math.min(maxH, d.h0 - (y - d.y0)));
  sheetEl.style.transition = "none";
  sheetEl.style.height = h + "px";
  d.moved = true; sheetHandle._dragged = d.fromBar;
}
function endSheetDrag() {
  const d = sheetDrag; sheetDrag = null;
  if (!d || !d.moved) return;
  const h = sheetEl.getBoundingClientRect().height;
  const projected = h - d.v * 120; // v > 0 = finger moving down
  let best = "peek", bd = Infinity;
  for (const st of sheetStates) { const dist = Math.abs(sheetVisiblePx(st) - projected); if (dist < bd) { bd = dist; best = st; } }
  sheetEl.style.transition = ""; sheetEl.style.height = "";
  void sheetEl.offsetHeight;
  setSheet(best === "hidden" ? null : best);
}
sheetEl.addEventListener("touchstart", sheetStart, { passive: true });
sheetEl.addEventListener("touchmove", sheetMove, { passive: false });
sheetEl.addEventListener("touchend", endSheetDrag);
sheetEl.addEventListener("touchcancel", endSheetDrag);

// ============================================================================
// 2. SCHEMATIC VIEWPORT (KOREAN / ENGLISH SVG TOGGLE WITHOUT RESETTING PAN/ZOOM)
// ============================================================================
const sv = $("#sch");
let VB = [0, 0, 5724, 6516];
const updateSchematicHitRadii = () => {
  const scale = sv.getScreenCTM() && sv.getScreenCTM().a;
  if (!Number.isFinite(scale) || scale <= 0) return;
  const radius = STATION_HIT_RADIUS / scale;
  $("#sch-hits").querySelectorAll(".sch-hit-target").forEach(circle => circle.setAttribute("r", radius));
};
const vb = () => { sv.setAttribute("viewBox", VB.join(" ")); updateSchematicHitRadii(); };
function nearestSchematicStation(x, y) {
  const matrix = sv.getScreenCTM();
  if (!matrix) return null;
  const point = sv.createSVGPoint();
  let nearest = null, distance = STATION_HIT_RADIUS + 0.1;
  $("#sch-hits").querySelectorAll(":scope > g[data-i]").forEach(g => {
    const target = g.querySelector(".sch-hit-target");
    if (!target) return;
    point.x = +target.getAttribute("cx"); point.y = +target.getAttribute("cy");
    const screen = point.matrixTransform(matrix), d = Math.hypot(screen.x - x, screen.y - y);
    if (d < distance) { nearest = ST[+g.dataset.i]; distance = d; }
  });
  return nearest;
}

function updateSchBackground() {
  const file = S.svgLang === "ko" ? "Seoul_subway_linemap_ko.svg" : "Seoul_subway_linemap_en.svg";
  $("#sch-bg").innerHTML = `<image href="${file}" x="0" y="0" width="5724" height="6516" preserveAspectRatio="xMidYMid meet"/>`;
  $("#sch-lang").textContent = S.svgLang === "ko" ? "🌐 SVG: 한국어" : "🌐 SVG: English";
}

// ---- Route overlay (official SVG): computed once per route, cached on S.routeMeta ----
function getRouteOverlay() {
  const path = S.route, meta = S.routeMeta;
  if (!path || path.length < 2) return { parts: [], dashed: [], warnings: [], markers: [], points: [] };
  if (meta && meta.overlay && meta.overlay.pathKey === path.join(",")) return meta.overlay;
  const warnings = [], parts = [], dashed = [], points = [];
  const hops = (meta && meta.hops && meta.hops.length) ? meta.hops : path.slice(0, -1).map((a, i) => ({ a, b: path[i + 1], g: null }));
  // Walk the stations in order. Consecutive positioned stations use the real SVG line segment; stations with no
  // position on the official map are bridged with a dashed straight connector so the route stays continuous.
  let last = -1, skipped = [];
  for (let i = 0; i < path.length; i++) {
    const s = ST[path[i]];
    if (!s) { warnings.push({ from: path[i], to: path[i], reason: "unknown_station_index" }); skipped.push("#" + path[i]); continue; }
    const here = svgPosition(s);
    if (!here) { skipped.push(s.ko); continue; }
    if (last >= 0) {
      const prev = ST[path[last]], pp = svgPosition(prev);
      if (last === i - 1) {
        const h = hops[i - 1] || {}, shared = (prev.ln || []).filter(g => (s.ln || []).includes(g));
        const lines = h.g ? [h.g, ...shared.filter(g => g !== h.g)] : shared;
        let d = null;
        for (const g of lines) { d = svgRouteSegment(g, prev.i, s.i); if (d) break; }
        if (d) parts.push(d);
        else { dashed.push("M " + pp.x + "," + pp.y + " L " + here.x + "," + here.y); warnings.push({ from: prev.i, to: s.i, names: [prev.ko, s.ko], reason: "straight_connector_used" }); }
      } else {
        dashed.push("M " + pp.x + "," + pp.y + " L " + here.x + "," + here.y);
        warnings.push({ from: prev.i, to: s.i, names: [...skipped], reason: "bridged_missing_position" });
      }
    }
    last = i; skipped = [];
  }
  const marker = (idx, color, label, r) => {
    const s = ST[idx], pos = s && svgPosition(s);
    if (!pos) { if (s) warnings.push({ from: idx, to: idx, names: [s.ko], reason: "missing_svg_position" }); return ""; }
    points.push([pos.x, pos.y]);
    return `<g pointer-events="none"><circle cx="${pos.x}" cy="${pos.y}" r="${r}" fill="${color}" stroke="#fff" stroke-width="10"/><circle cx="${pos.x}" cy="${pos.y}" r="${r + 8}" fill="none" stroke="#0f172a" stroke-opacity=".55" stroke-width="4"/><text x="${pos.x}" y="${pos.y}" dy=".36em" text-anchor="middle" font-size="${Math.round(r * 1.15)}" font-weight="800" fill="#fff" font-family="Inter,Arial,sans-serif">${label}</text></g>`;
  };
  const m = meta || { origin: path[0], dest: path[path.length - 1], transfers: [] };
  const markers = [
    ...(m.transfers || []).map(i => marker(i, "#f59e0b", "↔", 30)),
    marker(m.origin, "#16a34a", "A", 38),
    marker(m.dest, "#dc2626", "B", 38)
  ];
  path.forEach(i => { const s = ST[i], pos = s && svgPosition(s); if (pos) points.push([pos.x, pos.y]); });
  const overlay = { pathKey: path.join(","), parts, dashed, warnings, markers, points };
  if (meta) meta.overlay = overlay;
  return overlay;
}

const routeMissing = w => [...new Set((w || []).filter(x => x.reason === "missing_svg_position" || x.reason === "bridged_missing_position").flatMap(x => x.names || []))];
const routeApprox = w => (w || []).filter(x => x.reason === "straight_connector_used" || x.reason === "bridged_missing_position").length;
function drawSch() {
  if (!$("#sch-bg").innerHTML) updateSchBackground();
  const screenScale = sv.getScreenCTM() && sv.getScreenCTM().a;
  const hitRadius = Number.isFinite(screenScale) && screenScale > 0 ? STATION_HIT_RADIUS / screenScale : 28;
  const ov = getRouteOverlay();
  const routeWarnings = ov.warnings;
  if (ov.parts.length || ov.dashed.length) {
    // 3 layers so the route reads on any background: dark halo, white outline, red centre line.
    // Bridged (no-position) stretches use a dashed red centre so they are visibly approximate.
    const stroke = (list, w, c, o, dash) => list.map(d => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-opacity="${o}" stroke-linecap="round" stroke-linejoin="round"${dash ? ` stroke-dasharray="${dash}"` : ""} pointer-events="none"/>`).join("");
    const all = [...ov.parts, ...ov.dashed];
    $("#sch-route").innerHTML = stroke(all, 84, "#0f172a", 0.28) + stroke(all, 66, "#ffffff", 0.97) + stroke(ov.parts, 32, "#e11d2e", 1) + stroke(ov.dashed, 32, "#e11d2e", 1, "52 34") + ov.markers.join("");
  } else {
    $("#sch-route").innerHTML = ov.markers.join("");
  }

  window.SCHEMATIC_ROUTE_WARNINGS = routeWarnings;
  const miss = routeMissing(routeWarnings).length;
  const _A = SVG_MATCH_AUDIT;
  $("#cnt").textContent = miss
    ? t("{m}/{t} on map ({v} verified · {a} approx.) · {u} not placed · {x} on this route", { m: _A.matched, t: ST.length, v: _A.verified, a: _A.approximate, u: _A.unmatched, x: miss })
    : t("{m}/{t} on map ({v} verified · {a} approx.) · {u} not placed", { m: _A.matched, t: ST.length, v: _A.verified, a: _A.approximate, u: _A.unmatched });

  // The non-scaling transparent stroke keeps a 44 px target at every zoom without changing the map's appearance.
  $("#sch-hits").innerHTML = ST.map(s => {
    const p = svgPosition(s);
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return "";
    const hb = hub(s);
    const sel = S.sel === s;
    const dim = S.hubs && !hb;
    const rVis = sel ? 22 : hb ? 13 : 8;
    return `<g data-i="${s.i}" role="button" tabindex="0" aria-label="${esc(stationLabel(s, S.lang))}, ${esc(s.ln.map(LN).join(", "))}" style="cursor:pointer;opacity:${dim ? 0.15 : 1}">
      <circle class="sch-hit-target" cx="${p.x}" cy="${p.y}" r="${hitRadius}" fill="transparent" pointer-events="fill"/>
      <circle cx="${p.x}" cy="${p.y}" r="${rVis}" fill="${sel ? "#f85149" : hb ? "#ffffff" : LC(s.ln[0])}" fill-opacity="${sel ? 0.9 : 0.45}" stroke="${sel ? "#fff" : "#0f172a"}" stroke-width="${sel ? 5 : 2.5}"${p.approx ? ' stroke-dasharray="6 5"' : ""}/>
    </g>`;
  }).join("");
  renderRouteSummary();
}

function fitRouteSch() {
  const ov = getRouteOverlay();
  if (!ov.points.length) { toast(t("This route has no stations on the official map. Try the Geo map."), 3600); return false; }
  const xs = ov.points.map(p => p[0]), ys = ov.points.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const r = (sv.clientHeight / sv.clientWidth) || 1.1;
  const pad = 260, topExtra = isMobile() ? 380 : 120;
  let w = Math.max(900, x1 - x0 + pad * 2, (y1 - y0 + pad * 2 + topExtra) / r), h = w * r;
  VB = [(x0 + x1) / 2 - w / 2, (y0 + y1) / 2 - h / 2 - topExtra / 2, w, h];
  vb();
  return true;
}
function routeHops() {
  const m0 = S.routeMeta;
  if (m0 && m0.hops && m0.hops.length) return m0.hops;
  return S.route.slice(1).map((b, k) => ({ a: S.route[k], b, g: ST[b].ln.find(x => ST[S.route[k]].ln.includes(x)) }));
}
function fitRouteGeo() {
  if (!MAP || !S.route) return;
  const pts = geoRoutePath(routeHops().filter(h => h.g)).filter(p => Number.isFinite(p[0]) && Number.isFinite(p[1]));
  // Keep the route clear of the floating summary card (top on mobile) and the layer controls.
  // Keep the route clear of the floating summary card, wherever it sits (top on phones, bottom-left on desktop).
  const sum = $("#route-sum"), mapEl = $("#map");
  let padTop = 70, padBottom = isMobile() ? 130 : 40;
  if (sum && !sum.hidden && mapEl) {
    const c = sum.getBoundingClientRect(), m = mapEl.getBoundingClientRect();
    if (c.top - m.top < m.height / 2) padTop = Math.max(padTop, c.bottom - m.top + 24); else padBottom = Math.max(padBottom, m.bottom - c.top + 24);
  }
  if (pts.length) MAP.fitBounds(L.latLngBounds(pts), { paddingTopLeft: [40, padTop], paddingBottomRight: [40, padBottom], padding: [60, 60], maxZoom: 15 });
}

// ---- Route summary card shown over either map ----
function renderRouteSummary() {
  const box = $("#route-sum"); if (!box) return;
  const m = S.routeMeta;
  if (!m || !S.route || !(S.tab === "sch" || S.tab === "geo")) { box.hidden = true; return; }
  const w = window.SCHEMATIC_ROUTE_WARNINGS || [];
  const names = routeMissing(w), approx = routeApprox(w);
  const a = ST[m.origin], b = ST[m.dest];
  box.hidden = false;
  box.innerHTML = `<div class="rs-head"><b>🟢 ${a ? esc(snm(a, m.firstLine)) : ""} → 🔴 ${b ? esc(snm(b, m.lastLine)) : ""}</b><button type="button" id="rs-clear" class="mini-btn" aria-label="${esc(t("Clear route"))}">✕</button></div>
    <div class="rs-metrics">${m.minutes != null ? `⏱ ${esc(fmtMin(m.minutes))} · ` : ""}🔄 ${t(m.tr === 1 ? "{n} transfer" : "{n} transfers", { n: m.tr })} · 🚉 ${t("{n} stops", { n: m.stops })} · 📏 ≈ ${m.km.toFixed(1)} km</div>
    <div class="rs-legend"><span><i style="background:#16a34a"></i>${t("Start")}</span><span><i style="background:#f59e0b"></i>${t("Transfer")}</span><span><i style="background:#dc2626"></i>${t("End")}</span></div>
    ${S.tab === "sch" && names.length ? `<div class="rs-warn" role="status">⚠ ${t("{n} station(s) on this route have no position on the official map ({names}). The red line is bridged with a dashed connector; the Geo map shows the full path.", { n: names.length, names: esc(names.slice(0, 5).join(", ")) + (names.length > 5 ? "…" : "") })}</div>` : ""}
    ${S.tab === "sch" && approx && !names.length ? `<div class="mu">${t("{n} segment(s) drawn as a straight connector.", { n: approx })}</div>` : ""}
    <div class="rs-actions"><button type="button" id="rs-results">${t("← Route results")}</button><button type="button" id="rs-switch">${S.tab === "sch" ? t("🌍 Geo map") : t("🗺️ Schematic")}</button></div>`;
}
if ($("#route-sum")) $("#route-sum").addEventListener("click", e => {
  if (e.target.closest("#rs-clear")) { S.route = null; S.routeMeta = null; renderRouteSummary(); redraw(); return; }
  if (e.target.closest("#rs-results")) {
    tab("route");
    const sel = document.querySelector("#p-route .route-option.selected") || document.querySelector("#p-route .route-option");
    if (sel) sel.scrollIntoView({ block: "start", behavior: "smooth" });
    return;
  }
  if (e.target.closest("#rs-switch")) showRouteOnMap(S.routeIdx || 0, S.tab === "sch" ? "geo" : "sch");
});

function makeRouteMeta(route, idx) {
  const hops = route.hops || [];
  return { idx, origin: route.path[0], dest: route.path[route.path.length - 1], hops,
    transfers: route.SG.filter(x => x.t).map(x => x.s.i), tr: route.tr, stops: route.stops, km: route.km,
    minutes: route.time ? route.time.totalMin : null,
    label: route.label, firstLine: hops.length ? hops[0].g : null, lastLine: hops.length ? hops[hops.length - 1].g : null };
}
// One call does everything: switch to the map, highlight, zoom, summary, toast.
function showRouteOnMap(idx, view) {
  const r = S.routes && S.routes[idx];
  if (!r) { toast(t("Calculate a route first.")); return; }
  S.routeIdx = idx; S.route = r.path; S.routeMeta = makeRouteMeta(r, idx);
  if (isMobile() && sheetState() !== "hidden") setSheet(null);
  tab(view === "geo" ? "geo" : "sch");
  requestAnimationFrame(() => {
    renderRouteSummary();
    if (view === "geo") { drawGeo(); fitRouteGeo(); } else fitRouteSch();
    const miss = routeMissing(window.SCHEMATIC_ROUTE_WARNINGS).length;
    toast(view !== "geo" && miss ? t("Displaying route ({n} station(s) approximated on this map)", { n: miss }) : t("Displaying route"));
  });
}

function fitSch() { VB = [0, 0, 5724, 6516]; vb(); }
function focusSch(s) {
  const p = svgPosition(s);
  if (!p) { console.warn("Schematic coordinate unavailable", s.ko, stationKeys(s)); return false; }
  const w = Math.min(VB[2], 1800);
  const r = (sv.clientHeight / sv.clientWidth) || 1.1;
  VB = [p.x - w / 2, p.y - (w * r) / 2, w, w * r];
  vb();
  return true;
}
function zoom(k, cx, cy) {
  const r = sv.getBoundingClientRect();
  cx = cx ?? r.width / 2;
  cy = cy ?? r.height / 2;
  const mx = VB[0] + (cx / r.width) * VB[2];
  const my = VB[1] + (cy / r.height) * VB[3];
  const nw = Math.max(400, Math.min(7200, VB[2] * k));
  const nk = nw / VB[2];
  VB = [mx - (mx - VB[0]) * nk, my - (my - VB[1]) * nk, nw, VB[3] * nk];
  vb();
}

function panzoom(el, getVB, setVB) {
  const pts = new Map();
  let moved = 0, pd = 0;
  el.addEventListener("wheel", e => {
    e.preventDefault();
    const r = el.getBoundingClientRect();
    const v = getVB();
    const cx = e.clientX - r.left, cy = e.clientY - r.top;
    const k = e.deltaY > 0 ? 1.15 : 0.87;
    const mx = v[0] + (cx / r.width) * v[2], my = v[1] + (cy / r.height) * v[3];
    const nw = Math.max(400, Math.min(7200, v[2] * k)), nk = nw / v[2];
    setVB([mx - (mx - v[0]) * nk, my - (my - v[1]) * nk, nw, v[3] * nk]);
  }, { passive: false });

  el.addEventListener("pointerdown", e => {
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    moved = 0;
    pd = 0;
  });
  el.addEventListener("pointermove", e => {
    if (!pts.has(e.pointerId)) return;
    const o = pts.get(e.pointerId), n = [e.clientX, e.clientY];
    if (pts.size === 1) {
      const v = getVB(), r = el.getBoundingClientRect();
      const dx = n[0] - o[0], dy = n[1] - o[1];
      moved += Math.abs(dx) + Math.abs(dy);
      if (moved > 6) setVB([v[0] - (dx * v[2]) / r.width, v[1] - (dy * v[3]) / r.height, v[2], v[3]]);
    }
    pts.set(e.pointerId, n);
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pd) {
        const v = getVB(), r = el.getBoundingClientRect();
        const cx = (a[0] + b[0]) / 2 - r.left, cy = (a[1] + b[1]) / 2 - r.top;
        const k = pd / d;
        const mx = v[0] + (cx / r.width) * v[2], my = v[1] + (cy / r.height) * v[3];
        const nw = Math.max(400, Math.min(7200, v[2] * k)), nk = nw / v[2];
        setVB([mx - (mx - v[0]) * nk, my - (my - v[1]) * nk, nw, v[3] * nk]);
      }
      pd = d;
      moved = 99;
    }
  });
  const up = e => { pts.delete(e.pointerId); pd = 0; };
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
  el.addEventListener("click", e => { if (moved > 6) { e.stopPropagation(); e.preventDefault(); } }, true);
}

panzoom(sv, () => VB, v => { VB = v; vb(); });

// Hover tooltip + click on SVG schematic
const tip = $("#sch-tip");
sv.addEventListener("click", e => {
  const g = e.target.closest("#sch-hits > g[data-i]");
  if (!g) return;
  const s = e.detail === 0 ? null : nearestSchematicStation(e.clientX, e.clientY);
  handleStationClick(s ? s.i : +g.dataset.i, false);
});
sv.addEventListener("keydown", e => {
  const g = e.target.closest("#sch-hits > g[data-i]");
  if (!g || (e.key !== "Enter" && e.key !== " ")) return;
  e.preventDefault();
  handleStationClick(+g.dataset.i, false);
});
sv.addEventListener("mousemove", e => {
  const s = nearestSchematicStation(e.clientX, e.clientY);
  if (!s) { tip.hidden = true; unpreview(); return; }
  tip.hidden = false;
  tip.style.left = Math.min(innerWidth - 220, e.clientX + 14) + "px";
  tip.style.top = Math.max(62, e.clientY - 28) + "px";
  tip.innerHTML = tipHTML(s, null);
  preview(s.i);
});
sv.addEventListener("mouseleave", () => { tip.hidden = true; unpreview(); });

// Toggle KO / EN SVG WITHOUT resetting VB (pan/zoom preserved!)
$("#sch-lang").onclick = () => {
  S.svgLang = S.svgLang === "en" ? "ko" : "en";
  S.lang = S.svgLang;
  $("#ttl").textContent = S.lang === "en" ? "Seoul Metro Hub" : "서울 지하철 허브";
  updateSchBackground();
  if (S.tab === "lines") drawLines();
};
$("#zi").onclick = () => zoom(0.8);
$("#zo").onclick = () => zoom(1.25);
$("#fit").onclick = fitSch;
$("#hubs").onclick = e => { S.hubs ^= 1; e.currentTarget.classList.toggle("on", !!S.hubs); drawSch(); };

// ============================================================================
// GEO COORDINATES: data.js is authoritative (coordinates from the master station CSV). Nothing is interpolated or
// repaired here. `ap` (approximation flag) is 0 for every station in the current data; if a future data build sets it,
// those stations are flagged as approximate on the map.
// ============================================================================
const GEO_TRUST = { total: ST.length, verified: 0, estimated: 0, estimatedNames: [], repaired: [] };
ST.forEach(s => { s.geoEst = !!s.ap; if (s.geoEst) { GEO_TRUST.estimated++; GEO_TRUST.estimatedNames.push(s.ko); } else GEO_TRUST.verified++; });

// Geographic path between two consecutive stations of one line. Uses the hand-drawn D.G curve ONLY when both
// stations really sit on it (<80 m) and neither position is an estimate; otherwise a straight chord — so the
// drawn line always passes through the station markers.
const GEO_SEG_CACHE = new Map(), GEO_PATH_CACHE = new Map();
function geoSegs(g) {
  if (GEO_SEG_CACHE.has(g)) return GEO_SEG_CACHE.get(g);
  const segs = ((D.G || {})[g] || []).map(seg => {
    const pts = (seg || []).filter(p => p && Number.isFinite(p[0]) && Number.isFinite(p[1]));
    const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + hv({ lat: pts[i - 1][0], lng: pts[i - 1][1] }, { lat: pts[i][0], lng: pts[i][1] }));
    return { pts, cum };
  }).filter(sg => sg.pts.length > 1);
  GEO_SEG_CACHE.set(g, segs); return segs;
}
function projectOnSeg(seg, p) {
  const kx = 111.32 * Math.cos(p.lat * Math.PI / 180), ky = 110.574; let best = { d: Infinity };
  for (let i = 1; i < seg.pts.length; i++) {
    const a = seg.pts[i - 1], b = seg.pts[i];
    const ax = (a[1] - p.lng) * kx, ay = (a[0] - p.lat) * ky, bx = (b[1] - p.lng) * kx, by = (b[0] - p.lat) * ky;
    const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy; let u = l ? (-ax * dx - ay * dy) / l : 0; u = Math.max(0, Math.min(1, u));
    const d = Math.hypot(ax + u * dx, ay + u * dy);
    if (d < best.d) best = { d, i, t: seg.cum[i - 1] + u * (seg.cum[i] - seg.cum[i - 1]) };
  }
  return best;
}
function geoPathBetween(g, A, B) {
  const key = g + "|" + A.i + "|" + B.i;
  if (GEO_PATH_CACHE.has(key)) return GEO_PATH_CACHE.get(key);
  let out = [[A.lat, A.lng], [B.lat, B.lng]];
  if (!A.geoEst && !B.geoEst) {
    for (const seg of geoSegs(g)) {
      const pa = projectOnSeg(seg, A), pb = projectOnSeg(seg, B);
      if (pa.d > 0.08 || pb.d > 0.08 || Math.abs(pa.t - pb.t) < 1e-6) continue;
      const pointsBetween = (lo, hi) => seg.pts.filter((_, j) => seg.cum[j] > lo + 1e-6 && seg.cum[j] < hi - 1e-6);
      let mid;
      if (hv({ lat: seg.pts[0][0], lng: seg.pts[0][1] }, { lat: seg.pts[seg.pts.length - 1][0], lng: seg.pts[seg.pts.length - 1][1] }) < 0.08) {
        const total = seg.cum[seg.cum.length - 1], first = seg.pts[0], last = seg.pts[seg.pts.length - 1];
        const forward = pa.t < pb.t
          ? pointsBetween(pa.t, pb.t)
          : [...pointsBetween(pa.t, total), last, first, ...pointsBetween(0, pb.t)];
        const backward = pa.t > pb.t
          ? pointsBetween(pb.t, pa.t).reverse()
          : [...pointsBetween(0, pa.t).reverse(), first, last, ...pointsBetween(pb.t, total).reverse()];
        const pathLength = points => {
          const coords = [[A.lat, A.lng], ...points, [B.lat, B.lng]];
          return coords.slice(1).reduce((sum, point, i) => sum + hv(
            { lat: coords[i][0], lng: coords[i][1] },
            { lat: point[0], lng: point[1] }
          ), 0);
        };
        mid = pathLength(forward) <= pathLength(backward) ? forward : backward;
      } else {
        const lo = Math.min(pa.t, pb.t), hi = Math.max(pa.t, pb.t);
        mid = pointsBetween(lo, hi);
        if (pa.t > pb.t) mid.reverse();
      }
      out = [[A.lat, A.lng], ...mid, [B.lat, B.lng]]; break;
    }
  }
  GEO_PATH_CACHE.set(key, out); return out;
}
// Ordered geographic polyline for one route (RT entry) or an explicit hop list [{a,b,g}].
function geoRoutePath(hops) {
  const pts = [];
  hops.forEach(h => { const A = ST[h.a], B = ST[h.b]; if (!A || !B) return; const seg = geoPathBetween(h.g, A, B); (pts.length ? seg.slice(1) : seg).forEach(p => pts.push(p)); });
  return pts;
}

// ============================================================================
// 3. GEO MAP (OPENSTREETMAP + CONTINUOUS ORDERED STATION POLYLINES)
// ============================================================================
let MAP = null, GL, TL;
let GEO_TOOLTIP = null;
let GEO_TOOLTIP_STATION_ID = null;
const STATION_HIT_RADIUS = 22;
let GEO_VISIBLE_STATIONS = [];
const GEO_SHARED_TRACK_GROUPS = [
  ["4", "수인분당선"],
  ["경춘선", "경의선"],
  ["서해선", "경의선"],
  ["수인분당선", "경의선"]
];
const GEO_ADJACENT_LINES = new Map();
RT.forEach(route => {
  for (let i = 1; i < route.a.length; i++) {
    const key = `${Math.min(route.a[i - 1], route.a[i])}|${Math.max(route.a[i - 1], route.a[i])}`;
    if (!GEO_ADJACENT_LINES.has(key)) GEO_ADJACENT_LINES.set(key, new Set());
    GEO_ADJACENT_LINES.get(key).add(route.g);
  }
});

function geoSharedTrackKey(g, a, b) {
  const pair = `${Math.min(a, b)}|${Math.max(a, b)}`;
  const lines = GEO_ADJACENT_LINES.get(pair);
  if (!lines) return null;
  const group = GEO_SHARED_TRACK_GROUPS.find(members => members.includes(g) && members.every(line => lines.has(line)));
  return group ? `${group.slice().sort().join("|")}|${pair}` : null;
}

function geoBaseRouteRuns(filter) {
  const renderedSharedTracks = new Set(), runs = [];
  RT.forEach(route => {
    if ((filter !== "*" && route.g !== filter) || !D.L[route.g]) return;
    let hops = [];
    const flush = () => {
      if (hops.length) runs.push({ route, hops });
      hops = [];
    };
    for (let i = 1; i < route.a.length; i++) {
      const a = route.a[i - 1], b = route.a[i];
      const shared = filter === "*" ? geoSharedTrackKey(route.g, a, b) : null;
      if (shared && renderedSharedTracks.has(shared)) { flush(); continue; }
      if (shared) renderedSharedTracks.add(shared);
      hops.push({ a, b, g: route.g });
    }
    flush();
  });
  return runs;
}

function nearestGeoStation(point) {
  if (!MAP || !point) return null;
  let nearest = null, distance = STATION_HIT_RADIUS + 0.1;
  GEO_VISIBLE_STATIONS.forEach(s => {
    const p = MAP.latLngToContainerPoint([s.lat, s.lng]);
    const d = Math.hypot(p.x - point.x, p.y - point.y);
    if (d < distance) { nearest = s; distance = d; }
  });
  return nearest;
}

function selectGeoStation(e) {
  const s = nearestGeoStation(e.containerPoint);
  if (s) handleStationClick(s.i, false);
}

// Korean mode uses OSM's detailed local-language tiles. English mode uses Esri's global street tiles, which include
// Latin-script place labels at city scale in Korea. Esri has no usable Seoul tiles at closer zooms, so switch to OSM there
// rather than showing its "Map data not available" placeholder. The app-drawn station names and UI remain localized.
const TILE_OSM = { url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", sub: "abc", maxNativeZoom: 19,
  attr: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' };
const TILE_ESRI = { url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}", maxNativeZoom: 13,
  attr: 'Tiles &copy; Esri &mdash; Sources: Esri, HERE, Garmin, OpenStreetMap contributors' };
const TILE_SOURCES = { ko: TILE_OSM, en: TILE_ESRI };
const TILE_FALLBACK = { en: "ko" };
let TL_LANG = null, TL_PENDING = null, TL_TOKEN = 0;    // TL_PENDING / TL_TOKEN: only the newest language switch may change the base map
const TILE_DOWN = {};                                   // lang -> timestamp of the last failed attempt (retry after 60 s)
const tileLanguageForZoom = lang => lang === "en" && MAP && MAP.getZoom() > TILE_ESRI.maxNativeZoom ? "ko" : lang;
function cancelPendingTiles() { if (TL_PENDING) { try { MAP.removeLayer(TL_PENDING); } catch (e) {} TL_PENDING = null; } }
function setTiles(lang, force) {
  if (!MAP) return;
  const tileLang = tileLanguageForZoom(lang);
  const c = TILE_SOURCES[tileLang] || TILE_SOURCES.ko;
  // Compare the actual tile URL, not only the remembered language; zoom-based fallback can change providers.
  if (TL && !force && MAP.hasLayer(TL) && TL.__url === c.url) {
    TL_LANG = tileLang;
    if (TL_PENDING) { cancelPendingTiles(); TL_TOKEN++; }
    return;
  }
  if (TILE_DOWN[tileLang] && Date.now() - TILE_DOWN[tileLang] < 60000 && !force) return;
  cancelPendingTiles();
  const old = TL, token = ++TL_TOKEN;
  const opts = { maxZoom: 19, maxNativeZoom: c.maxNativeZoom, attribution: c.attr };
  if (c.sub) opts.subdomains = c.sub;
  const next = L.tileLayer(c.url, opts);
  next.__lang = tileLang; next.__url = c.url;
  let errors = 0, loaded = false, done = false;
  const finish = ok => {
    if (done) return; done = true;
    if (TL_PENDING === next) TL_PENDING = null;
    if (token !== TL_TOKEN) { try { MAP.removeLayer(next); } catch (e) {} return; }       // a newer language switch superseded this one
    if (ok) { if (old && old !== next) MAP.removeLayer(old); TL = next; TL_LANG = tileLang; return; }
    MAP.removeLayer(next); TILE_DOWN[tileLang] = Date.now();
    if (TL === next) { TL = null; TL_LANG = null; }
    toast(t(tileLang === "ko" ? "Korean map tiles are unavailable; keeping the current map. Station labels are still in the selected language." : "English map tiles are unavailable; keeping the current map. Station labels are still in the selected language."), 4200);
    const fb = TILE_FALLBACK[tileLang];
    if (!TL && fb && fb !== tileLang) setTiles(fb, true);   // nothing on screen yet: use the fallback provider rather than a blank map
  };
  next.on("load", () => { loaded = true; finish(true); });
  next.on("tileerror", () => { if (!loaded && ++errors >= 4) finish(false); });
  if (!old) TL = next, TL_LANG = lang; else TL_PENDING = next;   // first paint is shown at once; later switches keep the old layer until the new one has loaded
  next.addTo(MAP);
}
const tiles = () => setTiles(S.lang, true);             // used by the theme toggle

function rebuildGeoSelect() {
  const sel = $("#gl"); if (!sel) return;
  const keep = sel.value || "*";
  sel.querySelectorAll("option:not([value='*'])").forEach(o => o.remove());
  LO.forEach(g => sel.insertAdjacentHTML("beforeend", `<option value="${g}">${esc(S.lang === "ko" ? D.L[g].k + " · " + D.L[g].e : D.L[g].e + " · " + D.L[g].k)}</option>`));
  sel.value = keep;
}
function initGeo() {
  if (MAP) { setTimeout(() => MAP.invalidateSize(), 80); return; }
  MAP = L.map("map").setView([37.5547, 126.9707], 11);
  const mapContainer = MAP.getContainer?.();
  if (mapContainer) mapContainer.addEventListener("mouseleave", closeGeoTooltip);
  if (typeof MAP.on === "function") {
    MAP.on("movestart zoomstart dragstart", closeGeoTooltip);
    MAP.on("mousemove", e => {
      if (e.originalEvent?.target?.closest?.(".leaflet-control")) {
        closeGeoTooltip();
        return;
      }
      const nearest = nearestGeoStation(e.containerPoint);
      if (!nearest) {
        closeGeoTooltip();
        return;
      }
      const f = $("#gl")?.value || "*";
      showGeoTooltip(nearest, f !== "*" ? f : null, [nearest.lat, nearest.lng]);
    });
    MAP.on("zoomend", () => {
      if (S.lang === "en" && MAP.getZoom() > TILE_ESRI.maxNativeZoom && TL_LANG === "en") {
        toast(t("Close-up basemap labels use the local map language; English app labels remain active."), 4200);
      }
      setTiles(S.lang);
    });
  }
  L.control.scale({ imperial: false }).addTo(MAP);
  setTiles(S.lang);
  GL = L.layerGroup().addTo(MAP);

  rebuildGeoSelect();
  $("#gl").onchange = drawGeo;
  $("#loc").onclick = () => navigator.geolocation && navigator.geolocation.getCurrentPosition(p => {
    let b = null, m = 1e9;
    ST.forEach(s => {
      const d = hv(s, { lat: p.coords.latitude, lng: p.coords.longitude });
      if (d < m) { m = d; b = s; }
    });
    if (b) { MAP.setView([b.lat, b.lng], 14); handleStationClick(b.i, false); }
  });
  drawGeo();
}

function geoTooltipHTML(s, lineFilter) {
  const base = tipHTML(s, lineFilter);
  return s.geoEst ? `${base}<br><i>${esc(t("≈ approximate position"))}</i>` : base;
}

function ensureGeoTooltip() {
  if (!MAP || typeof L.tooltip !== "function") return null;
  if (!GEO_TOOLTIP) {
    GEO_TOOLTIP = L.tooltip({ direction: "top", offset: [0, -8], opacity: 0.96, className: "geo-station-tooltip" });
  }
  return GEO_TOOLTIP;
}

function showGeoTooltip(s, lineFilter, latlng) {
  if (!MAP || !s) return;
  preview(s.i);
  const tip = ensureGeoTooltip();
  if (!tip) return;
  const pos = latlng || [s.lat, s.lng];
  if (GEO_TOOLTIP_STATION_ID !== s.i || !MAP.hasLayer(tip)) {
    tip.setContent(geoTooltipHTML(s, lineFilter));
    GEO_TOOLTIP_STATION_ID = s.i;
  }
  tip.setLatLng(pos);
  if (!MAP.hasLayer(tip)) MAP.addLayer(tip);
}

function closeGeoTooltip() {
  GEO_TOOLTIP_STATION_ID = null;
  if (MAP && GEO_TOOLTIP && MAP.hasLayer(GEO_TOOLTIP)) {
    MAP.removeLayer(GEO_TOOLTIP);
  }
  unpreview();
}

function drawGeo() {
  if (!MAP) return;
  closeGeoTooltip();
  GL.clearLayers();
  const f = $("#gl").value;

  // Shared rail corridors render once in All Lines mode; line-specific filters retain their own route styling.
  geoBaseRouteRuns(f).forEach(({ route: r, hops }) => {
    const pts = geoRoutePath(hops);
    if (pts.length > 1) L.polyline(pts, { color: LC(r.g), weight: f === "*" ? 3.5 : 5.5, opacity: S.route ? 0.45 : 0.88, lineJoin: "round", lineCap: "round", interactive: false }).addTo(GL);
  });

  if (S.route && S.route.length > 1) {
    const m0 = S.routeMeta;
    const hops = (m0 && m0.hops && m0.hops.length) ? m0.hops : S.route.slice(1).map((b, k) => ({ a: S.route[k], b, g: (ST[b].ln.find(x => ST[S.route[k]].ln.includes(x))) }));
    const ll = geoRoutePath(hops.filter(h => h.g));
    if (ll.length > 1) {
      const o = { lineCap: "round", lineJoin: "round", interactive: false };
      L.polyline(ll, { ...o, color: "#0f172a", weight: 17, opacity: 0.3 }).addTo(GL);
      L.polyline(ll, { ...o, color: "#ffffff", weight: 13, opacity: 0.97 }).addTo(GL);
      L.polyline(ll, { ...o, color: "#e11d2e", weight: 6, opacity: 1 }).addTo(GL);
    }
    const pin = (idx, color, label, tip) => {
      const s = ST[idx]; if (!s || !Number.isFinite(s.lat)) return;
      L.marker([s.lat, s.lng], { zIndexOffset: 1000, interactive: false, keyboard: false, icon: L.divIcon({ className: "rt-pin-wrap", html: `<div class="rt-pin" style="background:${color}">${label}</div>`, iconSize: [30, 30], iconAnchor: [15, 15] }) })
        .addTo(GL).bindTooltip(tip + ": " + esc(dname(s, null)));
    };
    const m = S.routeMeta || { origin: S.route[0], dest: S.route[S.route.length - 1], transfers: [] };
    (m.transfers || []).forEach(i => pin(i, "#f59e0b", "↔", "Transfer"));
    pin(m.origin, "#16a34a", "A", "Origin");
    pin(m.dest, "#dc2626", "B", "Destination");
  }

  let n = 0;
  // Stations on the displayed route are drawn LAST (on top) and slightly larger, so they stay selectable even when the
  // route is zoomed out and neighbouring markers overlap.
  const onRoute = new Set(S.route || []);
  const rm = S.routeMeta || {};
  const rank = i => (i === rm.origin || i === rm.dest) ? 3 : (rm.transfers || []).includes(i) ? 2 : onRoute.has(i) ? 1 : 0;   // start/end on top
  const ordered = ST.slice().sort((a, b) => rank(a.i) - rank(b.i));
  GEO_VISIBLE_STATIONS = [];
  ordered.forEach(s => {
    if (f !== "*" && !s.ln.includes(f)) return;
    n++;
    GEO_VISIBLE_STATIONS.push(s);
    const h = hub(s);
    const hit = L.circleMarker([s.lat, s.lng], {
      radius: STATION_HIT_RADIUS,
      stroke: false,
      fillColor: "#000",
      fillOpacity: 0.001,
      interactive: true,
      keyboard: false,
      className: "geo-hit-target"
    }).addTo(GL);
    hit.on("click", selectGeoStation);
    hit.on("mouseover", e => {
      const nearest = nearestGeoStation(e.containerPoint);
      if (nearest) showGeoTooltip(nearest, f !== "*" ? f : null, [nearest.lat, nearest.lng]);
    });
    hit.on("mouseout", closeGeoTooltip);
    const m = L.circleMarker([s.lat, s.lng], {
      sid: s.i,
      radius: onRoute.has(s.i) ? 8 : h ? 6.5 : 4,
      color: s === S.sel ? "#f85149" : "#111",
      weight: s === S.sel ? 3 : h ? 2 : s.geoEst ? 1.5 : 1,
      dashArray: s.geoEst ? "2 2" : null,
      fillColor: h ? "#fff" : LC(s.ln[0]),
      fillOpacity: s.geoEst ? 0.55 : 1
    }).addTo(GL);
    m.on("click", selectGeoStation);
    m.on("mouseover", () => showGeoTooltip(s, f !== "*" ? f : null, [s.lat, s.lng]));
    m.on("mouseout", closeGeoTooltip);
  });
  renderRouteSummary();
  $("#gcnt").textContent = t("{n} stations · {v} verified", { n, v: GEO_TRUST.verified });
}

// ============================================================================
// 4. LINES TAB (CONNECTED TRUNKS & BRANCHES)
// ============================================================================
// ---- Character-length filter: counting rules ----
// Text inside parentheses (and the parentheses themselves) is ignored: "이수(총신대입구)" -> "이수" (2).
// Only the COUNT changes; the displayed name is untouched.
//   Korean : the Korean station name, spaces ignored.
//   English: the English station name, LETTERS ONLY (spaces, punctuation, digits and "&" are ignored):
//            "Dongdaemun History & Culture Park" -> 29 letters.
const nameForLength = name => String(name).replace(/\s*[(（][^)）]*[)）]/g, "");
const countLen = (name, mode) => {
  const base = nameForLength(name);
  return mode === "ko" ? base.replace(/\s/g, "").length : (base.match(/\p{L}/gu) || []).length;
};
const cl = (s, g) => { const n = dnames(s, g); return S.lines.cl === "ko" ? countLen(n.ko, "ko") : countLen(n.en, "en"); };
function officialSegmentDistance(g, a, b) {
  if (!g || !a || !b || !a.cd[g] || !b.cd[g]) return null;
  const [from, to] = [a.cd[g], b.cd[g]].sort();
  const key = `${g}|${from}|${to}`;
  const distance = TT.dist[key] || (TT.ride[key] && TT.ride[key][1]);
  return Number.isFinite(distance) && distance > 0 ? distance : null;
}
function areAdjacentOnLine(g, a, b) {
  return RT.some(route => {
    if (route.g !== g) return false;
    for (let i = 0; i < route.a.length - 1; i++) {
      if ((route.a[i] === a.i && route.a[i + 1] === b.i) || (route.a[i] === b.i && route.a[i + 1] === a.i)) return true;
    }
    return route.loop && route.id !== "6l" && route.a.length > 1
      && ((route.a[0] === a.i && route.a[route.a.length - 1] === b.i) || (route.a[0] === b.i && route.a[route.a.length - 1] === a.i));
  });
}
function adjacentOfficialDistance(a, b) {
  const g = a.ln.find(line => b.ln.includes(line) && areAdjacentOnLine(line, a, b));
  if (!g) return null;
  const km = officialSegmentDistance(g, a, b);
  return km == null ? null : { g, km };
}
function lineDistanceHTML(g, a, b) {
  const km = officialSegmentDistance(g, a, b);
  return km == null ? "" : `<div class="line-distance" aria-label="${esc(t("Official"))} ${km.toFixed(1)} km">↓ ${km.toFixed(1)} km <span>✅ ${t("Official")}</span></div>`;
}

// The longest station name per counting language, calculated from the loaded dataset (nothing is hard-coded).
// Every name a station can show is considered: its default name plus each line-specific display name.
function computeLengthStats() {
  const out = { ko: { max: 0, name: "", i: -1 }, en: { max: 0, name: "", i: -1 }, stations: ST.length };
  for (const s of ST) {
    for (const n of [dnames(s, null), ...allDisplayNames(s)]) {
      const k = countLen(n.ko, "ko"), e = countLen(n.en, "en");
      if (k > out.ko.max) out.ko = { max: k, name: n.ko, i: s.i };
      if (e > out.en.max) out.en = { max: e, name: n.en, i: s.i };
    }
  }
  return out;
}
let LEN_STATS = computeLengthStats();
console.log(`[length-filter] longest station name computed from ${LEN_STATS.stations} stations: Korean = ${LEN_STATS.ko.max} ("${LEN_STATS.ko.name}"), English = ${LEN_STATS.en.max} ("${LEN_STATS.en.name}"); the "6+" dropdown lists 6..${LEN_STATS[S.lines.cl].max} for the current counting language (${S.lines.cl}).`);
// All Lines view has no single line, so a station's line-specific names are treated as "name variants":
// its default name plus every display name it has on a line (e.g. 총신대입구 and 이수(총신대입구)).
// A station matches a length filter when ANY of its variants has that length, and the matching variant is the one shown.
const nameVariants = s => {
  const out = [{ ...dnames(s, null), g: null }];
  for (const n of allDisplayNames(s)) if (!out.some(v => v.ko === n.ko && v.en === n.en)) out.push({ ko: n.ko, en: n.en, g: n.g });
  return out;
};
const ALL_LINES_PREFERRED_VARIANTS = { "총신대입구": "7" };
const variantLen = v => (S.lines.cl === "ko" ? countLen(v.ko, "ko") : countLen(v.en, "en"));
// g = the line being browsed (line-specific names/colour); in All Lines g is null and v is the chosen name variant.
const lineRow = (s, g, cls = "", v = null) => {
  const n = v || dnames(s, g), len = v ? variantLen(v) : cl(s, g);
  const usage = ridershipFor(s);
  const usageText = usage
    ? `${ridersPerDay(usage)}${hasPartialCoverage(usage) ? ` · ${t("Partial")}` : ""}`
    : `${t("No official ridership data")} · ${t("Hourly ridership data unavailable")}`;
  const peakText = usage && hasHourlyRidership(usage)
    ? `${t("Peak")}: ${formatHourRange(usage.peakHour)}`
    : usage ? t("Hourly ridership data unavailable") : "";
  const intervals = lineIntervalHTML(s, g);
  return `<div class="row ${cls}" data-i="${s.i}" role="button" tabindex="0"><div class="trk" style="--c:${LC(g || s.ln[0])}"><b class="${hub(s) ? "h" : ""}"></b></div><div style="flex:1;min-width:0">${nameHTML(n.ko, n.en)} <span class="mu">${len}${S.lang === "ko" ? "자" : ""}</span><br><span class="line-ridership">${esc(usageText)}${peakText ? `<br>${esc(peakText)}` : ""}</span>${intervals}<br>${bdg(s)}</div></div>`;
};

function lineIntervalHTML(s, g) {
  const lines = g ? [g] : s.ln;
  const items = lines.map(line => {
    const dayData = intervalDayData(s, line, "DAY");
    const lineLabel = g ? "" : `${esc(LN(line))}: `;
    if (!dayData) return `${lineLabel}${esc(t("Unavailable in supplied timetable"))}`;
    const values = INTERVAL_DIRECTIONS
      .filter(direction => dayData[direction])
      .map(direction => `${esc(t(direction))} ${esc(intervalText(dayData[direction].morning))}`);
    return `${lineLabel}${values.length ? values.join(" / ") : esc(t("Unavailable in supplied timetable"))}`;
  });
  return `<span class="line-interval"><b>${t("Weekday AM")}</b>: ${items.join(" · ")}</span>`;
}

function drawLines() {
  const g = S.lines.g, A = !!S.lines.all;          // A = "All Lines" mode (g is then only the line to return to)
  const allTile = `<button data-g="*" class="${A ? "on" : ""}" aria-pressed="${A}" style="text-align:left;display:flex;gap:8px;align-items:center">
    <span class="bd" style="background:#0284c7;min-width:26px;text-align:center">🌐</span>
    <span style="min-width:0"><b style="font-size:12px">${t("All Lines")}</b><br><span class="mu">${t("{n} stations",{n:ST.length})}</span></span>
  </button>`;
  $("#lgrid").innerHTML = allTile + LO.map(k => `<button data-g="${k}" class="${!A && g === k ? "on" : ""}" style="text-align:left;display:flex;gap:8px;align-items:center">
    <span class="bd" style="background:${LC(k)};min-width:26px;text-align:center">${/^\d$/.test(k) ? k : k.slice(0, 3)}</span>
    <span style="min-width:0"><b style="font-size:12px">${LN(k)}</b><br><span class="mu">${t("{n} stations",{n:GS[k].length})}</span></span>
  </button>`).join("");

  const q = S.lines.q.trim().toLowerCase();
  const chosen = new Map();                         // All Lines: station index -> the name variant that satisfied the length filter
  const lineNameFor = s => A ? (chosen.get(s.i) || dnames(s, null)) : dnames(s, g);
  const sortStations = (a, b) => {
    const mode = S.lines.so;
    if (mode === "en" || mode === "ko") return lineNameFor(a)[mode].localeCompare(lineNameFor(b)[mode], mode);
    if (mode === "longest" || mode === "shortest") {
      const field = S.lines.cl;
      const delta = countLen(lineNameFor(a)[field], field) - countLen(lineNameFor(b)[field], field);
      return (mode === "longest" ? -delta : delta) || a.i - b.i;
    }
    if (mode === "ridership-high" || mode === "ridership-low") {
      const x = ridershipFor(a), y = ridershipFor(b);
      if (!x || !y) return !x && !y ? a.i - b.i : x ? -1 : 1;
      const delta = x.dailyRidership - y.dailyRidership;
      return (mode === "ridership-high" ? -delta : delta) || a.i - b.i;
    }
    return 0;
  };
  const m = S.lines.len, lenOk = L => (m === "6+" ? L === S.lines.lenN : (m === "all" || L === +m));   // "6+" = exactly the length picked in the dropdown (6 … longest name)
  const matchFn = s => {
    if (S.lines.tr && !hub(s)) return false;
    if (A) {
      const variants = nameVariants(s);
      const preferredLine = m === "all" && S.lines.cl === "en" ? ALL_LINES_PREFERRED_VARIANTS[s.ko] : null;
      const preferred = preferredLine && variants.find(x => x.g === preferredLine);
      const v = preferred || variants.find(x => lenOk(variantLen(x)));
      if (!v) return false;
      chosen.set(s.i, v);
    }
    else if (!lenOk(cl(s, g))) return false;
    return !q || s.ko.includes(q) || s.en.toLowerCase().includes(q) || allDisplayNames(s).some(n => n.ko.includes(q) || n.en.toLowerCase().includes(q)) || s.ln.some(k => D.L[k].k.toLowerCase().includes(q) || D.L[k].e.toLowerCase().includes(q));
  };

  // "6+" opens an exact-length dropdown whose range is generated from the data: 6 … longest name for the counting language.
  const lenMax = Math.max(6, LEN_STATS[S.lines.cl].max);
  S.lines.lenN = Math.min(lenMax, Math.max(6, S.lines.lenN | 0));    // keep the selection valid when the counting language (and so the maximum) changes
  const lenSelect = S.lines.len === "6+"
    ? `<select id="len-sel" aria-label="${esc(t("Exact length (6–{max})", { max: lenMax }))}" title="${esc(t("Exact length (6–{max})", { max: lenMax }))}">${Array.from({ length: lenMax - 5 }, (_, k) => k + 6).map(n => `<option value="${n}"${n === S.lines.lenN ? " selected" : ""}>${n}</option>`).join("")}</select>`
    : "";
  $("#lens").innerHTML = ["all", "2", "3", "4", "5", "6+"].map(x => `<button data-len="${x}" class="${S.lines.len == x ? "on" : ""}">${x === "all" ? t("All") : x === "6+" ? t("6+ letters") : t("{n} letters",{n:x})}</button>${x === "6+" ? lenSelect : ""}`).join("");
  $("#lban").innerHTML = A
    ? `<span class="bd" style="background:#0284c7">🌐</span> <b>${t("All Lines")}</b> <span class="mu">· ${t("{n} stations",{n:ST.length})}</span>`
    : `<span class="bd" style="background:${LC(g)}">${LN(g)}</span> <b>${esc(S.lang === "ko" ? D.L[g].e : D.L[g].k)}</b> <span class="mu">${t("{n} stops",{n:GS[g].length})}${D.L[g].x ? " · " + t("express service") : ""}</span>`;

  // Group into connected Trunk & Branch sections in route order
  const branches = RT.filter(r => r.g === g);
  let totalShown = 0;
  const shownIds = new Set();    // a junction station (e.g. 성수, 신도림) is listed under its trunk AND its branch but is ONE station

  if (A) {
    // Whole network: ST holds each physical station exactly once (a transfer station is ONE record that belongs to several lines),
    // so filtering ST directly guarantees no duplicates. "Route order" here is network order: Line 1 first, then 2, 3 … following
    // each line's own order, each station listed at its first appearance. The track line is meaningless across lines, so use the flat style.
    const f = ST.filter(matchFn);
    totalShown = f.length;
    if (S.lines.so !== "o") f.sort(sortStations);
    $("#lst").classList.add("flat");
    $("#lst").innerHTML = f.map((s, i) => {
      const next = f[i + 1], adjacent = next && adjacentOfficialDistance(s, next);
      return lineRow(s, null, "", lineNameFor(s)) + (S.lines.so === "o" && adjacent ? lineDistanceHTML(adjacent.g, s, next) : "");
    }).join("") || `<div class="mu" style="padding:30px;text-align:center">${t("No stations match.")}</div>`;
  } else if (S.lines.so === "o" || S.lines.so.startsWith("ridership-")) {
    $("#lst").classList.remove("flat");
    $("#lst").innerHTML = branches.map(br => {
      const sts = br.a.map(i => ST[i]).filter(matchFn);
      if (S.lines.so !== "o") sts.sort(sortStations);
      sts.forEach(s => shownIds.add(s.i));
      if (!sts.length) return "";
      const title = S.lang === "ko" ? br.label.ko : br.label.en;
      const rows = sts.map((s, idx) => {
        const next = sts[idx + 1], pos = br.a.indexOf(s.i);
        const distance = S.lines.so === "o" && next && br.a[pos + 1] === next.i ? lineDistanceHTML(g, s, next) : "";
        return lineRow(s, g, idx === 0 ? "first" : idx === sts.length - 1 ? "last" : "") + distance;
      }).join("");
      return `<div class="branch-hdr" style="--c:${LC(g)}"><span>${title}</span><span class="mu">${t("{n} stations",{n:sts.length})}</span></div>${rows}`;
    }).join("") || `<div class="mu" style="padding:30px;text-align:center">${t("No stations match.")}</div>`;
    totalShown = shownIds.size;
  } else {
    const f = GS[g].map(i => ST[i]).filter(matchFn);
    totalShown = f.length;
    f.sort(sortStations);
    $("#lst").classList.add("flat");
    $("#lst").innerHTML = f.map(s => lineRow(s, g)).join("");
  }
  $("#fcnt").textContent = t("{n} stations",{n:totalShown});
}

$("#lgrid").onclick = e => {
  const b = e.target.closest("[data-g]"); if (!b) return;
  if (b.dataset.g === "*") S.lines.all = 1;                       // All Lines; S.lines.g is kept so choosing a line again is one click
  else { S.lines.g = b.dataset.g; S.lines.all = 0; }
  drawLines();
};
$("#lens").onclick = e => { const b = e.target.closest("[data-len]"); if (b) { S.lines.len = b.dataset.len; drawLines(); } };
$("#lens").onchange = e => {
  const sel = e.target.closest("#len-sel"); if (!sel) return;
  S.lines.lenN = +sel.value; drawLines();
  const again = $("#len-sel"); if (again) again.focus();             // drawLines re-renders the row; keep keyboard focus where the user was
};
$("#so").onchange = e => { S.lines.so = e.target.value; drawLines(); };
$("#cl").onchange = e => { S.lines.cl = e.target.value; drawLines(); };
$("#lf").oninput = e => { S.lines.q = e.target.value; drawLines(); };
$("#tr").onchange = e => { S.lines.tr = e.target.checked ? 1 : 0; drawLines(); };
$("#lst").addEventListener("click", e => { const r = e.target.closest("[data-i]"); if (r) select(+r.dataset.i); });
$("#lst").addEventListener("mouseover", e => { const r = e.target.closest("[data-i]"); if (r) preview(+r.dataset.i); });
$("#lst").addEventListener("mouseout", e => { if (e.target.closest("[data-i]")) unpreview(); });

// ============================================================================
// 5. ROUTE PLANNER & STATION PICKER MODAL (TYPING / LINE LIST / PICK ON MAP)
// ============================================================================
const SPD = { "GTX-A": 75, "공항철도": 70, "신분당선": 48, "경의선": 42, "수인분당선": 42, "경춘선": 42, "경강선": 42, "4": 36, "9": 36, "1": 36 };

const ROUTE_DATA_WARNINGS = [];
function validRouteStationIndex(i) {
  const s = Number.isInteger(i) ? ST[i] : null;
  return !!s && Number.isFinite(s.lat) && Number.isFinite(s.lng) && s.lat >= -90 && s.lat <= 90 && s.lng >= -180 && s.lng <= 180;
}
function plan(a, b, pri, ex) {
  if (!validRouteStationIndex(a) || !validRouteStationIndex(b)) {
    ROUTE_DATA_WARNINGS.push({type:"invalid-endpoint", from:a, to:b});
    return null;
  }
  const ride = (g, km) => ((km * 1.25) / ((ex === "x" && SPD[g]) || (["우이신설경전철", "의정부경전철", "용인경전철", "김포도시철도", "신림선"].includes(g) ? 26 : 32))) * 60 + 0.6;
  const adj = {}, add = (u, v, c, t) => { (adj[u] = adj[u] || []).push([v, c, t]); };
  RT.forEach(r => {
    if (!r || typeof r !== "object") { ROUTE_DATA_WARNINGS.push({type:"invalid-route-record"}); return; }
    if (!Array.isArray(r.a)) { ROUTE_DATA_WARNINGS.push({type:"invalid-route-stations", route:r.id}); return; }
    const A = r.a;
    if (!D.L[r.g]) { ROUTE_DATA_WARNINGS.push({type:"unknown-line", route:r.id, line:r.g}); return; }
    for (let i = 0; i < A.length - 1; i++) {
      if (!validRouteStationIndex(A[i]) || !validRouteStationIndex(A[i + 1])) {
        ROUTE_DATA_WARNINGS.push({type:"invalid-station-reference", route:r.id, index:i, from:A[i], to:A[i+1]});
        continue;
      }
      if (A[i] !== A[i + 1]) {
        const km = hv(ST[A[i]], ST[A[i + 1]]), t = ride(r.g, km);
        if (!Number.isFinite(km)) { ROUTE_DATA_WARNINGS.push({type:"invalid-distance", route:r.id, index:i}); continue; }
        add(A[i] + "|" + r.id, A[i + 1] + "|" + r.id, t, { k: "r", km, t, r, a: A[i], b: A[i + 1] });
        add(A[i + 1] + "|" + r.id, A[i] + "|" + r.id, t, { k: "r", km, t, r, a: A[i + 1], b: A[i] });
      }
    }
    if (r.loop && r.id !== "6l" && A.length > 1) {
      const u = A[A.length - 1], v = A[0];
      if (validRouteStationIndex(u) && validRouteStationIndex(v)) {
        const km = hv(ST[u], ST[v]), t = ride(r.g, km);
        if (Number.isFinite(km))
        add(u + "|" + r.id, v + "|" + r.id, t, { k: "r", km, t, r, a: u, b: v });
        add(v + "|" + r.id, u + "|" + r.id, t, { k: "r", km, t, r, a: v, b: u });
      } else ROUTE_DATA_WARNINGS.push({type:"invalid-loop-endpoint", route:r.id, from:u, to:v});
    }
  });
  ST.filter(s => validRouteStationIndex(s.i)).forEach(s => {
    const rs = RT.filter(r => r && Array.isArray(r.a) && r.a.includes(s.i) && D.L[r.g]);
    rs.forEach(r1 => rs.forEach(r2 => {
      if (r1 === r2) return;
      const same = r1.g === r2.g, w = same ? 0.2 : WALK(s), c = same ? 0.2 : w + (pri === "t" ? 18 : 4);
      add(s.i + "|" + r1.id, s.i + "|" + r2.id, c, { k: "t", w: same ? 0 : w, s, g1: r1.g, g2: r2.g });
    }));
  });
  const dist = {}, prev = {}, done = new Set();
  RT.filter(r => r.a.includes(a)).forEach(r => (dist[a + "|" + r.id] = 0));
  let end = null;
  for (;;) {
    let bk = null, bv = 1e9;
    for (const k in dist) if (!done.has(k) && dist[k] < bv) { bv = dist[k]; bk = k; }
    if (!bk) break;
    done.add(bk);
    if (+bk.split("|")[0] === b) { end = bk; break; }
    (adj[bk] || []).forEach(([v, c, t]) => {
      if (!done.has(v) && (dist[v] == null || bv + c < dist[v])) { dist[v] = bv + c; prev[v] = [bk, t]; }
    });
  }
  if (!end) return null;
  const edges = [];
  for (let k = end; prev[k]; k = prev[k][0]) edges.unshift(prev[k][1]);
  return edges;
}

function summarizeRoute(a, E, b) {
  let km = 0, tr = 0, walk = 0, min = 0, stops = 0;
  const gs = new Set(), SG = [], path = [a.i], hops = [];
  E.forEach(e => {
    if (e.k === "r") {
      km += e.km; min += e.t; stops++; gs.add(e.r.g); path.push(e.b); hops.push({ a: e.a, b: e.b, g: e.r.g });
      const last = SG[SG.length - 1];
      if (last && !last.t && last.g === e.r.g) { last.to = e.b; last.c++; }
      else SG.push({ g: e.r.g, from: e.a, to: e.b, c: 1 });
    } else if (e.g1 !== e.g2) {
      tr++; walk += e.w; SG.push({ t: 1, s: e.s, w: e.w, g1: e.g1, g2: e.g2 });
    }
  });
  const out = { km, tr, walk, min, stops, gs, SG, path, hops };
  // Travel-time breakdown (exact / derived / estimated - see route-engine.js). Absent only for edges from the original plan().
  if (window.RouteEngine && E.some(e => e.sec != null)) out.time = RouteEngine.timing(E);
  return out;
}

// Transfer label uses each line's own naming when they differ (e.g. 총신대입구(이수) → 이수(총신대입구)).
function stepStation(s, g1, g2) {
  const a = dnames(s, g1), b = dnames(s, g2);
  if (a.ko === b.ko && a.en === b.en) return bi(a.en, a.ko);
  return S.lang === "ko" ? `${a.ko} → ${b.ko}` : `${a.en} → ${b.en} (${a.ko} → ${b.ko})`;
}
const snm = (s, g) => { const n = dnames(s, g); return bi(n.en, n.ko); };   // "Seoul Station (서울역)" / "서울역"
// ---------------------------------------------------------------------------
// Travel-time presentation. Times come from route-engine.js (official data first; see travel-times.js).
// ---------------------------------------------------------------------------
const fmtMin = n => (S.lang === "ko" ? `${n}분` : `${n} min`);
const fmtKm = (km, approx) => `${approx ? "≈ " : ""}${km.toFixed(1)} km`;
const routeLabel = r => t(r.label);
// "Where does this time come from?" - one short line, always honest about exact vs derived vs estimated data.
function timeBasisText(time) {
  const B = time.basis, parts = [];
  if (!B.derived && !B.estimated) parts.push(`✅ ${t("Official running times for all {n} segments", { n: B.segments })}`);
  else {
    const rest = [];
    if (B.derived) rest.push(t("{n} derived from official distances", { n: B.derived }));
    if (B.estimated) rest.push(t("{n} estimated from station positions", { n: B.estimated }));
    parts.push(`${B.official ? "🟡" : "🟠"} ${t("Official running times for {o} of {n} segments", { o: B.official, n: B.segments })}; ${rest.join(", ")}`);
  }
  if (B.transfers) parts.push(B.transfersDefault
    ? t("Transfers: {o} official, {d} default time", { o: B.transfersOfficial, d: B.transfersDefault })
    : t("Transfers: all {o} official", { o: B.transfersOfficial }));
  return parts.join(" · ");
}
const timeCaveat = () => t("Estimated time = official running times + about {s} s standing at each intermediate station + transfer walking + about {w} s waiting for the connecting train. Waiting for the first train is not included, and this is not real-time information.", { s: RouteEngine.config.dwellSeconds, w: RouteEngine.config.transferWaitSeconds });
// Difference to the fastest route, so the options can be compared at a glance.
function diffText(route, fastest) {
  if (!route.time || !fastest || !fastest.time || route === fastest) return "";
  const parts = [], dm = route.time.totalMin - fastest.time.totalMin, dt = route.tr - fastest.tr, dk = route.km - fastest.km;
  parts.push(dm === 0 ? t("same time") : dm > 0 ? t("+{n} min", { n: dm }) : t("−{n} min", { n: -dm }));
  parts.push(dt === 0 ? t("same transfers")
    : dt > 0 ? t(dt === 1 ? "{n} more transfer" : "{n} more transfers", { n: dt })
    : t(dt === -1 ? "{n} fewer transfer" : "{n} fewer transfers", { n: -dt }));
  parts.push(`${dk >= 0 ? "+" : "−"}${Math.abs(dk).toFixed(1)} km`);
  return `${t("vs fastest")}: ${parts.join(" · ")}`;
}
function routeTopStation(route) {
  return [...new Set(route.path)]
    .map(i => ST[i])
    .filter(s => s && ridershipFor(s) && ridershipFor(s).rank != null)
    .sort((a, b) => ridershipFor(a).rank - ridershipFor(b).rank || a.i - b.i)[0] || null;
}
function routeRidershipStations(route) {
  return [...new Set(route.path)]
    .map(i => ST[i])
    .filter(s => s && ridershipFor(s))
    .sort((a, b) => ridershipFor(b).dailyRidership - ridershipFor(a).dailyRidership || a.i - b.i);
}
function routeLinePairs(route) {
  const pairs = new Map();
  (route.hops || []).forEach(hop => {
    if (!D.L[hop.g]) return;
    if (ST[hop.a]) pairs.set(`${hop.a}|${hop.g}`, { station: ST[hop.a], line: hop.g });
    if (ST[hop.b]) pairs.set(`${hop.b}|${hop.g}`, { station: ST[hop.b], line: hop.g });
  });
  if (!pairs.size && route.time && Array.isArray(route.time.legs)) {
    route.time.legs.filter(leg => leg.type === "ride").forEach(leg => {
      (leg.edges || []).forEach(edge => {
        if (ST[edge.a]) pairs.set(`${edge.a}|${leg.g}`, { station: ST[edge.a], line: leg.g });
        if (ST[edge.b]) pairs.set(`${edge.b}|${leg.g}`, { station: ST[edge.b], line: leg.g });
      });
    });
  }
  return [...pairs.values()];
}
function routeIntervalValues(route) {
  return routeLinePairs(route).flatMap(({ station, line }) => {
    const dayData = intervalDayData(station, line, "DAY");
    if (!dayData) return [];
    return INTERVAL_DIRECTIONS
      .filter(direction => dayData[direction])
      .map(direction => ({
        station,
        line,
        direction,
        record: dayData[direction].morning
      }))
      .filter(item => item.record && item.record.intervalCount > 0 && Number.isFinite(item.record.averageSeconds));
  });
}
function routeStationIntervalSummary(route, station) {
  const lines = [...new Set(routeLinePairs(route)
    .filter(pair => pair.station.i === station.i)
    .map(pair => pair.line))];
  if (!lines.length) return t("Unavailable in supplied timetable");
  return lines.map(line => {
    const dayData = intervalDayData(station, line, "DAY");
    if (!dayData) return `${LN(line)}: ${t("Unavailable in supplied timetable")}`;
    const values = INTERVAL_DIRECTIONS
      .filter(direction => dayData[direction])
      .map(direction => `${t(direction)} ${intervalText(dayData[direction].morning)}`);
    return `${LN(line)}: ${values.length ? values.join(" / ") : t("Unavailable in supplied timetable")}`;
  }).join(" · ");
}
function routeFrequencyHTML(route) {
  const values = routeIntervalValues(route).sort((a, b) => a.record.averageSeconds - b.record.averageSeconds);
  const major = routeRidershipStations(route).slice(0, 3);
  const best = values.length ? intervalText(values[0].record) : t("Unavailable in supplied timetable");
  const worst = values.length ? intervalText(values[values.length - 1].record) : t("Unavailable in supplied timetable");
  const stations = major.length
    ? major.map(station => esc(snm(station, station.ln[0]))).join(" · ")
    : t("No ridership data on this route.");
  return `<div class="rt-frequency">
    <b>🚇 ${t("Route Service Frequency")}</b>
    <div class="rt-frequency-grid"><span>${t("Best Interval")}<b>${esc(best)}</b></span><span>${t("Worst Interval")}<b>${esc(worst)}</b></span></div>
    <div class="rt-frequency-major"><b>${t("Major Stations")}:</b> ${stations}</div>
    <div class="mu">${t("Among available official timetable values for weekday morning peak on this route.")}</div>
  </div>`;
}
function routeRidershipChartHTML(route) {
  const stations = routeRidershipStations(route).slice(0, 5);
  if (!stations.length) return `<div class="mu hourly-unavailable">${t("Hourly ridership data unavailable")}</div>`;
  const max = Math.max(...stations.map(s => ridershipFor(s).dailyRidership));
  const labelWidth = 128, barStart = 136, barMax = 218, valueStart = 364, rowHeight = 23;
  const rows = stations.map((station, index) => {
    const data = ridershipFor(station), names = dnames(station, station.ln[0]);
    const label = S.lang === "ko" ? names.ko : names.en;
    const width = max > 0 ? data.dailyRidership / max * barMax : 0;
    const y = 16 + index * rowHeight;
    const title = `${snm(station, station.ln[0])} · ${ridersPerDay(data)}`;
    return `<g><title>${esc(title)}</title><text class="route-chart-label" x="${labelWidth}" y="${y + 11}" text-anchor="end">${esc(label)}</text><rect class="route-bar" data-station="${station.i}" data-value="${data.dailyRidership}" x="${barStart}" y="${y}" width="${width.toFixed(2)}" height="13" rx="3"></rect><text class="route-chart-value" x="${valueStart}" y="${y + 11}">${formatRiders(data.dailyRidership)}</text></g>`;
  }).join("");
  return `<div class="route-ridership-chart"><b>${t("Route ridership by station")}</b><svg viewBox="0 0 460 ${stations.length * rowHeight + 4}" role="img" aria-label="${esc(t("Route ridership by station"))}"><title>${esc(t("Route ridership by station"))}</title>${rows}</svg></div>`;
}
function routeRidershipSummaryHTML(route) {
  const top = routeTopStation(route);
  if (!top) return `<div class="rt-ridership mu">📊 ${t("No fully ranked ridership station on this route.")}</div>`;
  const data = ridershipFor(top), hourly = hasHourlyRidership(data);
  const peakHour = hourly ? formatHourRange(data.peakHour) : t("Hourly ridership data unavailable");
  const peakRiders = hourly ? `${formatRiders(data.peakHourRidership)} ${t("riders/day")}` : t("Hourly ridership data unavailable");
  return `<div class="rt-ridership">
    <div>📊 <span>${t("Highest Ridership Station")}</span> <b>${esc(snm(top, top.ln[0]))}</b> · #${data.rank}</div>
    <div class="rt-ridership-stats"><span>${t("Peak Hour")}<b>${esc(peakHour)}</b></span><span>${t("Peak Riders")}<b>${esc(peakRiders)}</b></span><span>${t("Route Importance")}<b>${esc(ridershipCategory(data) || t("Not ranked"))}</b></span></div>
  </div>`;
}
function routeRidershipDetailHTML(route) {
  const top = routeTopStation(route);
  if (!top) return `<div class="rd-ridership mu">${t("No fully ranked ridership station on this route.")}</div>`;
  const data = ridershipFor(top), hourly = hasHourlyRidership(data);
  const typicalInterval = routeStationIntervalSummary(route, top);
  return `<section class="rd-ridership">
    <b>${t("Highest Ridership Station")}</b>
    <div class="rd-ridership-grid">
      <span>${esc(snm(top, top.ln[0]))}<b>${ridersPerDay(data)}</b></span>
      <span>${t("Network Rank")}<b>#${data.rank}</b></span>
      <span>${t("Peak Hour")}<b>${hourly ? esc(formatHourRange(data.peakHour)) : t("Hourly ridership data unavailable")}</b></span>
      <span>${t("Peak Riders")}<b>${hourly ? `${formatRiders(data.peakHourRidership)} ${t("riders/day")}` : t("Hourly ridership data unavailable")}</b></span>
      <span>${t("Typical Interval (weekday AM)")}<b>${esc(typicalInterval)}</b></span>
    </div>
  </section>`;
}
// ---- external map links (origin / destination = the selected route's stations) ----
const mapName = (s, g) => { const n = dnames(s, g).ko.replace(/\s*\([^)]*\)/g, "").trim(); return /역$/.test(n) ? n : n + "역"; };
function externalLinks(route) {
  const hops = route.hops || [], a = ST[route.path[0]], b = ST[route.path[route.path.length - 1]];
  if (!a || !b) return "";
  const fl = hops.length ? hops[0].g : null, ll = hops.length ? hops[hops.length - 1].g : null;
  const google = `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(mapName(a, fl))}&destination=${encodeURIComponent(mapName(b, ll))}&travelmode=transit`;
  const kakao = `https://m.map.kakao.com/scheme/route?sp=${a.lat},${a.lng}&ep=${b.lat},${b.lng}&by=publictransit`;
  const naver = `nmap://route/public?slat=${a.lat}&slng=${a.lng}&sname=${encodeURIComponent(mapName(a, fl))}&dlat=${b.lat}&dlng=${b.lng}&dname=${encodeURIComponent(mapName(b, ll))}&appname=${encodeURIComponent(location.hostname || "seoul-metro-hub")}`;
  // Naver only documents an app link (no web directions URL), so it is offered on phones/tablets only.
  const touchDevice = isMobile() || (window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
  const naverBtn = touchDevice ? `<a class="lk" id="rt-naver" href="${naver}">${t("🟩 Open in Naver Map (app)")}</a>` : "";
  return `<div class="rd-links">${lnk(google, t("🗺️ Open in Google Maps"))}${lnk(kakao, t("🟨 Open in Kakao Map"))}${naverBtn}</div>`;
}

function routeOptionHTML(route, a, b, index, selected, fastest) {
  const rides = route.SG.filter(x => !x.t), T = route.time;
  const steps = (T ? T.legs : route.SG).map((x, li) => {
    if (x.type === "transfer" || x.t) {
      const s = x.s, mins = T ? ` <span class="mu">· ${esc(fmtMin(x.min))}</span>` : "";
      return `<div class="route-step transfer-step">🔄 <b>${esc(t("Transfer at {name}", { name: stepStation(s, x.g1, x.g2) }))}</b> <span class="mu">${esc(LN(x.g1))} → ${esc(LN(x.g2))}</span>${mins}</div>`;
    }
    const g = x.g, from = x.from, to = x.to, mins = T ? ` <span class="mu">· ${esc(fmtMin(x.min))}</span>` : "";
    const cnt = T ? x.stops : x.c;
    return `<div class="route-step" style="border-left-color:${LC(g)}"><span class="bd" style="background:${LC(g)}">${esc(LN(g))}</span> <b>${esc(t("Board {line}", { line: LN(g) }))}</b>${mins}<br>${esc(snm(ST[from], g))} → ${esc(snm(ST[to], g))} <span class="mu">${esc(t("{n} stops", { n: cnt }))}</span></div>`;
  }).join("") + (rides.length ? `<div class="route-step">🏁 <b>${esc(t("Exit at {name}", { name: snm(ST[rides[rides.length - 1].to], rides[rides.length - 1].g) }))}</b></div>` : "");
  const approxKm = T && T.basis.estimated > 0;
  const stats = T
    ? `<div class="rt-stats"><span>🔄 ${t(route.tr === 1 ? "{n} transfer" : "{n} transfers", { n: route.tr })}</span><span>🚉 ${t("{n} stations", { n: route.stops })}</span><span>📏 ${fmtKm(route.km, approxKm)}</span></div>`
    : `<div class="route-metrics"><span>🚉 ${t("Stops")}: ${route.stops}</span><span>🔄 ${t("Transfers")}: ${route.tr}</span><span>📏 ${t("Distance")}: ≈ ${route.km.toFixed(1)} km</span></div>`;
  const topHTML = routeRidershipSummaryHTML(route);
  const frequencyHTML = routeFrequencyHTML(route);
  const diff = diffText(route, fastest);
  return `<article class="route-option ${selected ? "selected" : ""}" data-route-idx="${index}" tabindex="0" aria-label="${esc(routeLabel(route) + (T ? ", " + fmtMin(T.totalMin) : ""))}">
    <div class="route-option-head"><b class="rt-type">${esc(routeLabel(route))}</b>${selected ? `<span class="route-tag">${t("Selected")}</span>` : ""}</div>
    ${T ? `<div class="rt-time" data-total-min="${T.totalMin}">${esc(fmtMin(T.totalMin))}</div>` : ""}
    ${stats}
    ${topHTML}
    ${frequencyHTML}
    ${routeRidershipChartHTML(route)}
    ${diff ? `<div class="rt-diff">${esc(diff)}</div>` : ""}
    <div style="display:flex;gap:4px;flex-wrap:wrap;margin:6px 0">${rides.map(x => lineBadge(x.g)).join('<span class="mu">→</span>')}</div>
    ${T ? `<div class="mu rt-basis">${esc(timeBasisText(T))}</div>` : `<div class="mu">${t("Route path and distance are calculated from station positions. No live service information (arrivals, delays) is shown.")}</div>`}
    <div class="route-actions"><button type="button" class="on" data-route-geo="${index}">${t("🌍 Show on map")}</button><button type="button" data-route-map="${index}">${t("🗺️ Schematic")}</button><button type="button" data-route-steps="${index}" aria-expanded="false" aria-controls="route-steps-${index}">${t("Show / hide steps")}</button></div>
    <div class="route-steps" id="route-steps-${index}" hidden>${steps}</div>
  </article>`;
}

// ---- detailed time breakdown + station-by-station list for the SELECTED route ----
function routeDetailHTML(route, index) {
  const T = route.time; if (!T) return "";
  const legRows = T.legs.map(l => {
    if (l.type === "transfer") {
      const how = l.src === "official"
        ? `${t("official walking time")}: ${fmtMin(Math.max(1, Math.round(l.walkSec / 60)))}${l.waitSec ? ` + ${fmtMin(Math.round(l.waitSec / 60))} ${t("waiting for the connecting train (assumed)")}` : ""}`
        : t("default {c} transfer", { c: t(l.cls === "easy" ? "easy" : l.cls === "long" ? "long" : "medium") });
      return `<li class="rd-leg rd-xfer"><div class="rd-row"><span>🔄 <b>${esc(t("Transfer"))}</b> <span class="mu">${esc(stepStation(l.s, l.g1, l.g2))} · ${esc(LN(l.g1))} → ${esc(LN(l.g2))}</span></span><b class="rd-min">${esc(fmtMin(l.min))}</b></div><div class="mu rd-sub">${esc(how)}${l.meters ? ` · ${l.meters} m` : ""}</div></li>`;
    }
    const tiers = [l.tiers.official ? t("{n} official", { n: l.tiers.official }) : "", l.tiers.derived ? t("{n} derived", { n: l.tiers.derived }) : "", l.tiers.estimated ? t("{n} estimated", { n: l.tiers.estimated }) : ""].filter(Boolean).join(", ");
    const parts = `${fmtMin(Math.round(l.runSec / 60))} ${t("running")}${l.dwellSec ? ` + ${fmtMin(Math.round(l.dwellSec / 60))} ${t("at {n} stations", { n: l.stationStops })}` : ""}`;
    return `<li class="rd-leg" style="border-left-color:${LC(l.g)}"><div class="rd-row"><span><span class="bd" style="background:${LC(l.g)}">${esc(LN(l.g))}</span><br>${esc(snm(ST[l.from], l.g))} → ${esc(snm(ST[l.to], l.g))}</span><b class="rd-min">${esc(fmtMin(l.min))}</b></div><div class="mu rd-sub">${esc(parts)} · ${esc(t("{n} stations", { n: l.stops }))} · ${l.km.toFixed(1)} km · ${esc(tiers)}</div></li>`;
  }).join("");
  const stations = T.legs.filter(l => l.type === "ride").map(l => {
    const ids = [l.edges[0].a, ...l.edges.map(e => e.b)];
    const items = ids.map((i, k) => {
      const station = ST[i], data = ridershipFor(station), next = k < ids.length - 1 ? ST[ids[k + 1]] : null;
      const stationStats = data
        ? `${ridersPerDay(data)} · ${data.rank == null ? t("Not ranked") : `#${data.rank}`}${hasPartialCoverage(data) ? ` · ${t("Partial")}` : ""}${hasHourlyRidership(data) ? ` · ${t("Peak")}: ${formatHourRange(data.peakHour)}` : ` · ${t("Hourly ridership data unavailable")}`}`
        : `${t("No official ridership data")} · ${t("Hourly ridership data unavailable")}`;
      const intervalSummary = routeStationIntervalSummary(route, station);
      const distance = next && officialSegmentDistance(l.g, station, next);
      return `<li${k === 0 || k === ids.length - 1 ? ' class="end"' : ""}><b>${esc(snm(station, l.g))}</b><span class="rd-stats">${esc(stationStats)}</span><span class="rd-stats">${t("Weekday AM")}: ${esc(intervalSummary)}</span>${distance == null ? "" : `<span class="rd-distance">↕ ${distance.toFixed(1)} km · ${t("Official distance")}</span>`}</li>`;
    }).join("");
    return `<div class="rd-st-leg"><span class="bd" style="background:${LC(l.g)}">${esc(LN(l.g))}</span><ol>${items}</ol></div>`;
  }).join("");
  return `<section class="route-detail" id="route-detail" data-route-idx="${index}" aria-live="polite">
    <div class="rd-head"><b>${esc(t("Selected route"))}: ${esc(routeLabel(route))}</b></div>
    ${routeRidershipDetailHTML(route)}
    <ol class="rd-legs">${legRows}</ol>
    <div class="rd-row rd-total"><b>${esc(t("Total"))}</b><b class="rd-min" data-total-min="${T.totalMin}">${esc(fmtMin(T.totalMin))}</b></div>
    <div class="mu rd-sub">${esc(t("{r} running + {d} standing at stations + {x} transfers", { r: fmtMin(Math.round(T.runSec / 60)), d: fmtMin(Math.round(T.dwellSec / 60)), x: fmtMin(Math.round(T.transferSec / 60)) }))}</div>
    <div class="mu rd-sub">${esc(timeBasisText(T))}</div>
    <div class="mu rd-sub">${esc(timeCaveat())}</div>
    <details class="rd-stations"><summary>${esc(t("Station by station"))}</summary>${stations}</details>
    ${externalLinks(route)}
  </section>`;
}
function renderRouteDetail() {
  const box = $("#route-detail-slot"); if (!box) return;
  const r = S.routes && S.routes[S.routeIdx];
  box.innerHTML = r ? routeDetailHTML(r, S.routeIdx) : "";
}
// Make one option the active route: highlight its card, show its breakdown, keep an on-map route in sync.
function selectRoute(idx) {
  const r = S.routes && S.routes[idx]; if (!r) return;
  S.routeIdx = idx;
  const fastest = S.routes.find(x => x.key === "f") || S.routes[0];
  document.querySelectorAll("#rres .route-option").forEach((el, i) => {
    const on = i === idx; el.classList.toggle("selected", on);
    let tag = el.querySelector(".route-tag");
    if (on && !tag) { tag = document.createElement("span"); tag.className = "route-tag"; tag.textContent = t("Selected"); el.querySelector(".route-option-head").appendChild(tag); }
    if (!on && tag) tag.remove();
  });
  renderRouteDetail();
  if (S.route) { S.route = r.path; S.routeMeta = makeRouteMeta(r, idx); }       // a route already shown on a map follows the selection
}

function doRoute(keepSelection) {
  // keepSelection is only ever the literal `true` (language re-render); the Calculate button passes its click event here.
  const prev = keepSelection === true ? { route: S.route, meta: S.routeMeta, idx: S.routeIdx, sig: S.routes && S.routes[S.routeIdx] ? S.routes[S.routeIdx].signature : null } : null;
  const a = fieldStation($("#ra"));
  const b = fieldStation($("#rb"));
  const o = $("#rres");
  if (!a || !b || a === b) {
    o.innerHTML = `<div class="card mu">${t("Choose two different stations (type, browse by line, or pick on map).")}</div>`;
    return;
  }
  ROUTE_DATA_WARNINGS.length = 0;
  S.route = null; S.routeMeta = null; S.routes = [];
  const express = $("#rx").value;
  // Travel-time engine first (Fastest / Fewest transfers / Alternates, ranked). The original plan() stays as the fallback.
  let candidates = [];
  try { const eng = window.RouteEngine && RouteEngine.options(a.i, b.i, express); if (eng) candidates = eng.map(x => ({ key: x.key, label: x.label, edges: x.E })); }
  catch (err) { console.warn("route-engine failed, using the original planner", err); }
  if (!candidates.length) candidates = [
    { key: "f", label: "FASTEST", edges: plan(a.i, b.i, "f", express) },
    { key: "t", label: "FEWEST TRANSFERS", edges: plan(a.i, b.i, "t", express) }
  ].filter(x => x.edges);
  if (!candidates.length) {
    const warningCount = ROUTE_DATA_WARNINGS.length;
    o.innerHTML = `<div class="card">${t("No route found.")}${warningCount ? ` <span class="mu">${t("{n} route-data issue(s) were skipped safely; check the validation report.", { n: warningCount })}</span>` : ""}</div>`;
    return;
  }
  const routes = [];
  candidates.forEach(candidate => {
    const summary = summarizeRoute(a, candidate.edges, b);
    const signature = summary.path.join(",") + "|" + summary.SG.map(x => x.t ? `${x.g1}>${x.g2}@${x.s.i}` : x.g).join(",");
    const existing = routes.find(r => r.signature === signature);
    if (existing) existing.label = "FASTEST · FEWEST TRANSFERS";
    else routes.push({ ...summary, label: candidate.label, key: candidate.key, signature });
  });
  const preferred = $("#rp").value;                                  // "f" = Fastest (default), "t" = Fewest transfers
  const preferredRoute = routes.find(r => r.key === preferred) || routes[0];
  S.routes = routes;
  const keepIdx = prev && prev.sig ? routes.findIndex(r => r.signature === prev.sig) : -1;
  S.routeIdx = keepIdx >= 0 ? keepIdx : Math.max(0, routes.indexOf(preferredRoute));
  const selectedRoute = routes[S.routeIdx], fastest = routes.find(r => r.key === "f") || routes[0];
  const typedLine = (st, text) => st.displayNames ? (Object.keys(st.displayNames).find(g => st.displayNames[g].ko === String(text).trim()) || null) : null;
  const fl = typedLine(a, $("#ra").value) || (selectedRoute.hops[0] ? selectedRoute.hops[0].g : null), ll = typedLine(b, $("#rb").value) || (selectedRoute.hops.length ? selectedRoute.hops[selectedRoute.hops.length - 1].g : null);
  const gUrl = `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(mapName(a, fl))}&destination=${encodeURIComponent(mapName(b, ll))}&travelmode=transit`;
  o.innerHTML = `<div class="route-intro"><b>${esc(snm(a, fl))} → ${esc(snm(b, ll))}</b><div class="mu">${t(selectedRoute.time ? "Compare the options below and tap one to see where its time comes from. This is a planning aid, not live train information." : "Compare the calculated alternatives below. This is a planning aid, not live train information.")}</div>
    ${lnk(gUrl, t("🗺️ Open in Google Maps"))}</div>
    <div class="route-compare">${routes.map((r, i) => routeOptionHTML(r, a, b, i, i === S.routeIdx, fastest)).join("")}</div>
    <div id="route-detail-slot"></div>`;
  renderRouteDetail();
  const press = (idx, fn) => { selectRoute(idx); fn(); };
  o.querySelectorAll("[data-route-map]").forEach(button => {
    button.onclick = () => press(+button.dataset.routeMap, () => showRouteOnMap(+button.dataset.routeMap, "sch"));
  });
  o.querySelectorAll("[data-route-geo]").forEach(button => {
    button.onclick = () => press(+button.dataset.routeGeo, () => showRouteOnMap(+button.dataset.routeGeo, "geo"));
  });
  o.querySelectorAll("[data-route-steps]").forEach(button => {
    button.onclick = () => {
      const panel = $("#route-steps-" + button.dataset.routeSteps);
      panel.hidden = !panel.hidden;
      button.setAttribute("aria-expanded", String(!panel.hidden));
      selectRoute(+button.dataset.routeSteps);
    };
  });
  // click / Enter / Space on a card makes it the active route (buttons and links keep their own behaviour)
  o.querySelectorAll(".route-option").forEach(card => {
    card.addEventListener("click", e => { if (!e.target.closest("button,a")) selectRoute(+card.dataset.routeIdx); });
    card.addEventListener("keydown", e => { if ((e.key === "Enter" || e.key === " ") && e.target === card) { e.preventDefault(); selectRoute(+card.dataset.routeIdx); } });
  });
  if (prev && prev.route && prev.idx < routes.length) { S.route = routes[S.routeIdx].path; S.routeMeta = makeRouteMeta(routes[S.routeIdx], S.routeIdx); }
  warnRouteData();
}
function warnRouteData() { if (ROUTE_DATA_WARNINGS.length) console.warn(ROUTE_DATA_WARNINGS.length + " route-data issue(s) skipped safely", ROUTE_DATA_WARNINGS.slice(0, 10)); }

$("#go").onclick = doRoute;
$("#sw").onclick = () => {
  const A = $("#ra"), B = $("#rb");
  const a = { v: A.value, sid: A.dataset.sid, sval: A.dataset.sval }, b = { v: B.value, sid: B.dataset.sid, sval: B.dataset.sval };
  [A.value, B.value] = [b.v, a.v];
  for (const [el, o] of [[A, b], [B, a]]) { if (o.sid === undefined) { delete el.dataset.sid; delete el.dataset.sval; } else { el.dataset.sid = o.sid; el.dataset.sval = o.sval; } }
  doRoute();
};

// Station Picker Modal (Typing / Browse by Line / Pick on Map)
let pkTarget = "ra", pkLine = "1";
let modalOpener = null;
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
function openModal(el, focusSel) {
  modalOpener = document.activeElement;
  el.hidden = false;
  const f = (focusSel && el.querySelector(focusSel)) || el.querySelector(FOCUSABLE);
  if (f) f.focus();
}
function closeModal(el) {
  el.hidden = true;
  if (modalOpener && document.contains(modalOpener) && typeof modalOpener.focus === "function") modalOpener.focus();
  modalOpener = null;
}
// Focus trap: Tab / Shift+Tab never leave the open modal.
document.addEventListener("keydown", e => {
  if (e.key !== "Tab") return;
  const m = [...document.querySelectorAll(".modal")].find(x => !x.hidden); if (!m) return;
  const f = [...m.querySelectorAll(FOCUSABLE)].filter(x => x.offsetParent !== null); if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (!m.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
  else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});
function openStationPicker(targetField) {
  pkTarget = targetField;
  $("#picker-title").textContent = targetField === "ra" ? t("🟢 Select Origin Station") : t("🔴 Select Destination Station");
  $("#pk-q").value = "";
  openModal($("#picker-modal"), "#pk-q");
  setPickerMode("search");
}

function setPickerMode(mode) {
  $$(".pk-mode").forEach(b => b.classList.toggle("on", b.dataset.mode === mode));
  if (mode === "sch" || mode === "geo") {
    $("#picker-modal").hidden = true;
    S.pickTarget = pkTarget;
    document.body.classList.add("picking");
    $("#pick-banner").hidden = false;
    $("#pick-banner-txt").textContent = t(pkTarget === "ra" ? "Tap any station on the map to set Origin (🟢)" : "Tap any station on the map to set Destination (🔴)");
    tab(mode);
    return;
  }
  $("#pk-search-box").hidden = mode !== "search";
  $("#pk-line-box").hidden = mode !== "line";
  if (mode === "line") {
    $("#pk-line-chips").innerHTML = LO.map(g => `<button type="button" data-g="${g}" class="mini-btn ${pkLine === g ? "on" : ""}" style="border-left:4px solid ${LC(g)}">${LN(g)}</button>`).join("");
  }
  renderPickerList(mode);
}

function renderPickerList(mode) {
  const q = $("#pk-q").value.trim();
  const list = mode === "line"
    ? (GS[pkLine] || []).map(i => ST[i]).filter(Boolean)
    : searchStations(q, 80);

  const rows = [];
  list.forEach(s => {
    if (mode === "line" || !s.displayNames) { const n = dnames(s, mode === "line" ? pkLine : null); rows.push({ s, n, badge: bdg(s) }); }
    else lineNameGroups(s).forEach(r => rows.push({ s, n: { ko: r.ko, en: r.en }, badge: badgesFor(r.gs) }));
  });
  $("#pk-list").innerHTML = rows.map(({ s, n, badge }) => `<div class="pk-row" data-i="${s.i}" data-name="${esc(n.ko)}" role="button" tabindex="0">
    <div>${nameHTML(n.ko, n.en)}</div>
    <div>${badge}</div>
  </div>`).join("") || `<div class="mu" style="padding:16px;text-align:center">${t("No matching stations.")}</div>`;
}

function finishMapPick() {
  S.pickTarget = null;
  document.body.classList.remove("picking");
  $("#pick-banner").hidden = true;
}

// ---- Schematic coverage report: nothing is silently hidden; unplaced stations are listed and still reachable ----
const covModal = $("#cov-modal");
function renderCoverage() {
  const A = SVG_MATCH_AUDIT;
  const lineTxt = x => x.lines.map(g => LN(g)).join(" · ");
  $("#cov-body").innerHTML = `<div class="card">${t("{t} stations in total",{t:A.total})}<br>
    ${t("✅ {v} verified positions on the official map",{v:A.verified})}<br>
    ${t("🟡 {a} approximate positions (dashed ring on the map)",{a:A.approximate})}<br>
    ${t("⛔ {u} have no position on the schematic (listed below; still shown on the Geo map)",{u:A.unmatched})}</div>
    <div style="display:flex;gap:8px;align-items:center;margin:6px 0"><button type="button" id="cov-csv">${t("⬇ Export CSV")}</button><span class="mu">${t("Tap a station below to see it on the Geo map.")}</span></div>
    <div class="coverage-list" style="border-top:1px solid var(--bd)">${A.unmatchedStations.map(x => `<div class="pk-row" data-cov="${x.id}" role="button" tabindex="0"><div>${nameHTML(x.ko, x.en)}</div><div class="mu">${esc(lineTxt(x))}</div></div>`).join("")}</div>`;
}
function coverageCSV() {
  const rows = ST.map(s => { const q = svgPosition(s); return [s.i, s.ko, s.en, s.ln.map(g => D.L[g].e).join("/"), q ? (q.approx ? "ESTIMATED" : "verified") : "UNMATCHED", s.geoEst ? "ESTIMATED" : "verified"]
    .map(v => `"${String(v).replace(/"/g, '""')}"`).join(","); });
  return "\ufeffid,ko,en,lines,schematic_position,geo_position\n" + rows.join("\n") + "\n";
}
$("#cov-body").addEventListener("click", e => {
  if (!e.target.closest("#cov-csv")) return;
  const csv = coverageCSV(); window.__lastCoverageCSV = csv;
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })); a.download = "seoul-metro-coverage.csv";
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});
$("#cov-btn").onclick = () => { renderCoverage(); openModal(covModal, "#cov-close"); };
$("#cov-close").onclick = () => closeModal(covModal);
$("#cov-body").onclick = e => { const r = e.target.closest("[data-cov]"); if (!r) return; closeModal(covModal); tab("geo"); select(+r.dataset.cov, true); };
$("#cov-body").addEventListener("keydown", e => { if ((e.key === "Enter" || e.key === " ") && e.target.closest("[data-cov]")) { e.preventDefault(); e.target.closest("[data-cov]").click(); } });

// ---- Timetable coverage dashboard: which operators/stations have timetable data (built by tools/build_train_intervals.py) ----
const ttModal = $("#tt-modal");
const ttOperatorName = o => o.lineKeys.length > 1 ? t("Seoul Metro (Lines 1–9)") : LN(o.lineKeys[0]);
function ttNumbers() {
  const C = window.TIMETABLE_COVERAGE;
  return C ? C.operators.map(o => ({ o, name: ttOperatorName(o) })) : [];
}
function renderTimetableCoverage() {
  const C = window.TIMETABLE_COVERAGE;
  if (!C) { $("#tt-body").innerHTML = `<div class="card">${t("Timetable coverage data is not loaded.")}</div>`; return; }
  const T = C.totals;
  const rows = ttNumbers().map(({ o, name }) => {
    const reasonHTML = o.missingStations.length
      ? `<ul class="tt-missing">${o.missingStations.map(m => `<li>${esc(S.lang === "ko" ? m.ko : m.en)} <span class="mu">— ${esc(t(m.reason))}</span></li>`).join("")}</ul>`
      : "";
    const noteText = S.lang === "ko" && o.noteKo ? o.noteKo : o.note;
    const note = noteText ? `<p class="mu">${esc(noteText)}</p>` : "";
    const detail = (note || reasonHTML)
      ? `<details><summary>${t("Details")}</summary>${note}${reasonHTML}</details>` : "";
    return `<tr><td><b>${esc(name)}</b>${detail}</td><td class="num">${o.covered}</td><td class="num">${o.missing}</td>
      <td><div class="tt-bar" role="img" aria-label="${o.percent}%"><i style="width:${o.percent}%"></i></div><span class="num">${o.percent}%</span></td></tr>`;
  }).join("");
  $("#tt-body").innerHTML = `<div class="card">${t("Station-line pairs with timetable data: {c} of {t} ({p}%)", { c: T.coveredStationLinePairs, t: T.registryStationLinePairs, p: T.percentStationLinePairs })}<br>
    <span class="mu">${t("Unique stations with at least one covered line: {u} of {s}", { u: T.uniqueStationsCovered, s: T.registryStations })}</span></div>
    <div style="display:flex;gap:8px;align-items:center;margin:6px 0"><button type="button" id="tt-csv">${t("⬇ Export CSV")}</button>
    <span class="mu">${t("Covered = per-train departure times, or a published headway band. Nothing is estimated.")}</span></div>
    <div class="tt-wrap"><table class="tt-table"><thead><tr><th>${t("Operator")}</th><th>${t("Covered")}</th><th>${t("Missing")}</th><th>${t("Complete")}</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
function timetableCoverageCSV() {
  const lines = ttNumbers().map(({ o, name }) => [name, o.total, o.covered, o.missing, o.percent, o.perTrainTimes, o.publishedHeadwayOnly, o.withComputedHeadway]
    .map(v => `"${String(v).replace(/"/g, '""')}"`).join(","));
  return "\ufeffoperator,total_stations,covered_stations,missing_stations,percent_complete,per_train_times,published_headway_only,with_computed_headway\n" + lines.join("\n") + "\n";
}
$("#tt-body").addEventListener("click", e => {
  if (!e.target.closest("#tt-csv")) return;
  const csv = timetableCoverageCSV(); window.__lastTimetableCoverageCSV = csv;
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })); a.download = "timetable-coverage.csv";
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});
$("#tt-btn").onclick = () => { renderTimetableCoverage(); openModal(ttModal, "#tt-close"); };
$("#tt-close").onclick = () => closeModal(ttModal);

$("#pick-a-btn").onclick = () => openStationPicker("ra");
$("#pick-b-btn").onclick = () => openStationPicker("rb");
$("#picker-close").onclick = () => closeModal($("#picker-modal"));
$("#pick-cancel").onclick = finishMapPick;
$$(".pk-mode").forEach(b => { b.onclick = () => setPickerMode(b.dataset.mode); });
$("#pk-q").oninput = () => renderPickerList("search");
$("#pk-line-chips").onclick = e => {
  const b = e.target.closest("[data-g]");
  if (b) { pkLine = b.dataset.g; setPickerMode("line"); }
};
$("#pk-list").onclick = e => {
  const r = e.target.closest("[data-i]");
  if (!r) return;
  const s = ST[+r.dataset.i]; if (!s) return;
  $("#" + pkTarget).value = r.dataset.name || s.ko;
  closeModal($("#picker-modal"));
  doRoute();
};
$("#pk-list").addEventListener("keydown", e => { if ((e.key === "Enter" || e.key === " ") && e.target.closest("[data-i]")) { e.preventDefault(); e.target.closest("[data-i]").click(); } });
$("#lst").addEventListener("keydown", e => { if ((e.key === "Enter" || e.key === " ") && e.target.closest("[data-i]")) { e.preventDefault(); select(+e.target.closest("[data-i]").dataset.i); } });

// ============================================================================
// 6. OFFICIAL VIEW & SHELL INITIALIZATION
// ============================================================================
// ---- Official PDF tab: shows map_korea.pdf and nothing else (no SVG, image or alternate schematic) ----
const PDF_URL = "map_korea.pdf";
const pdfNeedsNewTab = () => isMobile() || /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || "")
  || ((navigator.maxTouchPoints || 0) > 1 && /Macintosh/.test(navigator.userAgent || ""))      // iPadOS reports a Mac user agent
  || navigator.pdfViewerEnabled === false;                                                       // desktop browser without a built-in PDF viewer
let PDF_EMBEDDED = false, PDF_OPENED_AT = 0;
function showOfficialPdf() {
  const host = $("#pdf-host"), fb = $("#pdf-fallback"), bar = $("#pdf-bar");
  if (!host || !fb) return;
  if (!pdfNeedsNewTab()) {
    // Desktop: embed the PDF in the page; the browser's own viewer provides scrolling, zoom and page navigation.
    fb.hidden = true; host.hidden = false; if (bar) bar.hidden = false;
    if (!PDF_EMBEDDED) {
      host.innerHTML = `<object id="pdf-obj" data="${PDF_URL}#view=FitH&amp;navpanes=0" type="application/pdf" aria-label="${esc(t("Official PDF map"))}">
        <iframe id="pdf-frame" src="${PDF_URL}#view=FitH&amp;navpanes=0" title="${esc(t("Official PDF map"))}"></iframe></object>`;
      PDF_EMBEDDED = true;
    }
    return;
  }
  // Phones / tablets: a PDF embedded in a page is unreliable (iOS shows page 1 only, no scrolling). Open it in a new tab
  // automatically, and keep a visible button on screen so the view is never blank (also covers blocked pop-ups).
  host.hidden = true; host.innerHTML = ""; PDF_EMBEDDED = false; fb.hidden = false; if (bar) bar.hidden = true;
  if (Date.now() - PDF_OPENED_AT > 1500) {
    PDF_OPENED_AT = Date.now();
    let w = null; try { w = window.open(PDF_URL, "_blank"); if (w) w.opener = null; } catch (e) { w = null; }
    const msg = $("#pdf-fb-msg");
    if (msg) msg.textContent = w ? t("The official PDF map was opened in a new tab.") : t("Tap the button to open the official PDF map.");
  }
}

const redraw = () => { if (S.tab === "sch") drawSch(); else if (S.tab === "geo") drawGeo(); };
function tab(t) {
  S.tab = t;
  if (t !== "geo") closeGeoTooltip();
  // A tall station sheet must never cover another view: hide it for Route/Official/Guide, shrink it to a peek elsewhere.
  if (isMobile() && sheetState() !== "hidden") {
    if (t === "route" || t === "off" || t === "guide") setSheet(null);
    else if (sheetState() === "full" || sheetState() === "half") setSheet("peek");
  }
  $$("[data-tab]").forEach(b => b.classList.toggle("on", b.dataset.tab === t));
  $$(".pane").forEach(p => p.classList.toggle("on", p.id === "p-" + t));
  if (t === "geo") initGeo();
  if (t === "lines") drawLines();
  if (t === "sch") drawSch();
  if (t === "off") showOfficialPdf();
  renderRouteSummary();
  closeMoreMenu();
}
$$("[data-tab]").forEach(b => { b.onclick = () => tab(b.dataset.tab); });

const favUI = () => { $("#fc").textContent = S.fav.length; renderFavList(); };
function renderFavList() {
  const box = $("#fav-list"); if (!box) return;
  const k = S.fav.map(n => ST.find(s => s.ko === n)).filter(Boolean);
  box.innerHTML = k.length
    ? k.map(s => `<button type="button" role="menuitem" data-fav="${s.i}">${nameHTML(stationLabel(s, "ko"), stationLabel(s, "en"))}</button>`).join("")
    : `<div class="mu">${t("No saved stations yet. Open a station and tap ☆.")}</div>`;
}
$("#fav-list").onclick = e => { const b = e.target.closest("[data-fav]"); if (!b) return; closeMoreMenu(); select(+b.dataset.fav); };

// ---- Overflow (⋯) menu: floating popup, closes on outside click / Esc / selection; never touches header layout ----
const moreBtn = $("#more-btn"), moreMenu = $("#more-menu");
function openMoreMenu() { renderFavList(); moreMenu.hidden = false; moreBtn.setAttribute("aria-expanded", "true"); }
function closeMoreMenu() { if (!moreMenu || moreMenu.hidden) return; moreMenu.hidden = true; moreBtn.setAttribute("aria-expanded", "false"); }
moreBtn.addEventListener("click", e => { e.stopPropagation(); moreMenu.hidden ? openMoreMenu() : closeMoreMenu(); });
document.addEventListener("pointerdown", e => { if (!moreMenu.hidden && !moreMenu.contains(e.target) && !moreBtn.contains(e.target)) closeMoreMenu(); }, true);
moreMenu.addEventListener("click", e => { if (e.target.closest("#th")) return; if (e.target.closest("button")) closeMoreMenu(); });
function updateCounters() {
  $("#dnote").textContent = t("Source records: {n}. Schematic matches: {m}/{t}.", { n: D.S.length, m: SVG_MATCH_AUDIT.matched, t: ST.length });
}
// Re-renders EVERY piece of UI text in the current language (static HTML via the dictionary, dynamic panels via t()).
function applyLanguage() {
  $("#ttl").textContent = S.lang === "en" ? "Seoul Metro Hub" : "서울 지하철 허브";
  document.documentElement.lang = S.lang === "ko" ? "ko" : "en";
  acRefresh();   // an open station list follows the language switch
  document.title = S.lang === "ko" ? "서울 지하철 허브" : "Seoul Metro Hub";
  $("#lg").setAttribute("aria-pressed", S.lang === "ko" ? "true" : "false");
  applyStaticI18n();
  $("#cl").options[0].textContent = t("Korean character count");
  $("#cl").options[1].textContent = t("English letter count");
  $("#lg").title = S.lang === "ko" ? "Switch to English" : "한국어로 전환";
  const sl = $("#sch-lang"); if (sl) sl.textContent = S.svgLang === "ko" ? "🌐 SVG: 한국어" : "🌐 SVG: English";
  updateSchBackground();
  rebuildGeoSelect();
  updateCounters();
  setTiles(S.lang);                           // base-map labels follow the language (current tiles kept if unavailable)
  const _sc = $("#ib").scrollTop;
  redraw();                                   // schematic + geo (incl. counters)
  if (typeof drawGeo === "function" && MAP) drawGeo();
  if (S.tab === "lines" || $("#lst").innerHTML) drawLines();
  if (S.sel) render(S.sel); else $("#ib").innerHTML = placeholder();
  $("#ib").scrollTop = _sc;
  renderFavList();
  $("#fc").textContent = S.fav.length;
  if (!$("#picker-modal").hidden) { $("#picker-title").textContent = pkTarget === "ra" ? t("🟢 Select Origin Station") : t("🔴 Select Destination Station"); setPickerMode($(".pk-mode.on") ? $(".pk-mode.on").dataset.mode : "search"); }
  if (!$("#search-modal").hidden) renderMobileSearch();
  if (!$("#cov-modal").hidden) renderCoverage();
  if (!$("#tt-modal").hidden) renderTimetableCoverage();
  if (!$("#pick-banner").hidden) $("#pick-banner-txt").textContent = t(pkTarget === "ra" ? "Tap any station on the map to set Origin (🟢)" : "Tap any station on the map to set Destination (🔴)");
  if (S.routes && S.routes.length && $("#rres") && $("#rres").innerHTML) { try { doRoute(true); } catch (e) { console.warn(e); } }   // keeps the selected option
  renderRouteSummary();
}
$("#lg").onclick = () => { S.lang = S.lang === "en" ? "ko" : "en"; S.svgLang = S.lang; applyLanguage(); };
$("#th").onclick = e => {
  const h = document.documentElement, d = h.classList.contains("dark");
  h.classList.toggle("dark", !d);
  h.classList.toggle("light", d);
  e.currentTarget.textContent = d ? "☀️" : "🌙";
  tiles();
};
// Search prefers the Geo map: it covers every station, the schematic does not.
function goStation(i) {
  const s = ST[i]; if (!s) return;
  tab("geo");
  select(i, true);
  if (MAP && Number.isFinite(s.lat) && Number.isFinite(s.lng)) MAP.setView([s.lat, s.lng], Math.max(MAP.getZoom ? MAP.getZoom() : 14, 14));
}
$("#q").onchange = e => {
  const s = resolveStation(e.target.value);
  if (s) { goStation(s.i); e.target.value = ""; }
};

const searchModal = $("#search-modal");
function renderMobileSearch() {
  const q = $("#mobile-q").value.trim();
  const results = q ? searchStations(q, 30) : [];
  $("#mobile-search-results").innerHTML = results.flatMap(s => (s.displayNames ? lineNameGroups(s).map(r => ({ s, ko: r.ko, en: r.en, g: r.gs.length === 1 ? r.gs[0] : null })) : [{ s, ko: s.ko, en: s.en, g: null }]))
    .map(({ s, ko, en, g }) => `<button type="button" class="search-result" data-station="${s.i}"><b>${esc(S.lang === "ko" ? ko : en)}</b><span>${esc(S.lang === "ko" ? en : ko)} · ${g ? esc(LN(g)) : esc(stationKeys(s).join(", "))}</span></button>`).join("")
    || (q ? `<div class="mu" style="padding:10px">${t("No matching stations.")}</div>` : "");
}
$("#mobile-search").onclick = () => openModal(searchModal, "#mobile-q");
$("#search-close").onclick = () => closeModal(searchModal);
window.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  const m = [...document.querySelectorAll(".modal")].find(x => !x.hidden);
  if (m) { closeModal(m); return; }
  if (!$("#pick-banner").hidden) { finishMapPick(); return; }
  if (!moreMenu.hidden) { closeMoreMenu(); moreBtn.focus(); return; }
  if (isMobile() && sheetState() !== "hidden") setSheet(null);
});
$("#mobile-q").addEventListener("input", renderMobileSearch);
$("#mobile-q").addEventListener("keydown", e => { if (e.key === "Enter") { const s = resolveStation(e.target.value); if (s) { closeModal(searchModal); select(s.i); } } });
$("#mobile-search-results").onclick = e => { const b = e.target.closest("[data-station]"); if (!b) return; closeModal(searchModal); goStation(+b.dataset.station); };
// Intentionally do not dismiss on backdrop taps: accidental taps must not discard the search context.
// Keep modals inside the *visible* viewport when the iOS keyboard is open.
if (window.visualViewport) {
  const syncVV = () => document.documentElement.style.setProperty("--vvh", window.visualViewport.height + "px");
  window.visualViewport.addEventListener("resize", syncVV); syncVV();
}

$("#p-guide").addEventListener("click", e => {
  const button = e.target.closest("[data-say]");
  if (!button) return;
  const status = $("#guide-voice-status");
  if (!("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) {
    status.textContent = "Speech playback is not available in this browser or device.";
    return;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(button.dataset.say);
  utterance.lang = "ko-KR"; utterance.rate = 0.88;
  const voice = window.speechSynthesis.getVoices().find(v => v.lang.toLowerCase().startsWith("ko"));
  if (voice) utterance.voice = voice;
  utterance.onerror = () => { status.textContent = "This device could not play the Korean voice."; };
  window.speechSynthesis.speak(utterance);
  status.textContent = "Playing Korean phrase…";
});

// ---- Station autocomplete ------------------------------------------------------------------------------
// Replaces the native <datalist>. A datalist's popup, filtering (value vs label, prefix vs substring, IME handling) and
// touch behaviour are decided by the browser and differ between Chromium and WebKit (all iOS browsers), and it cannot
// show aliases, codes or line badges. This list is ordinary DOM, so it behaves the same everywhere.
// It uses the same bilingual/alias/code scoring as every other station search (searchStationsScored).
const AC = { pop: null, input: null, rows: [], active: -1, hold: false, holdTimer: 0, hideTimer: 0, suppress: false,
             pointerType: "", lastSel: 0, scrolled: false, raf: 0, opts: new WeakMap() };
function setRouteField(input, s, g) {
  const value = routeFieldName(s, g);
  input.value = value; input.dataset.sid = s.i; input.dataset.sval = value;
}
// The station a route field means: the one the user chose from the list (by internal id) as long as the text is unchanged,
// otherwise the best match for the typed text (the original behaviour).
function fieldStation(input) {
  const id = input.dataset.sid;
  if (id !== undefined && input.dataset.sval === input.value && ST[+id]) return ST[+id];
  return resolveStation(input.value);
}
function acRows(query) {
  const rows = [];
  for (const { s, via } of searchStationsScored(query, 40)) {
    const groups = s.displayNames ? lineNameGroups(s) : [{ ko: s.ko, en: s.en, gs: s.ln }];
    for (const r of groups) rows.push({ s, via, ko: r.ko, en: r.en, gs: r.gs, value: r.ko });
  }
  return rows.slice(0, 60);
}
function acRowHTML(row, n) {
  const first = S.lang === "ko" ? row.ko : row.en, second = S.lang === "ko" ? row.en : row.ko;
  const shown = [row.ko, row.en, row.s.ko, row.s.en].map(normStationText);
  const via = row.via && !shown.includes(normStationText(row.via)) ? `<span class="ac-via">${esc(row.via)}</span>` : "";
  const badges = row.gs.slice(0, 4).map(lineBadge).join("") + (row.gs.length > 4 ? `<span class="ac-more">+${row.gs.length - 4}</span>` : "");
  return `<li role="option" id="ac-o${n}" class="ac-item" data-n="${n}" aria-selected="${n === AC.active}"><span class="ac-main"><b>${esc(first)}</b><small>${esc(second)}</small></span><span class="ac-side">${via}${badges}</span></li>`;
}
function acPop() {
  if (AC.pop) return AC.pop;
  const pop = document.createElement("ul");
  pop.id = "ac-pop"; pop.className = "ac-pop"; pop.setAttribute("role", "listbox");
  document.body.appendChild(pop);
  // Taps/clicks inside the list must never blur-and-close before the selection lands (iOS moves focus on touch).
  const holdOpen = type => { AC.hold = true; AC.pointerType = type; clearTimeout(AC.hideTimer); clearTimeout(AC.holdTimer); AC.holdTimer = setTimeout(() => { AC.hold = false; }, 700); };
  pop.addEventListener("pointerdown", e => { holdOpen(e.pointerType); if (e.pointerType === "mouse") e.preventDefault(); });
  pop.addEventListener("touchstart", () => holdOpen("touch"), { passive: true });
  pop.addEventListener("mousedown", e => e.preventDefault());   // keep focus in the field for mouse users
  pop.addEventListener("click", e => { const li = e.target.closest(".ac-item"); if (li) acSelect(+li.dataset.n); });
  document.addEventListener("pointerdown", e => { if (AC.input && !pop.contains(e.target) && e.target !== AC.input) acHide(); }, true);
  const reposition = () => { if (AC.input && !AC.raf) AC.raf = requestAnimationFrame(() => { AC.raf = 0; acPosition(); }); };
  window.addEventListener("resize", reposition);
  window.addEventListener("orientationchange", () => setTimeout(reposition, 250));
  document.addEventListener("scroll", e => { if (e.target !== pop && !(e.target.nodeType === 1 && pop.contains(e.target))) reposition(); }, true);   // not the list's own scrolling
  if (window.visualViewport) { window.visualViewport.addEventListener("resize", reposition); window.visualViewport.addEventListener("scroll", reposition); }
  return (AC.pop = pop);
}
function acPosition() {
  const input = AC.input, pop = AC.pop;
  if (!input || !pop || !pop.classList.contains("on")) return;
  const vv = window.visualViewport;
  const vt = vv ? vv.offsetTop : 0, vl = vv ? vv.offsetLeft : 0;
  const vh = vv ? vv.height : window.innerHeight, vw = vv ? vv.width : window.innerWidth;
  const r = input.getBoundingClientRect();
  const width = Math.min(Math.max(r.width, 280), vw - 16);
  pop.style.width = width + "px";
  pop.style.left = Math.min(Math.max(r.left, vl + 8), vl + vw - width - 8) + "px";
  // Everything is clamped to the VISIBLE area (visual viewport), so the list can never sit under the keyboard,
  // even if the field itself is currently hidden behind it.
  const visBottom = vt + vh;
  const keepScroll = pop.scrollTop;   // repositioning must never reset the list the user is scrolling
  const below = visBottom - r.bottom - 8, above = Math.min(r.top, visBottom) - vt - 8;
  const want = Math.min(pop.scrollHeight, 336);
  // The list must never sit on top of the primary action (Calculate) when the field is directly above it: prefer opening upwards.
  const keep = AC.opts.get(input) && AC.opts.get(input).keepClear && document.querySelector(AC.opts.get(input).keepClear);
  const kb = keep && keep.getBoundingClientRect();
  const wouldCover = !!(kb && kb.height && kb.bottom > r.bottom && kb.top < r.bottom + 4 + Math.min(want, Math.max(below, 0)) && kb.right > 0 && kb.left < innerWidth);
  const placeAbove = (below < Math.min(want, 144) && above > below) || (wouldCover && above >= 96);
  const room = Math.max(0, placeAbove ? above : below);
  const h = Math.min(want, room);
  pop.style.maxHeight = h + "px";
  pop.style.top = (placeAbove ? Math.min(r.top, visBottom) - 4 - h : r.bottom + 4) + "px";
  if (pop.scrollTop !== keepScroll) pop.scrollTop = keepScroll;
  const inputHidden = r.bottom > visBottom || r.top < vt;
  // Not even ~2 rows fit (keyboard open, landscape): bring the field to the top of the visible area once.
  if ((room < 96 || inputHidden) && !AC.scrolled) { AC.scrolled = true; input.scrollIntoView({ block: "start" }); requestAnimationFrame(acPosition); }
}
function acRender() {
  const input = AC.input; if (!input) return;
  const q = input.value.trim();
  if (!q) return acHide();
  const pop = acPop();
  AC.rows = acRows(q);
  if (AC.active >= AC.rows.length) AC.active = -1;
  pop.innerHTML = AC.rows.length ? AC.rows.map(acRowHTML).join("") : `<li class="ac-empty" role="presentation">${t("No matching stations.")}</li>`;
  if (!pop.classList.contains("on")) AC.scrolled = false;
  pop.classList.add("on");
  input.setAttribute("aria-expanded", "true");
  acPosition();
}
function acRefresh() { if (AC.input && AC.pop && AC.pop.classList.contains("on")) acRender(); }
function acHide() {
  clearTimeout(AC.hideTimer);
  if (AC.pop) AC.pop.classList.remove("on");
  if (AC.input) { AC.input.setAttribute("aria-expanded", "false"); AC.input.removeAttribute("aria-activedescendant"); }
  AC.rows = []; AC.active = -1; AC.hold = false;
}
function acSetActive(n) {
  AC.active = n;
  AC.pop.querySelectorAll(".ac-item").forEach(li => li.setAttribute("aria-selected", String(+li.dataset.n === n)));
  const li = n >= 0 ? AC.pop.querySelector(`#ac-o${n}`) : null;
  if (li) { AC.input.setAttribute("aria-activedescendant", li.id); li.scrollIntoView({ block: "nearest" }); } else AC.input.removeAttribute("aria-activedescendant");
}
function acSelect(n) {
  const row = AC.rows[n], input = AC.input;
  if (!row || !input) return;
  const now = Date.now();
  if (now - AC.lastSel < 300) return;          // overlapping pointer/click/keyboard handlers must select only once
  AC.lastSel = now;
  AC.suppress = true;
  const opts = AC.opts.get(input) || {};
  const touch = AC.pointerType && AC.pointerType !== "mouse";
  acHide();
  if (opts.onSelect) {
    input.value = "";                          // field is a search box: it never keeps the text, so no stray 'change' on blur
    delete input.dataset.sid; delete input.dataset.sval;
    if (touch && document.activeElement === input) input.blur();
    opts.onSelect(row.s, row);
  } else {
    if (touch && document.activeElement === input) {                // blur first: commits any Hangul/IME composition before we set the value
      const swallow = e => e.stopImmediatePropagation();           // the browser's blur-time 'change' would carry the half-typed text
      input.addEventListener("change", swallow, { capture: true, once: true });
      input.blur();
      input.removeEventListener("change", swallow, true);
    }
    input.value = row.value; input.dataset.sid = row.s.i; input.dataset.sval = row.value;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }
  AC.pointerType = "";
  setTimeout(() => { AC.suppress = false; }, 120);
}
function acAttach(input, opts = {}) {
  AC.opts.set(input, opts);
  input.removeAttribute("list");
  input.setAttribute("autocomplete", "off"); input.setAttribute("autocapitalize", "none"); input.setAttribute("autocorrect", "off");
  input.setAttribute("spellcheck", "false"); input.setAttribute("role", "combobox"); input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-expanded", "false"); input.setAttribute("aria-controls", "ac-pop"); input.setAttribute("enterkeyhint", "go");
  const open = () => { if (AC.suppress) return; if (AC.input !== input) { acHide(); AC.input = input; } clearTimeout(AC.hideTimer); AC.active = -1; acRender(); };
  // A complete station name that arrives in ONE step (paste, autofill, predictive-text word, programmatic fill) is already
  // an answer: no list is shown, so it cannot cover the Calculate button underneath. Typing character by character
  // (including Hangul composition) always shows the list.
  const bulkComplete = e => {
    const bulk = e.inputType === "insertFromPaste" || e.inputType === "insertFromDrop" || e.inputType === "insertReplacementText"
      || (e.inputType === "insertText" && String(e.data || "").length > 1);
    if (!bulk) return false;
    const top = searchStationsScored(input.value.trim(), 1)[0];
    return !!(top && top.via && normStationText(top.via) === normStationText(input.value));
  };
  input.addEventListener("input", e => { if (bulkComplete(e)) { if (AC.input === input) acHide(); return; } open(); });   // also fires while a Hangul composition is in progress
  input.addEventListener("compositionend", open);
  input.addEventListener("focus", () => { clearTimeout(AC.hideTimer); if (AC.input === input && AC.pop && AC.pop.classList.contains("on")) acPosition(); });
  input.addEventListener("blur", () => {
    if (AC.hold) return;                                       // a tap inside the list is in progress
    clearTimeout(AC.hideTimer); AC.hideTimer = setTimeout(() => { if (!AC.hold && document.activeElement !== input) acHide(); }, 160);
  });
  input.addEventListener("keydown", e => {
    const on = AC.input === input && AC.pop && AC.pop.classList.contains("on");
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!on) { if (input.value.trim()) { e.preventDefault(); open(); } return; }
      e.preventDefault();
      const n = AC.rows.length; if (!n) return;
      acSetActive(e.key === "ArrowDown" ? (AC.active + 1) % n : (AC.active - 1 + n) % n);
    } else if (e.key === "Enter" && on && AC.active >= 0) {
      e.preventDefault(); AC.pointerType = ""; acSelect(AC.active);
    } else if (e.key === "Escape" && on) {
      e.preventDefault(); e.stopPropagation(); acHide();
    } else if (e.key === "Tab" && on) acHide();
  });
}
acAttach($("#ra"));
acAttach($("#rb"), { keepClear: "#go" });
acAttach($("#q"), { onSelect: s => goStation(s.i) });
$("#ra").value = "서울역";
$("#rb").value = "강남";
$("#ib").innerHTML = placeholder();
updateCounters();
favUI();
updateSchBackground();
drawSch();
fitSch();
applyStaticI18n();
tab("geo");   // Geo map is the landing view; the schematic stays available as a secondary tab
