// Multi-operator timetable suite.   Run: node tools/e2e-suite-timetable.js
// Part A (static): generated train-intervals.js / timetable-coverage.js checked for structure and internal consistency.
// Part B (browser, desktop + iPhone): station interval card, published-headway labels, coverage dashboard, Korean mode.
const fs = require('fs'), path = require('path'), vm = require('vm');
const { open } = require('./e2e.js');
const ROOT = path.resolve(__dirname, '..');
const results = [];
const mk = prof => (name, pass, detail = '') => { results.push({ prof, name, pass: !!pass, detail: String(detail).slice(0, 240) }); console.log((pass ? 'PASS ' : 'FAIL ') + `[${prof}] ${name}${detail && !pass ? ' :: ' + String(detail).slice(0, 200) : ''}`); };

function load() {
  const ctx = { console, window: {}, localStorage: { getItem: () => null } }; ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(['data.js', 'train-intervals.js', 'timetable-coverage.js'].map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n') + ';globalThis.X={ST,TI:window.TRAIN_INTERVALS,TC:window.TIMETABLE_COVERAGE};', ctx);
  return ctx.X;
}

function partA() {
  const ok = mk('static');
  const { ST, TI, TC } = load();
  const OPS = ['Shinbundang Line', 'Suin-Bundang Line', 'Gyeongui-Jungang Line', 'Gyeonggang Line', 'Gyeongchun Line', 'GTX-A', 'AREX', 'Seohae Line', 'Ui-Sinseol LRT', 'Yongin EverLine', 'Gimpo Goldline', 'Incheon Line 1', 'Incheon Line 2', 'Uijeongbu LRT', 'Sillim Line'];
  ok('coverage lists Seoul Metro + all 15 requested operators', TC.operators.length === 16 && OPS.every(o => TC.operators.some(x => x.operator === o)), TC.operators.map(o => o.operator).join(','));
  ok('covered + missing = total for every operator; percent matches', TC.operators.every(o => o.covered + o.missing === o.total && Math.abs(o.percent - Math.round(1000 * o.covered / o.total) / 10) < 0.051));
  ok('Seoul Metro Lines 1-9 stay at 458/458', TC.operators[0].total === 458 && TC.operators[0].covered === 458);
  ok('GTX-A is reported as 0 % (no timetable supplied), not filled in', TC.operators.find(o => o.operator === 'GTX-A').covered === 0);
  ok('Incheon Line 2 is not counted covered (headway range only)', TC.operators.find(o => o.operator === 'Incheon Line 2').covered === 0 && !!TI.meta.headwayRanges['인천2호선']);
  ok('every missing station carries a reason', TC.operators.every(o => o.missingStations.every(m => m.reason)));
  // every summary uses the documented keys; no NaN
  let windows = 0, bad = [];
  const num = v => v === null || (typeof v === 'number' && isFinite(v));
  for (const [sid, lines] of Object.entries(TI.stations)) for (const [lk, days] of Object.entries(lines)) for (const [day, dirs] of Object.entries(days)) for (const [dir, ps] of Object.entries(dirs)) for (const [p, w] of Object.entries(ps)) {
    windows++;
    if (!['morning', 'midday', 'evening', 'late'].includes(p) || !['DAY', 'SAT', 'END'].includes(day) || !['UP', 'DOWN', 'IN', 'OUT'].includes(dir)) bad.push(`${sid}|${lk}|${day}|${dir}|${p}`);
    if (!['averageSeconds', 'departureCount', 'intervalCount', 'firstSeconds', 'lastSeconds'].every(k => k in w && num(w[k]))) bad.push(`keys ${sid}|${lk}|${day}|${dir}|${p}`);
    if (w.departureCount > 0 && !(w.firstSeconds <= w.lastSeconds)) bad.push(`order ${sid}|${lk}|${p}`);
    if (w.intervalCount > 0 && w.intervalCount !== w.departureCount - 1) bad.push(`count ${sid}|${lk}|${p}`);
    if (w.basis === 'stated-headway' && (w.departureCount !== null || w.intervalCount !== null)) bad.push(`basis ${sid}|${lk}|${p}`);
  }
  ok(`all ${windows} windows have valid keys, ordering and counts`, bad.length === 0, bad.slice(0, 4).join(' '));
  // window bounds: first/last must be inside the window
  const B = { morning: [25200, 32400], midday: [36000, 57600], evening: [61200, 68400], late: [72000, 1e9] };
  let out = 0;
  for (const lines of Object.values(TI.stations)) for (const days of Object.values(lines)) for (const dirs of Object.values(days)) for (const ps of Object.values(dirs)) for (const [p, w] of Object.entries(ps)) if (w.firstSeconds !== null && (w.firstSeconds < B[p][0] || w.lastSeconds >= B[p][1])) out++;
  ok('first/last train always fall inside their period window', out === 0, out);
  ok('every registry station that has data is a real station id', Object.keys(TI.stations).every(id => ST[+id]));
  ok('meta carries the Seoul Metro compatibility fields', TI.meta.rawRows === 423107 && TI.meta.matchedStationLinePairs === 458 && TI.meta.blankDepartureRows === 12565);
}

async function partB(profile) {
  const ok = mk(profile);
  const h = await open(profile);
  const { page } = h;
  const lineText = async (ko, line, day) => page.evaluate(([ko, line, day]) => {
    const s = ST.find(x => x.ko === ko && x.ln.includes(line)); S.intervalDay = day; select(s.i, true);
    const label = D.L[line].e;
    return [...document.querySelectorAll('#ib .interval-line')]
      .map(e => ({ badge: e.querySelector('.interval-line-heading').innerText.trim(), text: e.innerText.replace(/\s+/g, ' ').trim() }))
      .filter(x => x.badge.includes(label) || x.badge.includes(D.L[line].k));
  }, [ko, line, day]);

  // new-line station: per-train data with counts + first/last, direction labelled by terminus
  let sec = await lineText('광교', '신분당선', 'DAY');
  let txt = sec.map(x => x.text).join(' | ');
  ok('Shinbundang 광교 (weekday): intervals shown, not "Unavailable in supplied timetable"', /min/.test(txt) && !/Unavailable in supplied timetable/.test(txt), txt);
  ok('train count and first-last times are displayed', /\d+ trains · \d\d:\d\d–\d\d:\d\d/.test(txt), txt);
  ok('direction is labelled by terminus (→ …) for added lines, using registry names', /→ (Gwanggyo|Sinsa)/.test(txt), txt);

  sec = await lineText('강남', '2', 'DAY');
  txt = sec.map(x => x.text).join(' | ');
  ok('Line 2 강남 still shows computed intervals (compatibility)', /Morning Peak/.test(txt) && /\d+(\.\d)? min/.test(txt) && !/→/.test(txt), txt);
  ok('Line 2 keeps official 상행/하행-style direction labels (UP/DOWN/IN/OUT)', /(UP|DOWN|IN|OUT)/.test(txt), txt);

  // band-only line: weekday evening has one stated headway, weekday morning has none
  sec = await lineText('기흥', '용인경전철', 'DAY');
  txt = sec.map(x => x.text).join(' | ');
  ok('Yongin EverLine weekday evening shows the published 4 min headway', /Evening Peak 17:00–19:00 .*4(\.0)? min \(published\)/.test(txt), txt);
  ok('Yongin EverLine weekday morning (not published) stays unavailable', /Morning Peak 07:00–09:00 .*Unavailable/.test(txt) && !/Morning Peak 07:00–09:00[^A-Z]*\d+(\.\d)? min/.test(txt), txt);
  ok('published headway shows no invented train count', !/trains ·/.test(txt), txt);
  sec = await lineText('기흥', '용인경전철', 'END');
  ok('Yongin EverLine holiday morning shows the published 6 min headway', /Morning Peak 07:00–09:00 .*6(\.0)? min \(published\)/.test(sec.map(x => x.text).join(' | ')));

  // range-only line
  sec = await lineText('주안', '인천2호선', 'DAY');
  txt = sec.map(x => x.text).join(' | ');
  ok('Incheon Line 2 shows the published headway RANGE and says there are no per-train times', /Published headway range/.test(txt) && /no per-train times/.test(txt), txt);
  ok('Incheon Line 2 does not show a computed average', !/ trains ·/.test(txt));

  // no source at all
  sec = await lineText('수서', 'GTX-A', 'DAY');
  txt = sec.filter(x => /GTX/.test(x.badge) || true).map(x => x.badge + ' ' + x.text).join(' | ');
  ok('GTX-A (no timetable supplied) still says "Unavailable in supplied timetable"', /GTX-A.*Unavailable in supplied timetable/.test(txt), txt);

  // dashboard
  await page.click('#more-btn'); await page.click('#tt-btn'); await page.waitForTimeout(200);
  const rows = await page.$$eval('#tt-body tbody tr', r => r.map(x => x.innerText.replace(/\s+/g, ' ').trim()));
  ok('dashboard shows 16 operators with covered / missing / percent', rows.length === 16 && rows.every(r => /%/.test(r)), rows.length);
  ok('dashboard: GTX-A 0 covered / 9 missing / 0 %', rows.some(r => /GTX-A/.test(r) && /\b0\b.*\b9\b.*0%/.test(r)), rows.find(r => /GTX/.test(r)));
  ok('dashboard: Gimpo Goldline 10 covered / 0 missing / 100 %', rows.some(r => /Gimpo Goldline/.test(r) && /10 0 100%/.test(r)), rows.find(r => /Gimpo/.test(r)));
  const summary = await page.$eval('#tt-body .card', e => e.innerText);
  ok('dashboard totals line is present', /763 of 799/.test(summary), summary);
  const csv = await page.evaluate(() => { document.querySelector('#tt-csv').click(); return window.__lastTimetableCoverageCSV; });
  ok('dashboard CSV export has 16 operator rows + header', csv.trim().split('\n').length === 17, csv.split('\n').length);
  await page.evaluate(() => { if (typeof MAP !== 'undefined' && MAP && !MAP.hasLayer) MAP.hasLayer = () => false; document.querySelector('#lg').click(); }); await page.waitForTimeout(200);
  const ko = await page.$eval('#tt-body', e => e.innerText);
  ok('dashboard renders in Korean (no raw English operator table headers)', /운영기관/.test(ko) && /서울교통공사 \(1–9호선\)/.test(ko), ko.slice(0, 120));
  await page.evaluate(() => document.querySelector('#tt-close').click()); await page.waitForTimeout(100);
  ok('dashboard closes', await page.$eval('#tt-modal', e => e.hidden));
  ok(`no page errors (${profile})`, h.errors.length === 0, h.errors.join(' || '));
  await h.close();
}

(async () => {
  partA();
  for (const p of ['desktop', 'iphone']) await partB(p);
  const failed = results.filter(r => !r.pass);
  fs.writeFileSync(path.join(__dirname, 'TEST_RESULTS_TIMETABLE.json'), JSON.stringify({ total: results.length, failed: failed.length, results }, null, 1));
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})();
