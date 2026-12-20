// Route-page station autocomplete suite.
//   node tools/e2e-suite-autocomplete.js                  (all profiles, sequential)
//   node tools/e2e-suite-autocomplete.js "device:Pixel 7"   (one profile; used to run profiles in parallel)
// All profiles are CHROMIUM running with the device's viewport / touch / user agent (this sandbox has no WebKit), so they
// verify layout, touch-event and focus handling - they are NOT a verification of Safari/WebKit itself.
const fs = require('fs'), path = require('path');
const { open } = require('./e2e.js');
const ALL = ['desktop', 'iphone', 'iphone-land', 'device:iPad (gen 7)', 'device:iPad Pro 11 landscape', 'device:Pixel 7', 'device:Pixel 7 landscape'];
const profiles = process.argv[2] ? [process.argv[2]] : ALL;
const EVID = path.resolve(__dirname, '..', 'evidence');
const results = [];
const mk = prof => (name, pass, detail = '') => { results.push({ prof, name, pass: !!pass, detail: String(detail).slice(0, 260) }); console.log((pass ? 'PASS ' : 'FAIL ') + `[${prof}] ${name}${pass ? '' : ' :: ' + String(detail).slice(0, 220)}`); };
const slug = s => s.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();

async function run(profile) {
  const ok = mk(profile);
  const h = await open(profile);
  const p = h.page;
  const touch = await p.evaluate(() => navigator.maxTouchPoints > 0);
  const vp = () => p.evaluate(() => ({ w: innerWidth, h: innerHeight }));
  const popInfo = () => p.evaluate(() => {
    const pop = document.querySelector('#ac-pop'); if (!pop) return { on: false, rows: [] };
    const b = pop.getBoundingClientRect();
    return {
      on: pop.classList.contains('on'), rect: { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height },
      scrollable: pop.scrollHeight > pop.clientHeight + 1, overflowX: pop.scrollWidth > pop.clientWidth + 1,
      rows: [...pop.querySelectorAll('.ac-item')].map(li => ({ n: +li.dataset.n, text: li.innerText.replace(/\s+/g, ' ').trim(), h: li.getBoundingClientRect().height })),
      empty: !!pop.querySelector('.ac-empty'),
    };
  });
  const focusField = async sel => { if (touch) { const b = await (await p.$(sel)).boundingBox(); await p.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); } else await p.click(sel); await p.evaluate(s => { const i = document.querySelector(s); i.focus(); i.select(); }, sel); };
  const typeInto = async (sel, text, delay = 12) => { if ((await popInfo()).on) { await p.keyboard.press('Escape'); await p.waitForTimeout(40); }   // a user dismisses the list before moving to the other field (in landscape it can cover it)
    await focusField(sel); await p.keyboard.press('Backspace'); await p.keyboard.type(text, { delay }); await p.waitForTimeout(150); };
  const selectedState = sel => p.evaluate(s => { const i = document.querySelector(s); return { value: i.value, sid: i.dataset.sid, st: i.dataset.sid !== undefined ? ST[+i.dataset.sid].ko : null, resolved: fieldStation(i) && fieldStation(i).ko }; }, sel);
  const tapRow = async (n, viaTouch = touch) => {
    await p.evaluate(n => document.querySelector(`#ac-o${n}`).scrollIntoView({ block: 'nearest' }), n);
    await p.waitForTimeout(120);   // let any scroll-triggered repositioning settle
    const pt = await p.evaluate(n => { const b = document.querySelector(`#ac-o${n}`).getBoundingClientRect(); const x = b.left + b.width / 2, y = b.top + b.height / 2; return { x, y, topmost: !!document.elementFromPoint(x, y).closest(`#ac-o${n}`) }; }, n);
    if (viaTouch) await p.touchscreen.tap(pt.x, pt.y); else await p.mouse.click(pt.x, pt.y);
    await p.waitForTimeout(120);
    return pt;
  };
  const rowIndex = (info, re) => info.rows.findIndex(r => re.test(r.text));
  // the offline Leaflet shim has no Map.hasLayer (a harness limitation unrelated to this feature); real Leaflet does
  await p.evaluate(() => { if (typeof MAP !== 'undefined' && MAP && !MAP.hasLayer) MAP.hasLayer = () => false; });
  await p.evaluate(() => tab('route')); await p.waitForTimeout(250);
  const isWide = (await vp()).w > 900;

  for (const field of ['#ra', '#rb']) {
    const tag = field === '#ra' ? 'origin' : 'destination';
    // --- no native datalist any more; ARIA wiring ---------------------------------------------------------------------
    const attrs = await p.evaluate(s => { const i = document.querySelector(s); return { list: i.getAttribute('list'), role: i.getAttribute('role'), ac: i.getAttribute('autocomplete'), cap: i.getAttribute('autocapitalize'), corr: i.getAttribute('autocorrect'), fs: parseFloat(getComputedStyle(i).fontSize) }; }, field);
    ok(`${tag}: no native <datalist>; combobox ARIA + autocomplete/autocapitalize/autocorrect off`, attrs.list === null && attrs.role === 'combobox' && attrs.ac === 'off' && attrs.cap === 'none' && attrs.corr === 'off', JSON.stringify(attrs));
    if (touch) ok(`${tag}: font-size >= 16px so iOS does not zoom the page on focus`, attrs.fs >= 16, attrs.fs);

    // --- partial Korean ---------------------------------------------------------------------------------------------
    await typeInto(field, '강');
    let info = await popInfo();
    ok(`${tag}: partial Korean "강" lists matches incl. 강남`, info.on && info.rows.length > 3 && rowIndex(info, /강남/) >= 0, info.rows.slice(0, 3).map(r => r.text).join(' | '));
    // --- partial English ---------------------------------------------------------------------------------------------
    await typeInto(field, 'gang');
    info = await popInfo();
    ok(`${tag}: partial English "gang" lists Gangnam`, info.on && rowIndex(info, /Gangnam/) >= 0, info.rows.slice(0, 4).map(r => r.text).join(' | '));
    // --- case / spacing insensitive ---
    await typeInto(field, 'HONG IK');
    info = await popInfo();
    ok(`${tag}: "HONG IK" (case + space insensitive) finds Hongik Univ.`, rowIndex(info, /Hongik Univ/) >= 0, info.rows.slice(0, 3).map(r => r.text).join(' | '));
    // --- alias (a name that is neither the Korean nor the English name) --------------------------------------------------
    const alias = await p.evaluate(() => { for (const s of ST) for (const a of (s.aliases || [])) { const n = normStationText(a); if (n.length >= 3 && ![s.ko, s.en, ...allDisplayNames(s).flatMap(x => [x.ko, x.en])].some(x => normStationText(x).includes(n))) return { alias: a, ko: s.ko, i: s.i }; } return null; });
    await typeInto(field, alias.alias);
    info = await popInfo();
    const aliasRow = info.rows.findIndex(r => r.text.includes(alias.ko));
    ok(`${tag}: alias "${alias.alias}" finds ${alias.ko} and shows the matched alias`, aliasRow >= 0 && info.rows[aliasRow].text.includes(alias.alias), info.rows.slice(0, 3).map(r => r.text).join(' | '));
    await typeInto(field, 'K110');
    info = await popInfo();
    ok(`${tag}: a station code ("K110") is searchable`, info.rows.length > 0, info.rows.slice(0, 2).map(r => r.text).join(' | '));

    // --- a complete name pasted / autofilled in one step shows no list (it would only cover the Calculate button) ---------------
    await focusField(field); await p.fill(field, '강남'); await p.waitForTimeout(120);
    ok(`${tag}: a complete name pasted/filled in one step opens no list (Calculate stays reachable)`, !(await popInfo()).on);
    await p.fill(field, '강'); await p.waitForTimeout(120);
    ok(`${tag}: a pasted PARTIAL name still opens the list`, (await popInfo()).on);

    if (field === '#rb') {
      await typeInto('#rb', 'gang');
      const reach = await p.evaluate(() => { const g = document.querySelector('#go').getBoundingClientRect(); const el = document.elementFromPoint(g.left + g.width / 2, g.top + g.height / 2); const pop = document.querySelector('#ac-pop').getBoundingClientRect(); return { goVisible: g.top >= 0 && g.bottom <= innerHeight, reachable: !!el && !!el.closest('#go'), popBottom: pop.bottom, inputTop: document.querySelector('#rb').getBoundingClientRect().top }; });
      ok('destination: the list never covers the Calculate button (opens upwards when it would)', !reach.goVisible || reach.reachable, JSON.stringify(reach));
    }
    // --- touch / click selection keeps the internal id ---------------------------------------------------------------------
    await typeInto(field, 'gangnam');
    await p.evaluate(s => { window.__changes = 0; document.querySelector(s).addEventListener('change', () => window.__changes++); }, field);
    info = await popInfo();
    const gi = rowIndex(info, /Gangnam/);
    const pt = await tapRow(info.rows[gi].n);
    const st = await selectedState(field);
    info = await popInfo();
    ok(`${tag}: the row is the topmost element at the tap point (not clipped/covered)`, pt.topmost);
    ok(`${tag}: ${touch ? 'touch tap' : 'mouse click'} selects 강남 with its internal id; list closes`, st.st === '강남' && st.resolved === '강남' && !info.on, JSON.stringify(st));
    ok(`${tag}: exactly one selection event (no duplicate handlers)`, (await p.evaluate(() => window.__changes)) === 1, await p.evaluate(() => window.__changes));

    // --- iOS-like focus loss BEFORE the click (blur runs first) ------------------------------------------------------------
    await typeInto(field, 'hongik');
    await p.evaluate(() => { const pop = document.querySelector('#ac-pop'); window.__kill = () => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); }; pop.addEventListener('pointerdown', window.__kill, true); pop.addEventListener('touchstart', window.__kill, true); pop.addEventListener('mousedown', window.__kill, true); });
    info = await popInfo();
    await tapRow(info.rows[rowIndex(info, /Hongik/)].n);
    let st2 = await selectedState(field);
    ok(`${tag}: selection survives the field losing focus first (iOS touch order)`, st2.st === '홍대입구', JSON.stringify(st2));
    await p.evaluate(() => { const pop = document.querySelector('#ac-pop'); pop.removeEventListener('pointerdown', window.__kill, true); pop.removeEventListener('touchstart', window.__kill, true); pop.removeEventListener('mousedown', window.__kill, true); });

    // --- transfer station: per-line names ---------------------------------------------------------------------------------
    await typeInto(field, '이수');
    info = await popInfo();
    const l7 = rowIndex(info, /^이수\b|^Isu\b/), l4 = rowIndex(info, /총신대입구\(이수\)|Chongshin Univ\.\(Isu\)/);
    ok(`${tag}: transfer station 이수 offers BOTH line names (Line 4 총신대입구(이수), Line 7 이수)`, l7 >= 0 && l4 >= 0, info.rows.slice(0, 4).map(r => r.text).join(' | '));
    if (l7 >= 0) {
      await tapRow(info.rows[l7].n);
      const s7 = await selectedState(field);
      ok(`${tag}: choosing the Line 7 name fills "이수" and keeps the station id`, s7.value === '이수' && s7.st === '총신대입구', JSON.stringify(s7));
    }
    // --- similar names ------------------------------------------------------------------------------------------------------
    await typeInto(field, '서울');
    info = await popInfo();
    ok(`${tag}: similar names ("서울") list several distinct stations`, rowIndex(info, /서울역/) >= 0 && rowIndex(info, /서울대입구/) >= 0, info.rows.slice(0, 6).map(r => r.text.slice(0, 18)).join(' | '));
    const sdi = rowIndex(info, /서울대입구/);
    await tapRow(info.rows[sdi].n);
    const sd = await selectedState(field);
    ok(`${tag}: picking 서울대입구 (not 서울역) from similar names`, sd.st === '서울대입구', JSON.stringify(sd));
    // --- long names ------------------------------------------------------------------------------------------------------------
    const longest = await p.evaluate(() => ST.reduce((a, s) => (s.en.length > a.en.length ? s : a), ST[0]));
    await typeInto(field, longest.en.slice(0, 8));
    info = await popInfo();
    const vpn = await vp();
    ok(`${tag}: longest name ("${longest.en}") fits: no horizontal overflow, inside the screen`, info.on && !info.overflowX && info.rect.l >= 0 && info.rect.r <= vpn.w + 0.5, JSON.stringify(info.rect));
    // --- many matches scroll ------------------------------------------------------------------------------------------------------
    await typeInto(field, 'a');
    info = await popInfo();
    ok(`${tag}: many matches ("a"): list scrolls and stays inside the visible screen`, info.rows.length > 10 && info.scrollable && info.rect.t >= 0 && info.rect.b <= vpn.h + 0.5, `${info.rows.length} rows ${JSON.stringify(info.rect)} vh ${vpn.h}`);
    if (touch) ok(`${tag}: touch targets are >= 44px high`, info.rows.every(r => r.h >= 44), Math.min(...info.rows.map(r => r.h)));
    // genuine scrolling gesture (touch swipe via CDP on touch profiles, wheel on desktop); the offset must survive the reposition handlers
    const popBox = info.rect;
    const cdp = await p.context().newCDPSession(p);
    await p.evaluate(() => { window.__ac0 = document.querySelector('#ac-pop').scrollTop; window.__acChange = 0; document.querySelector('#ac-pop').addEventListener('click', () => window.__acChange++); });
    if (touch) {
      const cx = Math.round(popBox.l + popBox.w / 2), cy = Math.round(popBox.t + popBox.h / 2 + 60);
      const send = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: cx, y: Math.round(y) }] });
      await send('touchStart', cy);
      for (let k = 1; k <= 10; k++) { await send('touchMove', cy - k * 14); await p.waitForTimeout(16); }
      await send('touchEnd', 0);
    } else { await p.mouse.move(popBox.l + popBox.w / 2, popBox.t + popBox.h / 2); await p.mouse.wheel(0, 180); }
    await p.waitForTimeout(450);
    const sc = await p.evaluate(() => ({ top: document.querySelector('#ac-pop').scrollTop, on: document.querySelector('#ac-pop').classList.contains('on'), clicks: window.__acChange, sid: document.querySelector('#ra').dataset.sid }));
    ok(`${tag}: ${touch ? 'touch swipe' : 'wheel'} scrolls the list, the offset sticks, nothing is selected`, sc.top > 40 && sc.on && sc.clicks === 0, JSON.stringify(sc));
    await cdp.detach();
    // --- rapid typing -------------------------------------------------------------------------------------------------------------
    await focusField(field); await p.keyboard.press('Backspace');
    await p.keyboard.type('gangnam', { delay: 0 });
    info = await popInfo();
    ok(`${tag}: rapid typing - list matches the final text immediately`, rowIndex(info, /Gangnam/) === 0 || rowIndex(info, /Gangnam/) === 1, info.rows.slice(0, 3).map(r => r.text.slice(0, 24)).join(' | '));
    await tapRow(info.rows[rowIndex(info, /Gangnam/)].n);
    ok(`${tag}: ... and tapping straight away selects Gangnam`, (await selectedState(field)).st === '강남');
    // --- no results + empty ---------------------------------------------------------------------------------------------------------
    await typeInto(field, 'zzzzqqq');
    info = await popInfo();
    ok(`${tag}: no match shows "No matching stations."`, info.on && info.empty && info.rows.length === 0);
    await focusField(field); await p.keyboard.press('Backspace');
    info = await popInfo();
    ok(`${tag}: empty field shows no list`, !info.on);
    // --- keyboard ---------------------------------------------------------------------------------------------------------------------
    await typeInto(field, 'hongik');
    await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter'); await p.waitForTimeout(100);
    ok(`${tag}: ArrowDown + Enter selects`, (await selectedState(field)).st === '홍대입구', JSON.stringify(await selectedState(field)));
    await typeInto(field, 'gang'); await p.keyboard.press('Escape'); await p.waitForTimeout(60);
    ok(`${tag}: Escape closes the list`, !(await popInfo()).on);
    // --- outside tap closes ------------------------------------------------------------------------------------------------------------
    await typeInto(field, 'gang');
    // a passive text element of the Route pane that the list does not cover (the pane background itself navigates in the original app)
    const np = await p.evaluate(() => { const pop = document.querySelector('#ac-pop');
      for (const el of document.querySelectorAll('#p-route h3, #p-route .card > b, #p-route .mu, #p-route p, #p-route label')) {
        const b = el.getBoundingClientRect(); if (b.width < 20 || b.height < 8) continue;
        const x = b.left + Math.min(b.width / 2, 40), y = b.top + b.height / 2;
        if (x < 0 || y < 50 || x > innerWidth || y > innerHeight) continue;
        const top = document.elementFromPoint(x, y); if (top && !pop.contains(top) && (top === el || el.contains(top))) return { x, y, el: el.tagName }; }
      return null; });
    if (!np) { ok(`${tag}: tapping elsewhere closes the list (skipped: no uncovered passive element in this layout)`, true); continue; }
    if (touch) await p.touchscreen.tap(np.x, np.y); else await p.mouse.click(np.x, np.y);
    await p.waitForTimeout(200);
    ok(`${tag}: tapping elsewhere closes the list`, !(await popInfo()).on);
  }

  // ---- language handling ---------------------------------------------------------------------------------------------------
  await typeInto('#ra', 'gang');
  const lang0 = await p.evaluate(() => S.lang);
  let info = await popInfo();
  const first0 = await p.evaluate(() => document.querySelector('#ac-pop .ac-item b').textContent);
  await p.evaluate(() => document.querySelector('#lg').click()); await p.waitForTimeout(250);
  const first1 = await p.evaluate(() => document.querySelector('#ac-pop .ac-item b')?.textContent);
  const lang1 = await p.evaluate(() => S.lang);
  info = await popInfo();
  ok('language switch while the list is open re-renders it in the new language (no reopen needed)', lang0 !== lang1 && info.on && first0 !== first1, `${lang0}:${first0} -> ${lang1}:${first1} ` + JSON.stringify(await p.evaluate(() => ({ input: AC.input && AC.input.id, val: AC.input && AC.input.value, on: AC.pop.classList.contains('on'), rows: AC.rows.length, active: document.activeElement.id, errs: 0 }))) + h.errors.map(e => e.slice(0, 90)).join('|'));
  await tapRow(info.rows[0].n);
  ok('...and a row from the re-rendered list can still be selected', (await selectedState('#ra')).sid !== undefined);
  for (const [lang, query, expect] of [['ko', '홍대', /홍대입구/], ['ko', 'hongik', /홍대입구/], ['en', 'hongik', /Hongik/], ['en', '홍대', /Hongik/]]) {
    if ((await p.evaluate(() => S.lang)) !== lang) { await p.evaluate(() => document.querySelector('#lg').click()); await p.waitForTimeout(250); }
    await typeInto('#rb', query);
    const inf = await popInfo();
    ok(`${lang.toUpperCase()} mode: typing "${query}" works`, inf.on && inf.rows.some(r => expect.test(r.text)), inf.rows.slice(0, 2).map(r => r.text).join(' | '));
  }
  await p.evaluate(() => { if (S.lang !== 'en') document.querySelector('#lg').click(); }); await p.waitForTimeout(200);
  await focusField('#rb'); await p.keyboard.press('Backspace'); await p.keyboard.press('Escape');

  // ---- route still computed from the chosen ids -----------------------------------------------------------------------------
  await typeInto('#ra', 'gangnam'); let r = await popInfo(); await tapRow(r.rows[0].n);
  await typeInto('#rb', 'hongik'); r = await popInfo(); await tapRow(r.rows[rowIndex(r, /Hongik/)].n);
  await p.evaluate(() => document.querySelector('#go').click()); await p.waitForTimeout(500);
  const route = await p.evaluate(() => ({ a: fieldStation(document.querySelector('#ra')).ko, b: fieldStation(document.querySelector('#rb')).ko, text: document.querySelector('#rres').innerText.replace(/\s+/g, ' ').slice(0, 160), options: document.querySelectorAll('#rres .route-opt, #rres [data-route]').length }));
  ok('route is calculated from the chosen stations (강남 -> 홍대입구)', route.a === '강남' && route.b === '홍대입구' && /Gangnam.*Hongik/.test(route.text) && !/Choose two different stations/.test(route.text), JSON.stringify(route));
  await p.evaluate(() => document.querySelector('#sw').click()); await p.waitForTimeout(300);
  const sw = await p.evaluate(() => ({ a: document.querySelector('#ra').dataset.sid && ST[+document.querySelector('#ra').dataset.sid].ko, b: document.querySelector('#rb').dataset.sid && ST[+document.querySelector('#rb').dataset.sid].ko }));
  ok('swap button swaps the stations and their ids', sw.a === '홍대입구' && sw.b === '강남', JSON.stringify(sw));

  // ---- station picker (Line / Map) still fills the field ------------------------------------------------------------------------
  await p.evaluate(() => document.querySelector('#pick-a-btn').click()); await p.waitForTimeout(300);
  const pickerOpen = await p.evaluate(() => !document.querySelector('#picker-modal').hidden);
  await p.evaluate(() => { const row = document.querySelector('#pk-list .pk-row, #pk-list button, #pk-list [data-station]'); if (row) row.click(); }); await p.waitForTimeout(300);
  const afterPick = await p.evaluate(() => ({ modalClosed: document.querySelector('#picker-modal').hidden, sid: document.querySelector('#ra').dataset.sid, v: document.querySelector('#ra').value }));
  ok('station picker still opens and writes the chosen station (with id) into the field', pickerOpen && afterPick.modalClosed && afterPick.sid !== undefined, JSON.stringify(afterPick));

  // ---- keyboard open simulations ----------------------------------------------------------------------------------------------------
  const base = await vp();
  await p.evaluate(() => tab('route'));
  await typeInto('#rb', 'a');
  await p.setViewportSize({ width: base.w, height: Math.round(base.h * 0.55) }); await p.waitForTimeout(350);
  info = await popInfo(); let vv = await vp();
  ok('keyboard-open simulation A (layout viewport shrinks, Android-style): list stays inside the visible area with >=1 row', info.on && info.rect.b <= vv.h + 0.5 && info.rect.t >= -0.5 && info.rect.h >= 44, `${JSON.stringify(info.rect)} vh ${vv.h}`);
  await p.setViewportSize({ width: base.w, height: base.h }); await p.waitForTimeout(300);
  info = await popInfo();
  ok('...and recovers when the keyboard closes', info.on && info.rect.b <= base.h + 0.5);
  await p.evaluate(() => { document.querySelector('#rb').blur(); }); await p.waitForTimeout(300);
  // iOS-style: layout viewport unchanged, only window.visualViewport shrinks. The fake object replaces the real one BEFORE the list is first created.
  const h2 = await open(profile); const p2 = h2.page;
  await p2.evaluate(() => tab('route'));
  await p2.evaluate(() => { const fake = { offsetTop: 0, offsetLeft: 0, width: innerWidth, height: Math.round(innerHeight * 0.6), handlers: {}, addEventListener(t, f) { (this.handlers[t] = this.handlers[t] || []).push(f); }, removeEventListener() {} }; Object.defineProperty(window, 'visualViewport', { value: fake, configurable: true }); window.__fake = fake; });
  await p2.evaluate(() => { const i = document.querySelector('#rb'); i.focus(); i.value = 'a'; i.dispatchEvent(new Event('input', { bubbles: true })); }); await p2.waitForTimeout(250);
  const iosInfo = async () => p2.evaluate(() => { const b = document.querySelector('#ac-pop').getBoundingClientRect(), f = window.__fake, i = document.querySelector('#rb').getBoundingClientRect(); return { top: b.top, bottom: b.bottom, h: b.height, vvBottom: f.offsetTop + f.height, inputTop: i.top, inputBottom: i.bottom }; });
  let ii = await iosInfo();
  ok('keyboard-open simulation B (iOS-style visualViewport shrink): list does not extend under the keyboard', ii.bottom <= ii.vvBottom + 1 && ii.h >= 44, JSON.stringify(ii));
  await p2.evaluate(() => { window.__fake.height = Math.round(innerHeight * 0.4); (window.__fake.handlers.resize || []).forEach(f => f()); }); await p2.waitForTimeout(300);
  ii = await iosInfo();
  ok('...and re-positions when the keyboard grows (placed where it fits, never below the keyboard)', ii.bottom <= ii.vvBottom + 1 && ii.top >= -1, JSON.stringify(ii));
  await h2.close();

  // ---- header search (#q) on wide screens (desktop / iPad landscape) ---------------------------------------------------------------------
  if (isWide) {
    await p.evaluate(() => { window.__goCalls = 0; const orig = window.goStation; window.goStation = i => { window.__goCalls++; return orig(i); }; });
    await typeInto('#q', 'hongik'); info = await popInfo();
    await tapRow(info.rows[rowIndex(info, /Hongik/)].n);
    const q = await p.evaluate(() => ({ v: document.querySelector('#q').value, calls: window.__goCalls }));
    ok('header search #q: choosing a suggestion opens the station once and clears the box', q.v === '' && q.calls === 1, JSON.stringify(q));
  }

  // ---- screenshots -------------------------------------------------------------------------------------------------------------------------
  fs.mkdirSync(EVID, { recursive: true });
  for (const [lang, query] of [['en', 'gang'], ['ko', '홍대']]) {
    if ((await p.evaluate(() => S.lang)) !== lang) { await p.evaluate(() => document.querySelector('#lg').click()); await p.waitForTimeout(250); }
    await p.evaluate(() => tab('route')); await typeInto('#ra', query);
    await p.screenshot({ path: path.join(EVID, `autocomplete-${slug(profile)}-${lang}.png`) });
  }
  ok(`no page errors (${profile})`, h.errors.length === 0, h.errors.join(' || '));
  await h.close();
}

(async () => {
  for (const prof of profiles) await run(prof);
  const failed = results.filter(r => !r.pass);
  const out = profiles.length === 1 ? `TEST_RESULTS_AUTOCOMPLETE_${slug(profiles[0])}.json` : 'TEST_RESULTS_AUTOCOMPLETE.json';
  fs.writeFileSync(path.join(__dirname, out), JSON.stringify({ note: 'Chromium with device emulation (no WebKit in this environment)', total: results.length, failed: failed.length, results }, null, 1));
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})();
