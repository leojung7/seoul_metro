# Geo Map Duplicate Segment Audit

## Summary

The audit found two independent rendering issues:

1. All Lines mode painted shared station-to-station corridors once per route. `RT` contains 776 adjacent-station hops, including 20 repeated station-pair groups and 21 extra route occurrences.
2. `geoPathBetween()` treated a closed geographic line as an open path. On Line 2, the City Hall–Euljiro 1-ga hop included 43 points spanning much of the network instead of following the short local arc. That stray geometry could make unrelated areas appear to have doubled tracks.

All Lines mode now paints each explicitly shared corridor once. Closed paths now choose the shorter arc between adjacent stations. Line-specific filters retain their original route geometry.

## Repeated station-pair inventory

“Before” is the count of route-hop renderings from `RT`. “After” is the count in All Lines mode. Four repeated pairs remain because they represent distinct routes/tracks rather than a shared corridor.

| Line(s) | Station A | Station B | Before | After | Classification |
|---|---|---|---:|---:|---|
| Line 1, Gyeongchun, Gyeongui-Jungang | 회기 (Hoegi) | 청량리 (Cheongnyangni) | 3 | 2 | Gyeongchun/Gyeongui-Jungang share one corridor; Line 1 remains separate |
| Line 2, Line 5 | 을지로4가 (Euljiro 4-ga) | 동대문역사문화공원 (Dongdaemun History & Culture Park) | 2 | 2 | Separate route tracks; retained |
| Line 4, Suin-Bundang | 한대앞 (Handaeap) | 중앙 (Jungang) | 2 | 1 | Shared corridor; deduplicated |
| Line 4, Suin-Bundang | 중앙 (Jungang) | 고잔 (Gojan) | 2 | 1 | Shared corridor; deduplicated |
| Line 4, Suin-Bundang | 고잔 (Gojan) | 초지 (Choji) | 2 | 1 | Shared corridor; deduplicated |
| Line 4, Suin-Bundang | 초지 (Choji) | 안산 (Ansan) | 2 | 1 | Shared corridor; deduplicated |
| Line 4, Suin-Bundang | 안산 (Ansan) | 신길온천 (Singil Oncheon) | 2 | 1 | Shared corridor; deduplicated |
| Line 4, Suin-Bundang | 신길온천 (Singil Oncheon) | 정왕 (Jeongwang) | 2 | 1 | Shared corridor; deduplicated |
| Line 4, Suin-Bundang | 정왕 (Jeongwang) | 오이도 (Oido) | 2 | 1 | Shared corridor; deduplicated |
| Line 6, Gyeongui-Jungang | 공덕 (Gongdeok) | 효창공원앞 (Hyochang Park) | 2 | 2 | Separate route tracks; retained |
| Gyeongchun, Gyeongui-Jungang | 회기 (Hoegi) | 중랑 (Jungnang) | 2 | 1 | Shared corridor; deduplicated |
| Gyeongchun, Gyeongui-Jungang | 중랑 (Jungnang) | 상봉 (Sangbong) | 2 | 1 | Shared corridor; deduplicated |
| Gyeongchun, Gyeongui-Jungang | 상봉 (Sangbong) | 망우 (Mangu) | 2 | 1 | Shared corridor; deduplicated |
| Seohae, Gyeongui-Jungang | 일산 (Ilsan) | 풍산 (Pungsan) | 2 | 1 | Shared corridor; deduplicated |
| Seohae, Gyeongui-Jungang | 풍산 (Pungsan) | 백마 (Baengma) | 2 | 1 | Shared corridor; deduplicated |
| Seohae, Gyeongui-Jungang | 백마 (Baengma) | 곡산 (Goksan) | 2 | 1 | Shared corridor; deduplicated |
| Seohae, Gyeongui-Jungang | 곡산 (Goksan) | 대곡 (Daegok) | 2 | 1 | Shared corridor; deduplicated |
| Seohae, Gyeongui-Jungang | 대곡 (Daegok) | 능곡 (Neunggok) | 2 | 1 | Shared corridor; deduplicated |
| Suin-Bundang, Gyeongui-Jungang | 청량리 (Cheongnyangni) | 왕십리 (Wangsimni) | 2 | 1 | Shared corridor; deduplicated |
| Suin-Bundang, Shinbundang | 정자 (Jeongja) | 미금 (Migeum) | 2 | 2 | Separate route tracks; retained |

The shared-corridor classification is an explicit, curated list in `app.js`; `data.js` supplies route sequences but no authoritative physical-track identifiers. A station-pair match is required before a corridor is deduplicated. Coordinate overlap alone is not used to infer shared tracks.

## Gangnam and Konkuk University

- Neither 강남 (Gangnam) nor 건대입구 (Konkuk University) is incident to a repeated adjacent station pair in `RT`.
- The Line 2 loop-path defect could nevertheless route a hop across distant parts of the loop, creating stray geometry in other neighborhoods. The closed-loop fix removes that path.
- At Konkuk University, Line 2 and Line 7 meet at the transfer station and have a coincident ~17 m endpoint connector in the geographic data. This is not a repeated station-pair corridor: the routes continue to different adjacent stations. It is retained as a localized transfer-point overlap, not classified as a duplicate track.

## Closed-loop path correction

The old path builder sorted the two projected distances on a line and always used the interval between them. That is correct for open lines but can select almost the entire circumference when a hop crosses the closure point of a loop.

The builder now detects a closed geometry (endpoints within 80 m), constructs both directional arcs between the projected stations, and uses the shorter path. Line 2 City Hall–Euljiro 1-ga changed from 43 generated points with network-wide bounds to 5 points spanning only the two stations; the resulting path is 0.58 km. A regression check scans every `RT` hop for paths more than three times the direct distance and over 3 km.

## Implementation and preservation

- `geoBaseRouteRuns("*")` skips only the second rendering of a listed shared corridor and splits runs where needed.
- A line-specific filter bypasses shared-corridor suppression, preserving each line’s own route styling and shape.
- Route overlays are separate from base-track drawing. The Seoul Station–Gangnam route still shows the three existing highlight strokes; its displayed result remains 25 minutes, 2 transfers, 12 stops, and approximately 11.5 km.
- `index.html` uses a new app script version query so a deployment does not keep a cached pre-fix `app.js`.

The base-hop count falls from 776 to 759; the base polyline-run count is 36 because routes are split around omitted shared hops. Four repeated station-pair groups remain intentionally. A coordinate-edge scan also finds short coincident edges around transfers; these are not treated as physical-track duplicates because route station pairs and track identity differ.

## Screenshots

The “before” shared-corridor image reproduces the original raw-route rendering by adding the duplicate corridor hops over the current base map. The “after” image shows the same map extent after deduplication.

| Area | Before | After |
|---|---|---|
| Gangnam | [Before](./evidence/geo-duplicate-before-gangnam.png) | [After](./evidence/geo-duplicate-after-gangnam.png) |
| Konkuk University | [Before](./evidence/geo-duplicate-before-konkuk.png) | [After](./evidence/geo-duplicate-after-konkuk.png) |
| Shared Line 4 / Suin-Bundang corridor | [Before](./evidence/geo-duplicate-before-shared-track.png) | [After](./evidence/geo-duplicate-after-shared-track.png) |
| Route highlight | — | [After](./evidence/geo-duplicate-after-route-highlight.png) |

## Validation

- Browser loaded the updated app; the map UI reports 654 stations and 654 verified coordinates.
- Audit counts: 33 routes, 776 source hops, 755 unique station pairs, 20 repeated station-pair groups, 21 extra source renderings.
- All Lines mode: 17 listed shared station pairs render once; 759 base hops across 36 base polyline runs; zero repeated shared-corridor keys.
- Four repeated station-pair groups remain as distinct routes.
- All 776 adjacent-hop paths pass the closed-loop locality check.
- Line-specific corridor membership remains intact.
- Route highlight retains all three overlay colors.
- No JavaScript exception was observed in the browser checks. Map-tile requests were occasionally aborted while moving the map.
- The new Node E2E suite is `tools/e2e-suite-geo-duplicates.js`. It could not be run because Node.js is unavailable in this environment; its core assertions were executed against the local app in the browser.
