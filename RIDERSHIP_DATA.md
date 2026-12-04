# Ridership data

## Active V1.8 source

`data-sources/ridership/SEOUL_SUBWAY_HOURLY_RIDERSHIP_201501-202611.csv` is
the supplied official Seoul subway monthly-by-hour ridership archive. It is
CP949 encoded and contains data from January 2015 through November 2026. The
application dataset is built from its latest complete month, November 2026.
The older October 2026 daily-card CSV is retained as a V1.7 source, but it is
not combined with the November hourly data; mixing months would make the
displayed ridership, rankings, and peaks inconsistent.

The November extract has 621 unique line/station rows. The builder matches 619
rows to 529 application stations. Two `경의선` rows (`검암`, `계양`) are excluded
as line mismatches; no station names or line assignments are guessed. Matching
uses the application registry in `data.js` and shared logic in
`tools/build_ridership.py`: normalized Korean names, aliases, line-specific
display names, parenthetical-name fallback, and source-line compatibility.
Matched line rows for the same physical application station are summed once;
this avoids listing transfer stations more than once.

The 52 source columns are `사용월` (reporting month), `호선명` (line),
`지하철역` (station), 24 boarding/alighting hourly pairs from 04:00–05:00
through 03:00–04:00, and `작업일자` (work date). Only numeric counts from the
selected month are used.

## Measures and charts

- Monthly boardings and alightings are sums of the official hourly fields across
  matched lines for each application station.
- Average daily riders are the monthly boardings plus alightings divided by the
  calendar days in the month (30 for November 2026). The archive is monthly
  aggregated and does not provide daily coverage dates; the UI does not claim
  observed-day coverage.
- Network rank orders stations by monthly total (equivalent to average daily
  total for the same month). Equal totals share competition rank. Percentile
  groups and station categories are calculated across the 529 matched stations.
- For each of the 24 official time periods, the dataset stores monthly
  boardings, alightings, and their sum. Peak hour is the period with the largest
  combined monthly total; ties use the first period in the source order.
  Displayed peak riders per day are that period's official monthly total divided
  by the calendar days in the reporting month.
- The station SVG uses all available official hourly totals, with bar heights
  scaled to that station's peak. It does not interpolate, smooth, or fill
  missing periods. If a station has no complete hourly record, the chart is
  omitted and “Hourly ridership data unavailable” is shown.
- Route ridership charts use unique stations present in the calculated route,
  ranked by the same official daily average. They show up to five stations per
  route; no stations outside the route are included.
- Lines-page ridership and sorting use the same November 2026 daily average.
  Stations without a matched record sort last. Adjacent distances continue to
  use only official distances in `travel-times.js`; no distance matrix is
  generated.

The generated `ridership.js` stores the reporting month, original source-column
names, match/exclusion counts, calculation descriptions, daily station totals,
rank/percentile, and all 24 station-hour values. The provided archive's
SHA-256 is
`C032A5FB50F8A07679FC08C400202D0D0EE966A525F31B611F607825227E545F`.

## Retained V1.7 October source

`data-sources/ridership/CARD_SUBWAY_MONTH_202610.csv` and
`tools/build_ridership.py` are retained for the V1.7 daily-card dataset. That
source matched 19,080 of 19,088 rows; the eight excluded rows are line
mismatches. Its daily averages use observed reporting days, and only stations
with all 31 October dates receive a rank (527 complete, two partial). The
legacy builder now writes `ridership-monthly-202610.js` by default, keeping it
from replacing the active V1.8 November hourly dataset.

## Regeneration

From the repository root, run:

```powershell
python tools\build_hourly_ridership.py
```

By default, the builder selects the newest month in the archive. To reproduce
this release explicitly:

```powershell
python tools\build_hourly_ridership.py --month 202611
```

The legacy daily-card builder remains available for the October 2026 V1.7
source. By default, it writes to `ridership-monthly-202610.js` rather than
overwriting the active hourly dataset:

```powershell
python tools\build_ridership.py
```

Review the printed metadata report, particularly `ignoredRowsByReason`, before
shipping an updated dataset.
