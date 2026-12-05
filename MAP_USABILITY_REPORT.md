# Seoul Metro Hub V1.9 Map Usability Report

## Summary

The audit covered station selection on the Geo and English/Korean schematic maps, route overlays, station pickers, search and coverage dialogs, and responsive layouts. The main problems were undersized or zoom-dependent station targets, dialogs with constrained content, and Line 5 branch stations missing from the line's ordered picker data.

## Findings and changes

- **Geo map:** Added an invisible 44 CSS-pixel interaction target for each station and nearest-station resolution for overlapping targets. Route polylines and route pins remain non-interactive; tooltip and map-control regions no longer obstruct station input.
- **Schematic maps:** Added invisible station targets that retain a 44 CSS-pixel interaction size while the SVG viewBox changes. Added nearest-station resolution and keyboard/hover support. The Korean and English schematics use the same station interaction layer.
- **Station coverage:** 472 of 654 stations have schematic positions (284 verified and 188 approximate). The other 182 remain explicitly unplaced; no schematic coordinates were invented. Coverage links select each unplaced station on the Geo map.
- **Pickers and dialogs:** Picker lists and coverage content scroll within viewport-bounded dialogs. Short landscape layouts are supported. Search dialog scrolling, keyboard focus containment, Escape dismissal, and focus restoration were checked.
- **Line 5:** Removed the exclusion that omitted the Hanam extension from its ordered station list. This restores the 10 stations after the shared Gangdong branch point: 길동, 굽은다리, 명일, 고덕, 상일동, 강일, 미사, 하남풍산, 하남시청, 하남검단산.

## Measured audit results

| Area | Result |
| --- | --- |
| Geo station inventory | 654 of 654 stations have Geo hit targets; all 654 station centers resolved during browser checks. |
| Schematic inventory | 472 of 472 positioned stations resolved during browser checks. |
| Schematic language modes | The same 472 targets were present in English and Korean; Gangnam selected correctly in both. |
| Unplaced schematic stations | 182 of 182 coverage links selected the corresponding station on the Geo map. |
| Route picker | 1,308 of 1,308 origin/destination station-row selections resolved to the intended station. |
| Transfer-station selection | Seoul Station, Wangsimni, Sindorim, Hongik Univ., Gangnam, and Sadang were clicked with route overlays present; all six selected correctly. |
| Near-center selection | Desktop clicks 20 pixels from station centers succeeded on both map types in browser checks. |
| Dialog layouts | Picker and coverage dialogs stayed within the viewport and their lists scrolled at desktop, iPhone portrait/landscape, and Android-sized portrait/landscape viewports. |
| Search dialog | At 390 × 844, the dialog stayed in bounds, showed scrollable results with 44+ pixel rows, trapped keyboard focus, and closed with Escape while restoring focus to its opener. |

Responsive viewport checks used 1366 × 800, 390 × 844, 844 × 390, 412 × 915, and 915 × 412. These are browser viewport checks, not tests on physical phones or tablets.

## Evidence screenshots

- [Geo map with station details](evidence/v19-geo-station.png)
- [English schematic](evidence/v19-schematic-desktop.png)
- [Mobile Geo map and station details](evidence/v19-map-mobile.png)
- [Route overlay](evidence/v19-route-overlay-desktop.png)
- [Picker in landscape](evidence/v19-picker-landscape.png)
- [Coverage dialog in landscape](evidence/v19-coverage-landscape.png)
- [Search dialog on mobile](evidence/v19-search-mobile.png)

## Validation and limitations

- `git diff --check`: passed.
- `python tools/test_build_train_intervals.py`: 4 tests passed.
- The application loaded in the integrated browser; Geo, schematic, Lines, and Route views were exercised. No application JavaScript exception was observed. Tile requests aborted while panning/zooming, which is expected map-tile behavior.
- Node.js, npm, Bun, and Deno are unavailable. Consequently `node --check app.js`, the new usability suite, and the repository's existing Node-based E2E suites could not be run. The added suite, including its real touchscreen-device taps, is present but not claimed as executed. Mobile dialog and map layouts were checked at emulated viewport sizes; physical-device touch behavior remains unverified.
