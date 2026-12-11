# Timetable coverage report

Registry: **654** unique stations, **799** station-line pairs (a transfer station counts once per operator).
Covered station-line pairs: **763** (95.5 %). Unique stations with at least one covered line: **628**.

| Operator | Total stations | Covered | Missing | % complete | Per-train times | Published headway only | With computed headway |
|---|---:|---:|---:|---:|---:|---:|---:|
| Seoul Metro | 458 | 458 | 0 | 100.0 | 458 | 0 | 458 |
| Shinbundang Line | 16 | 16 | 0 | 100.0 | 16 | 0 | 16 |
| Suin-Bundang Line | 63 | 63 | 0 | 100.0 | 63 | 0 | 63 |
| Gyeongui-Jungang Line | 57 | 57 | 0 | 100.0 | 57 | 0 | 57 |
| Gyeonggang Line | 12 | 12 | 0 | 100.0 | 12 | 0 | 12 |
| Gyeongchun Line | 25 | 25 | 0 | 100.0 | 25 | 0 | 24 |
| GTX-A | 9 | 0 | 9 | 0.0 | 0 | 0 | 0 |
| AREX | 14 | 14 | 0 | 100.0 | 14 | 0 | 14 |
| Seohae Line | 21 | 21 | 0 | 100.0 | 21 | 0 | 21 |
| Ui-Sinseol LRT | 13 | 13 | 0 | 100.0 | 13 | 0 | 13 |
| Yongin EverLine | 15 | 15 | 0 | 100.0 | 0 | 15 | 0 |
| Gimpo Goldline | 10 | 10 | 0 | 100.0 | 10 | 0 | 10 |
| Incheon Line 1 | 33 | 33 | 0 | 100.0 | 33 | 0 | 33 |
| Incheon Line 2 | 27 | 0 | 27 | 0.0 | 0 | 0 | 0 |
| Uijeongbu LRT | 15 | 15 | 0 | 100.0 | 15 | 0 | 15 |
| Sillim Line | 11 | 11 | 0 | 100.0 | 11 | 0 | 11 |

## Why coverage is not 100 %

- **GTX-A** - No timetable for this line exists in the supplied files.
- **Yongin EverLine** - The source publishes operating-hours/headway bands instead of train times. Only periods fully covered by one stated headway are shown (day types with bands: DAY, END); counts and first/last train are not available.
- **Incheon Line 2** - The source gives only a published headway range (3m~10m) per train row, with no per-train times, so no period average, train count or first/last train can be computed. Not counted as covered.

Definitions: *covered* = the station-line has per-train departure times, or a published headway band that fully covers at least one period. *With computed headway* = at least one period has two or more departures, so an average gap exists. Stations are never counted as covered on the strength of estimates.
