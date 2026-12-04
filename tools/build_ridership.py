#!/usr/bin/env python3
"""Build the legacy October 2026 dataset from the official CARD_SUBWAY_MONTH CSV."""

import argparse
import calendar
import csv
import datetime
import json
import re
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SOURCE_COLUMNS = [
    "사용일자",
    "노선명",
    "역명",
    "승차총승객수",
    "하차총승객수",
    "등록일자",
]
LINE_NAME_TO_IDS = {
    **{f"{n}호선": {str(n)} for n in range(1, 10)},
    "경부선": {"1"},
    "경인선": {"1"},
    "경원선": {"1", "경의선"},
    "장항선": {"1"},
    "일산선": {"3"},
    "과천선": {"4"},
    "안산선": {"4"},
    "공항철도1호선": {"공항철도"},
    "공항철도": {"공항철도"},
    "경의선": {"경의선"},
    "중앙선": {"경의선"},
    "경춘선": {"경춘선"},
    "분당선": {"수인분당선"},
    "수인선": {"수인분당선"},
    "경강선": {"경강선"},
    "서해선": {"서해선"},
    "신림선": {"신림선"},
    "우이신설선": {"우이신설경전철"},
    "우이신설경전철": {"우이신설경전철"},
    "9호선2~3단계": {"9"},
}


def normalize(value):
    value = unicodedata.normalize("NFKC", str(value or ""))
    value = re.sub(r"\s+", "", value)
    return value[:-1] if value.endswith("역") else value


def base_name(value):
    return re.sub(r"\([^)]*\)", "", normalize(value))


def load_station_data(path):
    text = path.read_text(encoding="utf-8")
    data_match = re.search(
        r"const D = (\{.*\});\s*\n\nconst BRANCH_NAMES",
        text,
        re.DOTALL,
    )
    display_match = re.search(
        r"const DISPLAY_NAMES = (\{.*?\});\s*\nST\.forEach",
        text,
        re.DOTALL,
    )
    if not data_match or not display_match:
        raise ValueError(f"Could not parse station registry from {path}")
    return json.loads(data_match.group(1)), json.loads(display_match.group(1))


def build_registry(data, display_names):
    line_ids = [set(station[8]) for station in data["S"]]
    for route in data["R"]:
        for station_id in route[3]:
            line_ids[station_id].add(route[1])

    names = defaultdict(set)
    for station_id, station in enumerate(data["S"]):
        labels = [station[0], *station[9]]
        labels.extend(
            item["ko"] for item in display_names.get(station[0], {}).values()
        )
        for label in labels:
            names[normalize(label)].add(station_id)
            names[base_name(label)].add(station_id)
    return line_ids, names


def match_station(line_name, station_name, line_ids, names):
    line_key = normalize(line_name)
    compatible_lines = LINE_NAME_TO_IDS.get(line_key)
    if not compatible_lines:
        return None, "unmapped-line"

    candidates = names.get(normalize(station_name), set())
    if not candidates:
        candidates = names.get(base_name(station_name), set())
    if not candidates:
        return None, "unmatched-name"
    candidates = [i for i in candidates if line_ids[i] & compatible_lines]
    if not candidates:
        return None, "line-mismatch"
    if len(candidates) == 1:
        return candidates[0], None
    return None, "ambiguous-match"


def build(source, station_data, output):
    data, display_names = load_station_data(station_data)
    line_ids, names = build_registry(data, display_names)

    raw_rows = matched_rows = extra_blank_rows = 0
    ignored = Counter()
    matched_pairs = set()
    dates = set()
    totals = defaultdict(lambda: {"boardings": 0, "alightings": 0})
    daily = defaultdict(lambda: defaultdict(int))

    with source.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.reader(stream)
        header = next(reader, None)
        if header != SOURCE_COLUMNS:
            raise ValueError(f"Unexpected CSV columns: {header!r}")

        for row_number, row in enumerate(reader, start=2):
            if not row:
                continue
            raw_rows += 1
            if len(row) == len(SOURCE_COLUMNS) + 1 and row[-1] == "":
                row = row[:-1]
                extra_blank_rows += 1
            if len(row) != len(SOURCE_COLUMNS):
                raise ValueError(f"Unexpected column count on CSV row {row_number}")

            date, source_line, source_station, boardings, alightings, _ = row
            try:
                service_date = datetime.datetime.strptime(date, "%Y%m%d").date().isoformat()
                boarding_count = int(boardings)
                alighting_count = int(alightings)
            except (ValueError, IndexError) as error:
                raise ValueError(f"Invalid value on CSV row {row_number}") from error
            if boarding_count < 0 or alighting_count < 0:
                raise ValueError(f"Negative passenger count on CSV row {row_number}")

            station_id, reason = match_station(
                source_line, source_station, line_ids, names
            )
            if reason:
                ignored[reason] += 1
                continue

            dates.add(service_date)
            matched_rows += 1
            matched_pairs.add((source_line, source_station))
            totals[station_id]["boardings"] += boarding_count
            totals[station_id]["alightings"] += alighting_count
            daily[station_id][service_date] += boarding_count + alighting_count

    if not dates:
        raise ValueError("No matching ridership rows found")
    months = {date[:7] for date in dates}
    if len(months) != 1:
        raise ValueError(f"Expected one reporting month, found {sorted(months)}")
    report_month = months.pop()
    year, month = (int(part) for part in report_month.split("-"))
    period_days = calendar.monthrange(year, month)[1]
    ranked_ids = [
        station_id
        for station_id, report in daily.items()
        if len(report) == period_days
    ]
    ranked_ids.sort(
        key=lambda station_id: (
            -sum(daily[station_id].values()) / len(daily[station_id]),
            station_id,
        )
    )

    ranks = {}
    previous_value = None
    current_rank = 0
    for position, station_id in enumerate(ranked_ids, start=1):
        value = sum(daily[station_id].values()) / period_days
        if value != previous_value:
            current_rank = position
            previous_value = value
        ranks[station_id] = current_rank

    ranked_count = len(ranked_ids)
    stations = {}
    for station_id, report in totals.items():
        rider_days = daily[station_id]
        coverage_days = len(rider_days)
        monthly_total = report["boardings"] + report["alightings"]
        rank = ranks.get(station_id)
        stations[str(station_id)] = {
            "monthlyBoardings": report["boardings"],
            "monthlyAlightings": report["alightings"],
            "monthlyTotal": monthly_total,
            "dailyRidership": round(monthly_total / coverage_days, 2),
            "coverageDays": coverage_days,
            "rank": rank,
            "percentile": (
                round(100 * (ranked_count - rank + 1) / ranked_count, 2)
                if rank is not None
                else None
            ),
        }

    payload = {
        "meta": {
            "sourceFile": source.name,
            "sourceMonth": report_month,
            "sourceColumns": SOURCE_COLUMNS,
            "rawRows": raw_rows,
            "matchedRows": matched_rows,
            "ignoredRows": raw_rows - matched_rows,
            "ignoredRowsByReason": dict(sorted(ignored.items())),
            "extraBlankColumnRows": extra_blank_rows,
            "sourceStationLinePairs": len(matched_pairs),
            "matchedStations": len(stations),
            "rankedStations": ranked_count,
            "partialCoverageStations": len(stations) - ranked_count,
            "reportingDates": sorted(dates),
            "periodDays": period_days,
            "dailyMeasure": (
                "Monthly sum of official boardings plus alightings divided by "
                "the station's observed reporting days; full-period coverage "
                "is required for network rank and percentile."
            ),
            "rankingMethod": (
                "Descending average daily total across stations with complete "
                "calendar-month reporting; equal totals share competition rank."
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
        default=ROOT / "data-sources" / "ridership" / "CARD_SUBWAY_MONTH_202610.csv",
    )
    parser.add_argument("--station-data", type=Path, default=ROOT / "data.js")
    parser.add_argument(
        "--output",
        type=Path,
        default=ROOT / "ridership-monthly-202610.js",
    )
    args = parser.parse_args()
    payload = build(args.source, args.station_data, args.output)
    print(json.dumps(payload["meta"], ensure_ascii=True, indent=2))


if __name__ == "__main__":
    main()
