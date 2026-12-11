# Timetable validation report

## Sources and detected schemas

| File | Kind | Schema | Records used |
|---|---|---|---:|
| 서울교통공사_서울 도시철도 열차운행시각표_20260901.csv | timetable | seoul-metro-csv | 423107 |
| 전체_도시철도운행정보_20260630.xlsx | timetable | national-standard | 135975 |

## Source rows by line

| Source line | Rows | Status |
|---|---:|---|
| 1호선 | 88573 | ingested |
| 2호선 | 61861 | ingested |
| 3호선 | 42753 | ingested |
| 4호선 | 47569 | ingested |
| 5호선 | 50124 | ingested |
| 6호선 | 29635 | ingested |
| 7호선 | 49617 | ingested |
| 8호선 | 19077 | ingested |
| 9호선 | 33898 | ingested |
| 경강선 | 2565 | ingested |
| 경부선 | 26710 | not ingested - Korail section of Seoul Line 1 - not in the requested operator list |
| 경의중앙선 | 16485 | ingested |
| 경인선 | 36197 | not ingested - Korail section of Seoul Line 1 - not in the requested operator list |
| 경춘선 | 4321 | ingested |
| 광주1호선 | 15881 | not ingested - Outside the Seoul-area station registry |
| 김포골드라인 | 866 | ingested |
| 대구도시철도 1호선 | 824 | not ingested - Outside the Seoul-area station registry |
| 대구도시철도 2호선 | 824 | not ingested - Outside the Seoul-area station registry |
| 대구도시철도 3호선 | 888 | not ingested - Outside the Seoul-area station registry |
| 대전 도시철도 1호선 | 460 | not ingested - Outside the Seoul-area station registry |
| 동해선 | 4342 | not ingested - Outside the Seoul-area station registry |
| 부산 도시철도 1호선 | 1046 | not ingested - Outside the Seoul-area station registry |
| 부산 도시철도 2호선 | 998 | not ingested - Outside the Seoul-area station registry |
| 부산 도시철도 3호선 | 904 | not ingested - Outside the Seoul-area station registry |
| 부산 도시철도 4호선 | 884 | not ingested - Outside the Seoul-area station registry |
| 부산김해경전철 | 394 | not ingested - Outside the Seoul-area station registry |
| 서울 도시철도 1호선 | 1576 | not ingested - Superseded: the dated Seoul Metro CSV already supplies Lines 1-9 in full |
| 서울 도시철도 2호선 | 1818 | not ingested - Superseded: the dated Seoul Metro CSV already supplies Lines 1-9 in full |
| 서울 도시철도 3호선 | 773 | not ingested - Superseded: the dated Seoul Metro CSV already supplies Lines 1-9 in full |
| 서울 도시철도 4호선 | 896 | not ingested - Superseded: the dated Seoul Metro CSV already supplies Lines 1-9 in full |
| 서울 도시철도 5호선 | 774 | not ingested - Superseded: the dated Seoul Metro CSV already supplies Lines 1-9 in full |
| 서울 도시철도 6호선 | 591 | not ingested - Superseded: the dated Seoul Metro CSV already supplies Lines 1-9 in full |
| 서울 도시철도 7호선 | 752 | not ingested - Superseded: the dated Seoul Metro CSV already supplies Lines 1-9 in full |
| 서울 도시철도 8호선 | 566 | not ingested - Superseded: the dated Seoul Metro CSV already supplies Lines 1-9 in full |
| 서울 도시철도 9호선 | 880 | not ingested - Superseded: the dated Seoul Metro CSV already supplies Lines 1-9 in full |
| 서해선 | 5936 | ingested |
| 수도권 경량도시철도 신림선 | 696 | ingested |
| 수도권 경량도시철도 우이신설선 | 940 | ingested |
| 수도권 도시철도 7호선 | 416 | not ingested - Line 7 extension - not in the requested operator list |
| 수인분당선 | 25697 | ingested |
| 신분당선 | 866 | ingested |
| 안산과천선 | 33067 | not ingested - Korail section of Seoul Line 4 - not in the requested operator list |
| 에버라인 | 526 | ingested |
| 의정부 | 793 | ingested |
| 인천국제공항선 | 794 | ingested |
| 인천지하철 1호선 | 574 | ingested |
| 인천지하철 2호선 | 840 | ingested |
| 일산선 | 29065 | not ingested - Korail section of Seoul Line 3 - not in the requested operator list |

## Code reliability (are source station codes comparable with registry codes?)

- 경강선: stop rows without station codes - names used for matching
- 경의선: stop rows without station codes - names used for matching
- 경춘선: stop rows without station codes - names used for matching
- 공항철도: numbers are stop sequence 001..N, not station codes - names used for matching
- 김포도시철도: numbers are stop sequence 001..N, not station codes - names used for matching
- 서해선: stop rows without station codes - names used for matching
- 수인분당선: stop rows without station codes - names used for matching
- 신림선: numbers are stop sequence 001..N, not station codes - names used for matching
- 신분당선: codes match registry codes (code/name agree 16, disagree 0) - codes used for matching
- 용인경전철: numbers are stop sequence 001..N, not station codes - names used for matching
- 우이신설경전철: numbers are stop sequence 001..N, not station codes - names used for matching
- 의정부경전철: numbers are stop sequence 001..N, not station codes - names used for matching
- 인천2호선: stop rows without station codes - names used for matching
- 인천선: codes not comparable with registry codes (code/name agree 0, disagree 0) - names used for matching

## Station matching

- Unmatched source station names: **0** (see unmatched_station_names.csv)
- Duplicate-station findings: **2** (see duplicate_stations.csv)
- Exact duplicate train records detected and excluded: **0**
- Train numbers reused for more than one trip on the same day type: **0** (see reused_train_numbers.csv; informational)
- Curated aliases in use: **33** (tools/timetable/station_aliases.json, each with evidence)

## Data-quality findings

| Severity | Code | Line | Count | Action | What it means |
|---|---|---|---:|---|---|
| error | invalid-time | 인천지하철 1호선 | 1 | flagged | Time token could not be parsed; the stop keeps no value for it. |
| error | invalid-time | 수도권 경량도시철도 신림선 | 1 | flagged | Time token could not be parsed; the stop keeps no value for it. |
| error | packed-length-mismatch | 인천지하철 1호선 | 1 | excluded | Station and time tokens could not be paired by code or position; train kept out of the engine. |
| error | train-times-inconsistent | 김포골드라인 | 2 | excluded-from-frequency | Times go backwards between stops and no single cell explains it (not midnight, not rounding). The train's own times contradict its stop order, so it is excluded from frequency calculations rather than guessed at; the records stay in the unified output. |
| error | train-times-inconsistent | 인천지하철 1호선 | 1 | excluded-from-frequency | Times go backwards between stops and no single cell explains it (not midnight, not rounding). The train's own times contradict its stop order, so it is excluded from frequency calculations rather than guessed at; the records stay in the unified output. |
| error | train-times-inconsistent | 수도권 경량도시철도 신림선 | 30 | excluded-from-frequency | Times go backwards between stops and no single cell explains it (not midnight, not rounding). The train's own times contradict its stop order, so it is excluded from frequency calculations rather than guessed at; the records stay in the unified output. |
| warning | missing-departure-mid-train | 인천지하철 1호선 | 14 | flagged | A non-terminal stop has no departure time. |
| warning | outlier-time-removed | 김포골드라인 | 63 | corrected | One time cell contradicts the rest of its train (removing only that cell makes the train consistent). The single value was blanked, not replaced; the rest of the train is used. |
| warning | outlier-time-removed | 인천지하철 1호선 | 28 | corrected | One time cell contradicts the rest of its train (removing only that cell makes the train consistent). The single value was blanked, not replaced; the rest of the train is used. |
| warning | partial-explicit-trips-on-band-line | 용인경전철 | 112 | excluded-from-frequency | Line publishes headway bands; the few explicit trips (first/last runs) are not a full timetable and would distort counts, so they are not counted. They remain in the unified records. |
| info | headway-range-arrival-departure-differ | 인천지하철 2호선 | 372 | flagged | Arrival and departure columns state different headway ranges; the departure column is used. |
| info | midnight-rollover | 인천국제공항선 | 18 | corrected | After-midnight times stored as 00:xx were moved to 24:xx (+24h) so the train's clock is monotonic. |
| info | midnight-rollover | 김포골드라인 | 71 | corrected | After-midnight times stored as 00:xx were moved to 24:xx (+24h) so the train's clock is monotonic. |
| info | midnight-rollover | 경춘선 | 12 | corrected | After-midnight times stored as 00:xx were moved to 24:xx (+24h) so the train's clock is monotonic. |
| info | midnight-rollover | 경강선 | 4 | corrected | After-midnight times stored as 00:xx were moved to 24:xx (+24h) so the train's clock is monotonic. |
| info | midnight-rollover | 경의중앙선 | 23 | corrected | After-midnight times stored as 00:xx were moved to 24:xx (+24h) so the train's clock is monotonic. |
| info | midnight-rollover | 서해선 | 8 | corrected | After-midnight times stored as 00:xx were moved to 24:xx (+24h) so the train's clock is monotonic. |
| info | midnight-rollover | 신분당선 | 16 | corrected | After-midnight times stored as 00:xx were moved to 24:xx (+24h) so the train's clock is monotonic. |
| info | midnight-rollover | 수도권 경량도시철도 신림선 | 2 | corrected | After-midnight times stored as 00:xx were moved to 24:xx (+24h) so the train's clock is monotonic. |
| info | midnight-rollover | 수인분당선 | 22 | corrected | After-midnight times stored as 00:xx were moved to 24:xx (+24h) so the train's clock is monotonic. |
| info | train-starts-after-midnight | 인천국제공항선 | 2 | corrected | First time of the train is before 04:00; treated as the previous service day (+24h). |
| info | train-starts-after-midnight | 김포골드라인 | 6 | corrected | First time of the train is before 04:00; treated as the previous service day (+24h). |
| info | train-starts-after-midnight | 신분당선 | 2 | corrected | First time of the train is before 04:00; treated as the previous service day (+24h). |
| info | train-starts-after-midnight | 수도권 경량도시철도 신림선 | 10 | corrected | First time of the train is before 04:00; treated as the previous service day (+24h). |

Nothing is dropped silently: every excluded or corrected record is counted above and sampled in data_quality_issues.csv.
