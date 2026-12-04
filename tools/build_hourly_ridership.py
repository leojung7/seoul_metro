#!/usr/bin/env python3
"""Build ridership.js from the official monthly hourly subway-ridership archive."""

import argparse
import calendar
import csv
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

sys.dont_write_bytecode = True
from build_ridership import build_registry, load_station_data, match_station


ROOT = Path(__file__).resolve().parents[1]
SOURCE_PREFIX = ["사용월", "호선명", "지하철역"]
SOURCE_SUFFIX = "작업일자"
HOUR_COLUMN = re.compile(r"^(\d{2})시-(\d{2})시 (승차|하차)인원$")


def parse_header(header):
    if len(header) != 52 or header[:3] != SOURCE_PREFIX or header[-1] != SOURCE_SUFFIX:
        raise ValueError(f"Unexpected hourly CSV columns: {header!r}")

    hours = []
    for index in range(3, len(header) - 1, 2):
        boarding = HOUR_COLUMN.fullmatch(header[index])
        alighting = HOUR_COLUMN.fullmatch(header[index + 1])
        if (
            not boarding
            or not alighting
            or boarding.group(1, 2) != alighting.group(1, 2)
            or boarding.group(3) != "승차"
            or alighting.group(3) != "하차"
        ):
            raise ValueError(f"Unexpected hourly field pair: {header[index:index + 2]!r}")
        hours.append(f"{boarding.group(1)}:00-{boarding.group(2)}:00")
    if len(hours) != 24:
        raise ValueError(f"Expected 24 hourly periods, found {len(hours)}")
    return hours


def month_details(month):
    if not re.fullmatch(r"\d{6}", month):
        raise ValueError(f"Invalid reporting month: {month!r}")
    year, number = int(month[:4]), int(month[4:])
    if number < 1 or number > 12:
        raise ValueError(f"Invalid reporting month: {month!r}")
    return f"{year:04d}-{number:02d}", calendar.monthrange(year, number)[1]


def discover_latest_month(source):
    latest = None
    with source.open(encoding="cp949", newline="") as stream:
        reader = csv.reader(stream)
        header = next(reader, None)
        parse_header(header or [])
        row_count = 0
        for row_number, row in enumerate(reader, start=2):
            if len(row) != len(header):
                raise ValueError(f"Unexpected column count on CSV row {row_number}")
            month = row[0]
            if not re.fullmatch(r"\d{6}", month):
                raise ValueError(f"Invalid reporting month on CSV row {row_number}: {month!r}")
            latest = max(latest, month) if latest else month
            row_count += 1
    if not latest:
        raise ValueError("The hourly CSV contains no data rows")
    return latest, row_count


def build(source, station_data, output, report_month=None):
    latest_month, archive_rows = discover_latest_month(source)
    selected_month = report_month or latest_month
    month_label, period_days = month_details(selected_month)
    if selected_month > latest_month:
        raise ValueError(
            f"Requested month {selected_month} is newer than the source data ({latest_month})"
        )

    data, display_names = load_station_data(station_data)
    line_ids, names = build_registry(data, display_names)
    hours = []
    raw_rows = matched_rows = 0
    ignored = Counter()
    seen_pairs = set()
    station_totals = defaultdict(
        lambda: {
            "monthlyBoardings": 0,
            "monthlyAlightings": 0,
            "hourly": None,
        }
    )

    with source.open(encoding="cp949", newline="") as stream:
        reader = csv.reader(stream)
        header = next(reader, None)
        hours = parse_header(header or [])
        for row_number, row in enumerate(reader, start=2):
            if row[0] != selected_month:
                continue
            raw_rows += 1
            source_line, source_station = row[1], row[2]
            pair = (source_line, source_station)
            if pair in seen_pairs:
                raise ValueError(
                    f"Duplicate line/station row for {pair!r} in {selected_month}"
                )
            seen_pairs.add(pair)

            values = []
            for index in range(24):
                fields = row[3 + index * 2:5 + index * 2]
                try:
                    if not fields[0] or not fields[1]:
                        raise ValueError("blank passenger count")
                    boarding, alighting = int(fields[0]), int(fields[1])
                except ValueError as error:
                    raise ValueError(
                        f"Invalid hourly count on CSV row {row_number}, period "
                        f"{hours[index]}: {fields!r}"
                    ) from error
                if boarding < 0 or alighting < 0:
                    raise ValueError(
                        f"Negative hourly count on CSV row {row_number}, period {hours[index]}"
                    )
                values.append((boarding, alighting))

            station_id, reason = match_station(
                source_line, source_station, line_ids, names
            )
            if reason:
                ignored[reason] += 1
                continue

            matched_rows += 1
            report = station_totals[station_id]
            if report["hourly"] is None:
                report["hourly"] = [
                    {"hour": hours[index], "boardings": 0, "alightings": 0, "total": 0}
                    for index in range(24)
                ]
            for index, (boarding, alighting) in enumerate(values):
                report["hourly"][index]["boardings"] += boarding
                report["hourly"][index]["alightings"] += alighting
                report["hourly"][index]["total"] += boarding + alighting
                report["monthlyBoardings"] += boarding
                report["monthlyAlightings"] += alighting

    if raw_rows == 0:
        raise ValueError(f"No data rows found for reporting month {selected_month}")
    if matched_rows == 0:
        raise ValueError(f"No station rows matched the application for {selected_month}")

    ranked_ids = sorted(
        station_totals,
        key=lambda station_id: (
            -(
                station_totals[station_id]["monthlyBoardings"]
                + station_totals[station_id]["monthlyAlightings"]
            ),
            station_id,
        ),
    )
    ranks = {}
    previous_total = None
    current_rank = 0
    for position, station_id in enumerate(ranked_ids, start=1):
        report = station_totals[station_id]
        monthly_total = report["monthlyBoardings"] + report["monthlyAlightings"]
        if monthly_total != previous_total:
            current_rank = position
            previous_total = monthly_total
        ranks[station_id] = current_rank

    ranked_count = len(ranked_ids)
    stations = {}
    for station_id in ranked_ids:
        report = station_totals[station_id]
        monthly_boardings = report["monthlyBoardings"]
        monthly_alightings = report["monthlyAlightings"]
        monthly_total = monthly_boardings + monthly_alightings
        hourly = report["hourly"]
        peak_index = max(range(24), key=lambda index: hourly[index]["total"])
        peak_monthly = hourly[peak_index]["total"]
        rank = ranks[station_id]
        stations[str(station_id)] = {
            "monthlyBoardings": monthly_boardings,
            "monthlyAlightings": monthly_alightings,
            "monthlyTotal": monthly_total,
            "dailyRidership": round(monthly_total / period_days, 2),
            "rank": rank,
            "percentile": round(100 * (ranked_count - rank + 1) / ranked_count, 2),
            "peakHour": hourly[peak_index]["hour"],
            "peakHourIndex": peak_index,
            "peakHourMonthlyTotal": peak_monthly,
            "peakHourRidership": round(peak_monthly / period_days, 2),
            "hourly": hourly,
        }

    payload = {
        "meta": {
            "sourceFile": source.name,
            "sourceEncoding": "CP949",
            "sourceMonth": month_label,
            "sourceColumns": header,
            "archiveRows": archive_rows,
            "rawRows": raw_rows,
            "matchedRows": matched_rows,
            "ignoredRows": raw_rows - matched_rows,
            "ignoredRowsByReason": dict(sorted(ignored.items())),
            "sourceStationLinePairs": len(seen_pairs),
            "matchedStations": len(stations),
            "rankedStations": ranked_count,
            "periodDays": period_days,
            "hourLabels": hours,
            "dailyMeasure": (
                "Official monthly boardings plus alightings divided by the "
                "calendar days in the reporting month. The hourly source is a "
                "monthly aggregate, not a daily table."
            ),
            "hourlyMeasure": (
                "Official monthly boardings and alightings for each source hour "
                "are summed across the matched lines at each application station. "
                "Peak hour is the source period with the greatest combined monthly "
                "total; displayed peak riders per day divide that total by the "
                "calendar days in the reporting month."
            ),
            "rankingMethod": (
                "Descending average daily total across all application stations "
                "with matched rows for this month; equal monthly totals share "
                "competition rank."
            ),
            "matchingMethod": (
                "Exact normalized Korean station name, alias, or line-specific "
                "display name first; parenthetical suffix-stripped name fallback; "
                "then source-line compatibility disambiguation. Unmatched and "
                "ambiguous records are excluded."
            ),
        },
        "stations": stations,
    }
    output.write_text(
        "window.RIDERSHIP = "
        + json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
        + ";\n",
        encoding="utf-8",
    )
    return payload


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--source",
        type=Path,
        default=(
            ROOT
            / "data-sources"
            / "ridership"
            / "SEOUL_SUBWAY_HOURLY_RIDERSHIP_201501-202611.csv"
        ),
    )
    parser.add_argument("--month", help="YYYYMM; defaults to the latest source month")
    parser.add_argument("--station-data", type=Path, default=ROOT / "data.js")
    parser.add_argument("--output", type=Path, default=ROOT / "ridership.js")
    args = parser.parse_args()
    payload = build(args.source, args.station_data, args.output, args.month)
    print(json.dumps(payload["meta"], ensure_ascii=True, indent=2))


if __name__ == "__main__":
    main()
