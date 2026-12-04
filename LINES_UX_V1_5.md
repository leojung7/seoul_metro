# V1.5: Lines page UX improvements

## Modified files
| File | Lines (V1.4 → V1.5) | Change |
|---|---|---|
| `app.js` | 1094→1094-1107, 1097-1098→1110-1115, +1121-1122, 1106-1108→1125-1126, 1118-1119→1136-1139, 1126→1146-1157, 1148→1179-1184 | All Lines tile, mode and list; name variants; localized "6+" label; grid click handler |
| `index.html` | 83, 86-87, 93 | Filter section source text is now English-only (Korean comes from i18n): heading, count selector, "Transfers only"; accessible names for both selects |
| `i18n.js` | 32-35 | New / renamed Korean strings (see below) |
| `styles.css` | +570-572 | Readable secondary text on the selected tile |
| `tools/e2e-suite-lines-ux.js` (new), `tools/TEST_RESULTS_LINES_UX.json` (new) | n/a | 96 checks for both changes |
| `tools/e2e-suite-length.js` | 108 | Assertion updated to the new Korean wording "6글자 이상" |

## Issue 1: why the selector did not follow the language, and the fix
The Korean words were hard-coded in the HTML (`<option>한글 글자수</option>`, `Transfers only (환승역)`, heading `(글자수)`). The language toggle only translates **English source text** (`applyStaticI18n`), so Hangul source text could never become English, and the English `English letters` option stayed English in Korean mode.
Fix: the HTML source text is now English only, and `i18n.js` supplies the Korean. The existing toggle code re-translates it immediately (no reload), the same way as every other static label. The buttons and the tile are rendered by `drawLines()`, which the toggle already re-runs.

| Control | English | Korean |
|---|---|---|
| Count selector | Korean character count / English letter count | 한글 글자수 / 영문 글자수 |
| Length buttons | All / 2 letters / 3 letters / 4 letters / 5 letters / 6+ letters | 전체 / 2글자 / 3글자 / 4글자 / 5글자 / 6글자 이상 |
| Sort | Sort: route order (connected) / Sort: A → Z (English) / Sort: 가나다 (Korean) | 정렬: 노선 순서 / 정렬: A → Z (영문) / 정렬: 가나다 |
| Transfers | Transfers only | 환승역만 |
| Heading | Character-length filter | 글자 수 필터 |
| Exact-length dropdown label | Exact length (6–N) | 정확한 글자 수 (6–N) |

The only Hangul left in English mode is the `가나다` inside the sort option you specified.

## Issue 2: All Lines
* **Tile:** first card in the grid, same markup and style as the line cards (`🌐 | All Lines | 654 stations`; Korean `전체 노선 | 역 654개`). Selected state is shown like any other tile.
* **No duplicates:** the dataset stores a transfer station as ONE record that belongs to several lines, so All Lines filters `ST` directly: each of the 654 stations appears once, including all 8x transfer stations.
* **Banner:** `🌐 All Lines · 654 stations`.
* **Order:** "route order" in All Lines is *network order* (Line 1, then 2, 3 …, each station at its first appearance, no per-line track line); A→Z and 가나다 sort the whole network.
* **Filters:** the length filter (2…5, exact 6…max dropdown), transfers-only and search all apply to the whole network; the count beside the filter is the number of stations shown.
* **Line-specific names:** in All Lines a station can have several names (총신대입구 / 이수(총신대입구) / Chongshin Univ.(Isu) / Isu(Chongshin Univ.)). It matches a length filter if ANY of its names has that length, and the matching name is the one shown (e.g. the Korean 2-letter filter lists it as 이수(총신대입구)).
* Single-line views are untouched: route order, branch sections, line-specific names, parenthesis-ignoring counts and the 6+ dropdown behave exactly as before.

## New state and logic
* `S.lines.all` (existed, was unused as a mode): `1` = All Lines. `S.lines.g` is kept, so choosing a line again is one click.
* `nameVariants(s)`: default name + each line-specific name (de-duplicated). `variantLen(v)`: length of a variant in the selected counting language (same `countLen`: parentheses ignored, Korean spaces ignored, English letters only).
* `lenOk(L)`: one predicate for the length filter (All / 2–5 / exact N), used by both modes.
* `chosen` (Map): All Lines only, station index → the variant that satisfied the filter, so the row shows and counts the matching name.
* `lineRow(s, g, cls, v)`: optional 4th argument `v`; with `g = null` the track colour uses the station's first line.

## Validation
* New `e2e-suite-lines-ux.js`: **96 / 96** (desktop, iPhone, iPhone landscape): every localized control in both languages with the real toggle button, 4 consecutive toggles with selections preserved, no page reload, the All Lines tile style/position, 654 distinct rows, hub rows counted once, every exact length 2…max in both counting languages against an independent computation, transfers-only, search, three sorts, line-specific names, toggling while All Lines is active, return to Line 2 (branches, distinct count 51), mobile layout, no page or console errors.
* Existing suites after the change: length 144/144, language 135/135, main 192/192, RC2 317/317, RC4 196/196, travel times 183/183 (**1,263 checks, 0 failures**).

## Code changes (unified diff against V1.4)
```diff
--- V1.4/app.js
+++ V1.5/app.js
@@ -1092,9 +1092,26 @@
 let LEN_STATS = computeLengthStats();
 console.log(`[length-filter] longest station name computed from ${LEN_STATS.stations} stations: Korean = ${LEN_STATS.ko.max} ("${LEN_STATS.ko.name}"), English = ${LEN_STATS.en.max} ("${LEN_STATS.en.name}"); the "6+" dropdown lists 6..${LEN_STATS[S.lines.cl].max} for the current counting language (${S.lines.cl}).`);
-const lineRow = (s, g, cls = "") => { const n = dnames(s, g); return `<div class="row ${cls}" data-i="${s.i}" role="button" tabindex="0"><div class="trk" style="--c:${LC(g)}"><b class="${hub(s) ? "h" : ""}"></b></div><div style="flex:1;min-width:0">${nameHTML(n.ko, n.en)} <span class="mu">${cl(s, g)}${S.lang === "ko" ? "자" : ""}</span><br>${bdg(s)}</div></div>`; };
+// All Lines view has no single line, so a station's line-specific names are treated as "name variants":
+// its default name plus every display name it has on a line (e.g. 총신대입구 and 이수(총신대입구)).
+// A station matches a length filter when ANY of its variants has that length, and the matching variant is the one shown.
+const nameVariants = s => {
+  const out = [{ ...dnames(s, null), g: null }];
+  for (const n of allDisplayNames(s)) if (!out.some(v => v.ko === n.ko && v.en === n.en)) out.push({ ko: n.ko, en: n.en, g: n.g });
+  return out;
+};
+const variantLen = v => (S.lines.cl === "ko" ? countLen(v.ko, "ko") : countLen(v.en, "en"));
+// g = the line being browsed (line-specific names/colour); in All Lines g is null and v is the chosen name variant.
+const lineRow = (s, g, cls = "", v = null) => {
+  const n = v || dnames(s, g), len = v ? variantLen(v) : cl(s, g);
+  return `<div class="row ${cls}" data-i="${s.i}" role="button" tabindex="0"><div class="trk" style="--c:${LC(g || s.ln[0])}"><b class="${hub(s) ? "h" : ""}"></b></div><div style="flex:1;min-width:0">${nameHTML(n.ko, n.en)} <span class="mu">${len}${S.lang === "ko" ? "자" : ""}</span><br>${bdg(s)}</div></div>`;
+};
 
 function drawLines() {
-  const g = S.lines.g, A = S.lines.all;
-  $("#lgrid").innerHTML = LO.map(k => `<button data-g="${k}" class="${!A && g === k ? "on" : ""}" style="text-align:left;display:flex;gap:8px;align-items:center">
+  const g = S.lines.g, A = !!S.lines.all;          // A = "All Lines" mode (g is then only the line to return to)
+  const allTile = `<button data-g="*" class="${A ? "on" : ""}" aria-pressed="${A}" style="text-align:left;display:flex;gap:8px;align-items:center">
+    <span class="bd" style="background:#0284c7;min-width:26px;text-align:center">🌐</span>
+    <span style="min-width:0"><b style="font-size:12px">${t("All Lines")}</b><br><span class="mu">${t("{n} stations",{n:ST.length})}</span></span>
+  </button>`;
+  $("#lgrid").innerHTML = allTile + LO.map(k => `<button data-g="${k}" class="${!A && g === k ? "on" : ""}" style="text-align:left;display:flex;gap:8px;align-items:center">
     <span class="bd" style="background:${LC(k)};min-width:26px;text-align:center">${/^\d$/.test(k) ? k : k.slice(0, 3)}</span>
     <span style="min-width:0"><b style="font-size:12px">${LN(k)}</b><br><span class="mu">${t("{n} stations",{n:GS[k].length})}</span></span>
@@ -1102,9 +1119,10 @@
 
   const q = S.lines.q.trim().toLowerCase();
+  const chosen = new Map();                         // All Lines: station index -> the name variant that satisfied the length filter
+  const m = S.lines.len, lenOk = L => (m === "6+" ? L === S.lines.lenN : (m === "all" || L === +m));   // "6+" = exactly the length picked in the dropdown (6 … longest name)
   const matchFn = s => {
     if (S.lines.tr && !hub(s)) return false;
-    const L = cl(s, g), m = S.lines.len;
-    if (m === "6+") { if (L !== S.lines.lenN) return false; }     // "6+" mode: exactly the length picked in the dropdown (6 … longest name)
-    else if (m !== "all" && L !== +m) return false;
+    if (A) { const v = nameVariants(s).find(x => lenOk(variantLen(x))); if (!v) return false; chosen.set(s.i, v); }
+    else if (!lenOk(cl(s, g))) return false;
     return !q || s.ko.includes(q) || s.en.toLowerCase().includes(q) || allDisplayNames(s).some(n => n.ko.includes(q) || n.en.toLowerCase().includes(q)) || s.ln.some(k => D.L[k].k.toLowerCase().includes(q) || D.L[k].e.toLowerCase().includes(q));
   };
@@ -1116,6 +1134,8 @@
     ? `<select id="len-sel" aria-label="${esc(t("Exact length (6–{max})", { max: lenMax }))}" title="${esc(t("Exact length (6–{max})", { max: lenMax }))}">${Array.from({ length: lenMax - 5 }, (_, k) => k + 6).map(n => `<option value="${n}"${n === S.lines.lenN ? " selected" : ""}>${n}</option>`).join("")}</select>`
     : "";
-  $("#lens").innerHTML = ["all", "2", "3", "4", "5", "6+"].map(x => `<button data-len="${x}" class="${S.lines.len == x ? "on" : ""}">${x === "all" ? t("All") : t("{n} letters",{n:x})}</button>${x === "6+" ? lenSelect : ""}`).join("");
-  $("#lban").innerHTML = `<span class="bd" style="background:${LC(g)}">${LN(g)}</span> <b>${esc(S.lang === "ko" ? D.L[g].e : D.L[g].k)}</b> <span class="mu">${t("{n} stops",{n:GS[g].length})}${D.L[g].x ? " · " + t("express service") : ""}</span>`;
+  $("#lens").innerHTML = ["all", "2", "3", "4", "5", "6+"].map(x => `<button data-len="${x}" class="${S.lines.len == x ? "on" : ""}">${x === "all" ? t("All") : x === "6+" ? t("6+ letters") : t("{n} letters",{n:x})}</button>${x === "6+" ? lenSelect : ""}`).join("");
+  $("#lban").innerHTML = A
+    ? `<span class="bd" style="background:#0284c7">🌐</span> <b>${t("All Lines")}</b> <span class="mu">· ${t("{n} stations",{n:ST.length})}</span>`
+    : `<span class="bd" style="background:${LC(g)}">${LN(g)}</span> <b>${esc(S.lang === "ko" ? D.L[g].e : D.L[g].k)}</b> <span class="mu">${t("{n} stops",{n:GS[g].length})}${D.L[g].x ? " · " + t("express service") : ""}</span>`;
 
   // Group into connected Trunk & Branch sections in route order
@@ -1124,5 +1144,16 @@
   const shownIds = new Set();    // a junction station (e.g. 성수, 신도림) is listed under its trunk AND its branch but is ONE station
 
-  if (S.lines.so === "o") {
+  if (A) {
+    // Whole network: ST holds each physical station exactly once (a transfer station is ONE record that belongs to several lines),
+    // so filtering ST directly guarantees no duplicates. "Route order" here is network order: Line 1 first, then 2, 3 … following
+    // each line's own order, each station listed at its first appearance. The track line is meaningless across lines, so use the flat style.
+    const f = ST.filter(matchFn);
+    totalShown = f.length;
+    const nameOf = s => chosen.get(s.i) || dnames(s, null);
+    if (S.lines.so === "en") f.sort((a, b) => nameOf(a).en.localeCompare(nameOf(b).en, "en"));
+    else if (S.lines.so === "ko") f.sort((a, b) => nameOf(a).ko.localeCompare(nameOf(b).ko, "ko"));
+    $("#lst").classList.add("flat");
+    $("#lst").innerHTML = f.map(s => lineRow(s, null, "", nameOf(s))).join("") || `<div class="mu" style="padding:30px;text-align:center">${t("No stations match.")}</div>`;
+  } else if (S.lines.so === "o") {
     $("#lst").classList.remove("flat");
     $("#lst").innerHTML = branches.map(br => {
@@ -1146,5 +1177,10 @@
 }
 
-$("#lgrid").onclick = e => { const b = e.target.closest("[data-g]"); if (b) { S.lines.g = b.dataset.g; S.lines.all = 0; drawLines(); } };
+$("#lgrid").onclick = e => {
+  const b = e.target.closest("[data-g]"); if (!b) return;
+  if (b.dataset.g === "*") S.lines.all = 1;                       // All Lines; S.lines.g is kept so choosing a line again is one click
+  else { S.lines.g = b.dataset.g; S.lines.all = 0; }
+  drawLines();
+};
 $("#lens").onclick = e => { const b = e.target.closest("[data-len]"); if (b) { S.lines.len = b.dataset.len; drawLines(); } };
 $("#lens").onchange = e => {

--- V1.4/i18n.js
+++ V1.5/i18n.js
@@ -30,8 +30,8 @@
   "Lines & stations": "노선과 역",
   "Source records: {n}. Schematic matches: {m}/{t}.": "원본 기록: {n}개. 노선도 일치: {m}/{t}.",
-  "🔠 Character-length filter (글자수)": "🔠 글자 수 필터",
-  "한글 글자수": "한글 글자 수", "English letters": "영문 글자 수",
-  "Sort: route order (connected)": "정렬: 노선 순서", "Sort: A → Z (English)": "정렬: A → Z (영문)", "Sort: 가나다 (Korean)": "정렬: 가나다 (한글)",
-  "Transfers only (환승역)": "환승역만",
+  "🔠 Character-length filter": "🔠 글자 수 필터",
+  "Korean character count": "한글 글자수", "Character count language": "글자수 기준 언어", "Sort order": "정렬 방식", "English letter count": "영문 글자수",
+  "Sort: route order (connected)": "정렬: 노선 순서", "Sort: A → Z (English)": "정렬: A → Z (영문)", "Sort: 가나다 (Korean)": "정렬: 가나다",
+  "Transfers only": "환승역만", "6+ letters": "6글자 이상", "All Lines": "전체 노선",
   "Filter by station or line name…": "역 또는 노선 이름으로 필터…",
   "{n} stations": "역 {n}개", "{n} stops": "{n}개 역", "express service": "급행 운행",

--- V1.4/index.html
+++ V1.5/index.html
@@ -81,9 +81,9 @@
         <div id="lgrid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(155px,1fr));gap:6px;margin:10px 0"></div>
         <div class="card">
-          <b>🔠 Character-length filter (글자수)</b> <span class="mu" id="fcnt"></span>
+          <b>🔠 Character-length filter</b> <span class="mu" id="fcnt"></span>
           <div style="margin:6px 0;display:flex;gap:5px;flex-wrap:wrap" id="lens"></div>
           <div style="display:flex;gap:6px;flex-wrap:wrap">
-            <select id="cl"><option value="ko">한글 글자수</option><option value="en">English letters</option></select>
-            <select id="so">
+            <select id="cl" aria-label="Character count language"><option value="ko">Korean character count</option><option value="en">English letter count</option></select>
+            <select id="so" aria-label="Sort order">
               <option value="o">Sort: route order (connected)</option>
               <option value="en">Sort: A → Z (English)</option>
@@ -91,5 +91,5 @@
             </select>
             <label class="mu" style="display:flex;align-items:center;gap:4px">
-              <input type="checkbox" id="tr" style="padding:0"> Transfers only (환승역)
+              <input type="checkbox" id="tr" style="padding:0"> Transfers only
             </label>
           </div>

--- V1.4/styles.css
+++ V1.5/styles.css
@@ -568,2 +568,5 @@
 #len-sel { min-width: 68px; }
 
+/* Lines grid: the secondary text of the selected tile must stay readable on the highlight colour */
+#lgrid button.on .mu { color: inherit; opacity: .92; }
+
```
