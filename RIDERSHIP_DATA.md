# Ridership data

## Authoritative source

`data-sources/ridership/CARD_SUBWAY_MONTH_202610.csv` is the supplied official
Seoul subway monthly card-ridership file for October 2026. The application does
not estimate or synthesize ridership. It loads the generated `ridership.js`
dataset, which is built from this CSV and the station registry in `data.js`.

The six source columns are `사용일자` (service date), `노선명` (line), `역명`
(station), `승차총승객수` (boardings), `하차총승객수` (alightings), and
`등록일자` (registration date). The supplied file has an additional empty
seventh field on every data row; the builder accepts that specific anomaly and
rejects other unexpected row shapes.

## Matching and exclusions

`tools/build_ridership.py` normalizes whitespace and Unicode, then matches
Korean station names against canonical names, aliases, and line-specific display
names. It uses a parenthetical-name fallback and the source-line compatibility
map to disambiguate matches. Unmatched, ambiguous, and line-incompatible records
are excluded rather than guessed. The generated October 2026 dataset matches
19,080 of 19,088 rows; the remaining eight are line mismatches, including
source rows for 계양, 검암, and 김포공항 labeled as 경의선.

## Displayed measures

- Daily ridership is the official monthly sum of boardings plus alightings,
  divided by the number of reporting days observed for that station.
- Network rank is descending average daily ridership. Stations need all 31
  October reporting days to receive a rank or percentile; ties share competition
  rank. Partial-coverage stations still show their observed-day average and
  coverage, but are explicitly marked as unranked.
- The station category uses rank cutoffs at the top 1%, 5%, 10%, and 25% of
  fully covered stations, with remaining ranked stations in the final group.
  Tied ranks can make a cutoff group larger than its nominal percentage.
- Lines-page highest/lowest sorting uses the observed-day average; it does not
  call ridership a crowding or congestion level.
- Lines-page adjacent distances and route-detail segment distances are shown
  only when the station pair is adjacent on a known route and an official
  distance exists in `travel-times.js`. No distance is inferred for display.

The generated dataset currently covers 529 application stations: 527 have
complete-month rankings and two have partial coverage. These counts are emitted
as metadata by the builder and are not hard-coded into the UI.

## Regeneration

From the repository root, run:

```powershell
python tools\build_ridership.py
```

The command rewrites `ridership.js` and prints a metadata report. Review
`ignoredRowsByReason`, coverage, and the source month before shipping an updated
dataset.
