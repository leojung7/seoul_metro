# Official Train Interval Data

## Source

The generated [train-intervals.js](./train-intervals.js) is built from the supplied Seoul Metro timetable:

`data-sources/timetable/서울교통공사_서울 도시철도 열차운행시각표_20260901.csv`

The source is dated 2026-09-01 and contains 423,107 rows. The generator uses:

- `호선` (line)
- `역사명` (station name)
- `주중주말` (service day code)
- `방향` (direction)
- `열차출발시간` (scheduled departure time)

Arrival times are not used to calculate intervals. Rows with an empty departure time (12,565 rows) are excluded.

## Matching and coverage

Stations are matched by normalized Korean station name and compatible line using the existing station registry, aliases, and display-name variants. All 423,107 rows matched, covering 458 station-line pairs across 404 registry stations. The supplied timetable covers lines 1-9; stations/lines outside it show unavailable instead of an estimated value.

The source day codes are retained: `DAY` is displayed as Weekday, `SAT` as Saturday, and `END` as Sunday/Holiday.

## Calculation

For each station + line + source day code + direction:

1. Read `열차출발시간`; sort departures chronologically.
2. Convert the source's `00:00` service-day entries to `24:00`, consistent with its `24:xx` and `25:xx` after-midnight entries.
3. Use these half-open windows: morning peak `[07:00, 09:00)`, midday `[10:00, 16:00)`, evening peak `[17:00, 19:00)`, and late evening `[20:00, end of timetable service day)`.
4. Within each window, calculate gaps between consecutive scheduled departures and report their arithmetic mean. Directions are never mixed.
5. If fewer than two departures fall in a window, store no interval and display it as unavailable.

Rows are not interpolated, smoothed, or deduplicated. Same-time source departures are retained; their zero-second gap is part of the mean. Intervals are rounded to one decimal minute only for display. The source's two `00:00` departures are on Line 1 at Noryangjin on weekdays; they are treated as 24:00 so they fall in the late-evening window.

## Interface methodology

- Station details default to weekday and provide weekday, Saturday, and Sunday/Holiday selectors, with all four time windows and direction-specific values.
- Lines rows show the official weekday morning-peak intervals for the displayed line(s).
- Route best/worst intervals are the minimum/maximum available weekday morning-peak direction averages across station-line pairs actually visited by that route. Major stations are the visited stations with the highest official daily ridership.
- Route station details use the weekday morning-peak interval for the line(s) used by the route.
- These are timetable averages, not live arrivals or real-time predictions.

## Validation snapshot

- 423,107 of 423,107 timetable rows matched the station registry.
- 458 station-line pairs matched across 404 stations.
- 2,673 station/line/day/direction groups produced 10,692 window summaries.
- 10,690 window summaries have at least one interval; two have fewer than two departures and remain unavailable.
- Every generated average, departure count, and interval count was independently recomputed from the source CSV and matched exactly.

Rebuild with:

```powershell
python tools\build_train_intervals.py
```

Run the focused calculation tests with:

```powershell
python -m unittest discover -s tools -p "test_build_train_intervals.py"
```

## Multi-operator upgrade

Since the multi-operator upgrade the same output also covers Shinbundang, Suin-Bundang, Gyeongui-Jungang, Gyeonggang, Gyeongchun, AREX, Seohae, Ui-Sinseol, Yongin EverLine, Gimpo Goldline, Incheon Line 1, Uijeongbu LRT and Sillim (per-train times, or published headway bands for Yongin EverLine). GTX-A has no timetable in the supplied files and Incheon Line 2 only publishes a headway range, so neither is counted as covered.

Each window now also carries `firstSeconds` and `lastSeconds` (additive; the original three keys are unchanged and verified against an independent recomputation). Windows with `basis: "stated-headway"` come from a published headway band and have no count or first/last.

See `TIMETABLE_PIPELINE.md` for the architecture, rules and reports.
