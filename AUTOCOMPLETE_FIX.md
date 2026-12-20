# Route-page station autocomplete fix (iPhone / iPad / Android / desktop)

## Confirmed root cause
The Route fields `#ra` / `#rb` (and the header search `#q`) had **no autocomplete code at all**. They were plain
`<input list="dl">` bound to one `<datalist id="dl">` of 657 `<option>`s (value = Korean name, label = English name).
What was *confirmed here* (code + measurements in headless Chromium with iPhone emulation):

* all suggestion UI, filtering and touch handling belonged to the browser's native datalist popup; the app had no
  `input`/`touch`/`blur` handling, no dropdown element, nothing that could be positioned, scrolled or made touch-friendly;
* the datalist only knew the Korean name and the English label: **no aliases, no station codes, no per-line names, no
  Japanese names** (e.g. the alias `청량리(서울시립대입구)` was not in it), so even on desktop it did not follow the app's own
  search rules (`searchStations`);
* the fields were 14 px, had no `autocomplete/autocapitalize/autocorrect/spellcheck` attributes, and live inside a
  scrolling pane (`overflow:auto`), so any in-flow dropdown would have been clipped;
* the app already replaced the datalist with custom UI on phones for the *header* search (`#q` is hidden under 900 px in favour of
  `#mobile-search`) and for the station picker, but the Route fields were left on the datalist.

**Not verified (no WebKit/iOS in this environment):** the exact way iOS Safari / iOS Chrome (both WebKit) render or filter a datalist.
It is documented browser behaviour that iOS handles `<datalist>` very differently from desktop Chromium (compact suggestion strip instead of a
list, restricted matching, no control over styling or touch), and every iOS browser uses WebKit, which is consistent with "works on desktop,
unreliable on iPhone/iPad". Because the fix removes the dependency on `<datalist>` altogether, it does not depend on that diagnosis being exact.
Also unverified on devices: a 14 px field makes iOS zoom the page on focus (fixed: 16 px on touch/narrow screens).

## The fix
A single ordinary-DOM autocomplete (`acAttach` in `app.js`) now serves `#ra`, `#rb` and `#q`; `<datalist>` was removed.

* Matching: the app's existing `searchStations` rules (Korean, English, Japanese, aliases, codes, per-line names, partial text,
  case/space-insensitive) via a new `searchStationsScored` (same ordering; also reports which alias/code matched). Rows show the name in the
  active language + the other language, line badges, and the matched alias/code when it is not a visible name.
* Transfer stations list each line's own name (e.g. Line 7 **이수** and Line 4 총신대입구(이수)); the field value is the chosen name so
  `typedLine` still resolves the line.
* Internal id: the field stores `data-sid`/`data-sval`; `fieldStation()` uses the chosen id while the text is unchanged, otherwise the old
  text resolution. Swap, picker, "Origin/Destination" buttons keep the id too.
* Touch/pointer/mouse/keyboard: one selection path (`click` on the list, Enter on the keyboard) with a 300 ms guard against overlapping handlers;
  a tap in the list holds the list open while the field loses focus first (iOS order); mouse `mousedown` is prevented so desktop keeps focus;
  IME composition is committed (blur) before the value is set on touch; Arrow keys / Enter / Escape / Tab work (ARIA combobox).
* Layout: list is `position:fixed` on `<body>` (never clipped), z-index above modals, width fitted to the screen, 48 px rows, scrolls
  (`overscroll-behavior:contain`, `touch-action:pan-y`), opens above or below depending on room **inside the visual viewport** (re-positioned on
  `visualViewport` resize/scroll, window resize, orientation change, scroll), never extends under the keyboard, scrolls the field into view when
  there is no room. Repositioning no longer resets the list's own scroll offset.
* The destination list opens upwards when it would otherwise cover the Calculate button; a complete station name inserted in one step
  (paste / autofill / `fill`) opens no list, so existing "type then Calculate" flows work unchanged.
* Language switch while the list is open re-renders it; static i18n skips the list.

## Modified files
`app.js`, `index.html`, `styles.css`, `i18n.js`, `tools/e2e.js` (accepts any Playwright device profile). New: `tools/e2e-suite-autocomplete.js`,
`tools/shot-autocomplete-keyboard.js`, `tools/TEST_RESULTS_AUTOCOMPLETE.json`, `evidence/autocomplete-*.png`, this file.
(The package also contains the earlier Line 7 `이수` rename: `data.js`, `data-reconciliation/*`, and the two updated test assertions.)

## Testing (`node tools/e2e-suite-autocomplete.js`)
495 checks, 0 failed, on Chromium with device emulation: desktop 1366x800, iPhone 14 portrait + landscape, iPad (gen 7) portrait,
iPad Pro 11 landscape, Pixel 7 portrait + landscape. Each runs for origin and destination: partial Korean / English / aliases / station code,
transfer station (per-line names, id kept), similar names, longest name, many matches (touch drag / wheel scrolling), rapid typing, touch tap
selection with exactly one event, focus lost before the tap, keyboard navigation, outside tap, language switch while open, route calculation,
swap, station picker, keyboard-open simulations, header search on wide screens, no page errors.
Existing suites: no new failures versus the same suites on the previous project (the failures that exist there are unchanged).

### Limits of the testing (please read)
* **No real iPhone/iPad/Android device and no WebKit was available.** "iPhone/iPad/Pixel" above means Chromium with that device's viewport, touch input and user agent.
* The on-screen keyboard was simulated two ways: resizing the viewport (Android style) and a replaced `window.visualViewport` (iOS style), with a drawn keyboard in the screenshots.
  Real iOS keyboard, QuickType bar, IME and Safari toolbar behaviour must still be checked on devices.
