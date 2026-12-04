#!/usr/bin/env python3
"""Build interval summaries from the official Seoul Metro train timetable."""

import argparse
import csv
import json
import re
from collections import Counter, defaultdict
from pathlib import Path

from build_ridership import build_registry, load_station_data, match_station


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "data-sources" / "timetable" / "서울교통공사_서울 도시철도 열차운행시각표_20260901.csv"
OUTPUT = ROOT / "train-intervals.js"
SOURCE_COLUMNS = [
    "고유번호",
    "호선",
    "역사코드",
    "역사명",
    "주중주말",
    "방향",
    "급행여부",
    "열차코드",
    "열차도착시간",
    "열차출발시간",
    "출발역",
    "도착역",
]
DAY_TYPES = {"DAY", "SAT", "END"}
DIRECTIONS = {"UP", "DOWN", "IN", "OUT"}
WINDOWS = {
    "morning": {"start": 7 * 3600, "end": 9 * 3600, "label": "07:00-09:00"},
    "midday": {"start": 10 * 3600, "end": 16 * 3600, "label": "10:00-16:00"},
    "evening": {"start": 17 * 3600, "end": 19 * 3600, "label": "17:00-19:00"},
    "late": {"start": 20 * 3600, "end": None, "label": "20:00+"},
}


def parse_departure(value, row_number):
    try:
        hour, minute, second = (int(part) for part in value.split(":"))
    except (AttributeError, ValueError) as error:
        raise ValueError(f"Invalid departure time on CSV row {row_number}: {value!r}") from error
    if not 0 <= minute < 60 or not 0 <= second < 60 or not 0 <= hour <= 25:
        raise ValueError(f"Out-of-range departure time on CSV row {row_number}: {value!r}")

    # This file uses 24:xx/25:xx for after-midnight service, with two departures
    # represented as 00:00. Treat those midnight departures as 24:00.
    if hour == 0:
        hour += 24
    return hour * 3600 + minute * 60 + second


def summarize_window(times, start, end):
    selected = [value for value in times if start <= value and (end is None or value < end)]
    gaps = [right - left for left, right in zip(selected, selected[1:])]
    return {
        "averageSeconds": round(sum(gaps) / len(gaps), 6) if gaps else None,
        "departureCount": len(selected),
        "intervalCount": len(gaps),
    }


def source_date(source):
    match = re.search(r"20\d{6}", source.name)
    if not match:
        return None
    value = match.group(0)
    return f"{value[:4]}-{value[4:6]}-{value[6:]}"


def build(source, station_data):
    data, display_names = load_station_data(station_data)
    line_ids, names = build_registry(data, display_names)
    groups = defaultdict(list)
    raw_rows = matched_rows = blank_departure_rows = 0
    matched_station_lines = set()
    ignored = Counter()
    unmatched_samples = []
    day_counts = Counter()

    with source.open(encoding="cp949", newline="") as stream:
        reader = csv.reader(stream)
        header = next(reader, None)
        if header:
            header[0] = header[0].lstrip("\ufeff")
        if header != SOURCE_COLUMNS:
            raise ValueError(f"Unexpected timetable columns: {header!r}")

        for row_number, row in enumerate(reader, start=2):
            if not row:
                continue
            raw_rows += 1
            if len(row) != len(SOURCE_COLUMNS):
                raise ValueError(f"Unexpected column count on CSV row {row_number}")

            source_line, station_code, station_name = row[1], row[2], row[3]
            day_type, direction, departure = row[4], row[5], row[9]
            if day_type not in DAY_TYPES:
                raise ValueError(f"Unknown timetable day code on CSV row {row_number}: {day_type!r}")
            if direction not in DIRECTIONS:
                raise ValueError(f"Unknown timetable direction on CSV row {row_number}: {direction!r}")

            station_id, reason = match_station(
                f"{source_line}호선", station_name, line_ids, names
            )
            if reason:
                ignored[reason] += 1
                if len(unmatched_samples) < 10:
                    unmatched_samples.append(
                        {"line": source_line, "code": station_code, "name": station_name, "reason": reason}
                    )
                continue

            matched_rows += 1
            matched_station_lines.add((station_id, source_line))
            day_counts[day_type] += 1
            if not departure:
                blank_departure_rows += 1
                continue

            seconds = parse_departure(departure, row_number)
            groups[(station_id, source_line, day_type, direction)].append(seconds)

    if ignored:
        raise ValueError(
            f"Could not match {sum(ignored.values())} timetable rows: "
            f"{json.dumps(unmatched_samples, ensure_ascii=False)}"
        )
    if not matched_rows:
        raise ValueError("No timetable rows matched the station registry")

    stations = {}
    for (station_id, line, day_type, direction), departures in sorted(groups.items()):
        departures.sort()
        line_data = stations.setdefault(str(station_id), {}).setdefault(line, {})
        day_data = line_data.setdefault(day_type, {})
        day_data[direction] = {
            period: summarize_window(departures, bounds["start"], bounds["end"])
            for period, bounds in WINDOWS.items()
        }

    payload = {
        "meta": {
            "sourceFile": source.name,
            "sourceDate": source_date(source),
            "sourceColumns": SOURCE_COLUMNS,
            "rawRows": raw_rows,
            "matchedRows": matched_rows,
            "matchedStationLinePairs": len(matched_station_lines),
            "blankDepartureRows": blank_departure_rows,
            "dayTypeRows": dict(sorted(day_counts.items())),
            "dayTypes": {
                "DAY": "Weekday",
                "SAT": "Saturday",
                "END": "Sunday/Holiday",
            },
            "windows": {
                key: {"label": value["label"]}
                for key, value in WINDOWS.items()
            },
            "method": (
                "For each matched station, line, source day type, and direction, "
                "sort scheduled departure times and average gaps between consecutive "
                "departures that both fall inside the same half-open time window. "
                "A window with fewer than two departures has no interval."
            ),
        },
        "stations": stations,
    }
    return payload


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=SOURCE)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    args = parser.parse_args()

    payload = build(args.source, ROOT / "data.js")
    args.output.write_text(
        "window.TRAIN_INTERVALS = "
        + json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
        + ";\n",
        encoding="utf-8",
    )
    meta = payload["meta"]
    print(
        f"Built {args.output.name}: {meta['matchedRows']:,}/{meta['rawRows']:,} rows matched, "
        f"{meta['matchedStationLinePairs']} station-line pairs, "
        f"{meta['blankDepartureRows']:,} blank departures."
    )


if __name__ == "__main__":
    main()
