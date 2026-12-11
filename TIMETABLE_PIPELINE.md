# Timetable pipeline (multi-operator)

`python tools/build_train_intervals.py` rebuilds everything from `data-sources/timetable/`:

| Output | Purpose |
|---|---|
| `train-intervals.js` | per station / line / day type / direction / period: average headway, train count, first, last train |
| `timetable-coverage.js` | data for the in-app **Timetable coverage** dashboard (⋯ menu) |
| `reports/timetable/*` | validation + coverage reports (see below) |

Needs `pip install openpyxl` (only to read `.xlsx`). `--export-normalized out.csv.gz` writes the unified model for audit.

## Architecture (`tools/timetable/`)

```
schema.py        detect_schema(): content-based detection of every file/sheet
normalizers.py   source format -> TimetableRecord (the unified model)
operators.py     source line name -> operator -> registry line key (mapping table, not data)
stations.py      registry + matching: code -> Korean name -> English name -> aliases
alias_inference.py / station_aliases.json   evidence-backed aliases (derive_station_aliases.py)
frequency.py     windows, average headway, count, first/last; stated-headway bands
pipeline.py      orchestration, de-duplication, source precedence, coverage
reports.py       validation + coverage reports
```

Unified model: `operator, line, stationNameKo, stationNameEn, stationCode, serviceType, direction, weekdayType, departureTime, arrivalTime, trainNumber`
(plus audit fields `lineKey, stationId, sourceFile, sourceRow, matchMethod`). Times are service-day clock strings and may exceed 24:00:00.

## Detected schemas

* `seoul-metro-csv` - Lines 1-9, unchanged semantics (regression-tested against an independent recomputation).
* `national-standard` - the multi-operator workbook `전체_도시철도운행정보_*.xlsx`. Four row layouts, classified per row:
  * **stop** rows - one row per stop, real time cells (Suin-Bundang, Gyeongui-Jungang, Gyeonggang, Gyeongchun, Seohae)
  * **packed** trains - one row per train, stops/times in delimited cells; three delimiter dialects and code-less AREX time cells (Shinbundang, Ui-Sinseol, Sillim, Gimpo, Incheon 1, Uijeongbu, AREX)
  * **band** - "운영시간 7:00 ~ 21:00 운행간격 6분" instead of times (Yongin EverLine)
  * **range** - "운행시격 2분30초~10분" instead of times (Incheon Line 2)
* `generic-stop-rows` - any per-operator per-stop CSV/XLSX whose headers match the synonym table in `schema.py`; the mapping used is recorded in `schema_detection.json`.
* Recognised non-timetable files (e.g. ridership) are skipped *and listed*; unrecognised files are an error-level finding.

## Rules that keep the data honest

* Nothing is interpolated or estimated. Band lines yield a value only when ONE stated headway covers the whole period, marked `basis: "stated-headway"` with no count/first/last. Range-only lines (Incheon 2) are not counted as covered; the range is shown as a range.
* After-midnight `00:xx` times become `24:xx` when a train's clock wraps (>=12 h drop).
* One impossible cell inside an otherwise consistent train is blanked (reported with its original value); a train that is inconsistent in any other way is excluded from frequency (reported). Records stay in the unified output.
* `휴일` is mapped to Sunday/Holiday only; Saturday is never assumed.
* Station codes are used for matching only on lines where they were verified against registry codes (Shinbundang). Elsewhere they are stop numbers 001..N or not comparable, and names are used.
* Several Korail stations appear in abbreviated/legacy form (`대모산`, `신판교`, `디엠시`...). They are resolved by 33 aliases in `station_aliases.json`, each derived from train stop-sequence evidence (see `derive_station_aliases.py`; review the diff).
* Exact duplicate records are excluded and listed; a line supplied by several files uses the newest file, the rest are reported as superseded.

## Reports (`reports/timetable/`)

`validation-report.md|json`, `stations_with_timetable.csv`, `stations_without_timetable.csv`, `unmatched_station_names.csv`, `station_name_resolutions.csv`, `duplicate_stations.csv`, `duplicate_train_records.csv`, `reused_train_numbers.csv`, `data_quality_issues.csv`, `source_inventory.csv`, `schema_detection.json`, `coverage-report.md`, `coverage_by_operator.csv`, `coverage_by_station.csv`.

## Tests

`python -m unittest discover -s tools -p "test_*.py"` and `node tools/e2e-suite-timetable.js` (results in `tools/TEST_RESULTS_TIMETABLE.json`).
