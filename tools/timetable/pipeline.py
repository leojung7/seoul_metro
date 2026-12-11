"""Orchestrates detection -> normalization -> frequency engine -> outputs."""

import csv
import gzip
import json
import re
from collections import Counter, defaultdict
from pathlib import Path

from .frequency import WINDOWS, FrequencyEngine
from .models import DAY_LABELS, QualityLog
from .normalizers import Context, normalize_generic, normalize_national, normalize_seoul_csv
from .operators import OPERATORS, SEOUL_OPERATOR, operator_for_filename
from .schema import detect_schema
from .stations import Registry

SOURCE_SUFFIXES = {".csv", ".xlsx", ".xlsm"}
DIRECTIONS = {"UP", "DOWN", "IN", "OUT"}


def clock_to_seconds(text):
    h, m, s = (int(p) for p in text.split(":"))
    return h * 3600 + m * 60 + s


def source_date(path):
    match = re.search(r"20\d{6}", path.name)
    if match:
        v = match.group(0)
        return f"{v[:4]}-{v[4:6]}-{v[6:]}"
    return None


def discover(paths):
    files = []
    for path in paths:
        path = Path(path)
        if path.is_dir():
            files += [p for p in sorted(path.iterdir()) if p.suffix.lower() in SOURCE_SUFFIXES and p.is_file()]
        elif path.is_file():
            files.append(path)
    return files


def run(root, sources, registry_path, outputs, export_normalized=None, log=print, aliases_path="default"):
    root = Path(root)
    quality = QualityLog()
    registry = Registry(registry_path) if aliases_path == "default" else Registry(registry_path, aliases_path)
    ctx = Context(registry, quality)
    engine = FrequencyEngine()

    # ---- 1. schema detection ------------------------------------------------
    schema_report, plan = [], []
    for path in discover(sources):
        for info in detect_schema(path):
            schema_report.append(info.as_dict())
            if info.kind == "timetable":
                plan.append(info)
            elif info.kind == "not-timetable":
                quality.add("non-timetable-file", source=path.name, severity="info", action="skipped",
                            message=f"Recognised as {info.schema}; not a timetable, not ingested.")
            else:
                quality.add("unrecognised-schema", source=path.name, severity="error", action="skipped",
                            message="; ".join(info.notes))
    # newest source first: it claims each line, older sources become 'superseded'
    plan.sort(key=lambda i: (source_date(i.path) or "", i.path.name), reverse=True)

    # ---- 2. normalize + frequency ----------------------------------------------
    claimed = {}
    seen = set()
    per_source = defaultdict(Counter)
    dep_pairs = Counter()
    seoul = {"raw": 0, "matched": 0, "blank": 0, "days": Counter(), "pairs": set(), "file": None}
    export = gzip.open(export_normalized, "wt", encoding="utf-8", newline="") if export_normalized else None
    export_writer = None

    for info in plan:
        if info.schema == "seoul-metro-csv":
            records = normalize_seoul_csv(info, ctx)
        elif info.schema == "national-standard":
            records = normalize_national(info, ctx, engine)
        else:
            op = operator_for_filename(info.path.name)
            records = normalize_generic(info, ctx, engine, op)
        name = info.path.name
        log(f"  ingesting {name} [{info.schema}]")
        for rec in records:
            owner = claimed.setdefault(rec.lineKey, name)
            if owner != name:
                per_source[name]["superseded"] += 1
                quality.add("superseded-source", source=name, operator=rec.operator, line=rec.line,
                            message=f"Line already supplied by {owner} (newer); these records were not used.",
                            action="excluded", severity="info", sample={"row": rec.sourceRow})
                continue
            per_source[name]["records"] += 1
            if export is not None:
                if export_writer is None:
                    export_writer = csv.writer(export)
                    export_writer.writerow(list(rec.as_unified()) + ["lineKey", "stationId", "matchMethod", "sourceFile", "sourceRow"])
                export_writer.writerow(list(rec.as_unified().values()) + [rec.lineKey, rec.stationId, rec.matchMethod, rec.sourceFile, rec.sourceRow])
            key = (rec.lineKey, rec.weekdayType, rec.trainNumber,
                   rec.stationId if rec.stationId is not None else rec.sourceStationName,
                   rec.direction, rec.departureTime, rec.arrivalTime)
            if key in seen:
                ctx.duplicate_count[rec.lineKey] += 1
                if len(ctx.duplicate_records) < 5000:
                    ctx.duplicate_records.append(rec)
                continue
            seen.add(key)
            is_seoul = info.schema == "seoul-metro-csv"
            if is_seoul:
                seoul["file"] = info.path
                seoul["raw"] += 1
                if rec.stationId is not None:
                    seoul["matched"] += 1
                    seoul["pairs"].add((rec.stationId, rec.lineKey))
                    seoul["days"][rec.weekdayType] += 1
                    if rec.departureTime is None:
                        seoul["blank"] += 1
            if rec.stationId is None or rec.departureTime is None:
                continue
            if rec.direction not in DIRECTIONS or not rec.dayCodes or "excluded:" in rec.matchMethod:
                continue
            seconds = clock_to_seconds(rec.departureTime)
            for day in rec.dayCodes:
                engine.add_departure(rec.stationId, rec.lineKey, day, rec.direction, seconds)
            dep_pairs[(rec.stationId, rec.lineKey)] += 1
    if export is not None:
        export.close()

    # ---- 3. summaries ---------------------------------------------------------
    band_days = engine.band_line_days()
    partial = Counter()
    for (sid, line_key, day, direction), deps in engine.groups.items():
        if (line_key, day) in band_days:
            partial[line_key] += len(deps)
    for line_key, n in partial.items():
        quality.add("partial-explicit-trips-on-band-line", line=line_key, severity="warning", action="excluded-from-frequency",
                    message="Line publishes headway bands; the few explicit trips (first/last runs) are not a full "
                            "timetable and would distort counts, so they are not counted. They remain in the unified records.",
                    count=n)
    line_ids = {lk: registry.line_members[lk] for (lk, _d, _dir) in engine.bands}
    stations, stats = engine.build_stations(line_ids, skip_departure_lines_days=band_days)

    direction_labels = {}
    for (line_key, direction), counter in ctx.direction_destinations.items():
        if line_key.isdigit():
            continue
        labels = []
        for name, _ in counter.most_common(2):
            hit = registry.match(line_key, name, use_code=False)
            if hit.ok:
                ko, en = registry.label(hit.station_id)
                labels.append({"id": hit.station_id, "ko": ko, "en": en})
            else:
                labels.append({"id": None, "ko": name, "en": name})
        direction_labels.setdefault(line_key, {})[direction] = labels
    ranges = {}
    for (line_key, day, direction), value in engine.ranges.items():
        ranges.setdefault(line_key, {}).setdefault(day, {})[direction] = value

    coverage = build_coverage(registry, stations, ranges, ctx)

    payload = {
        "meta": {
            "version": 2,
            "sourceFile": seoul["file"].name if seoul["file"] else None,
            "sourceDate": source_date(seoul["file"]) if seoul["file"] else None,
            "rawRows": sum(n for (src, line), n in ctx.line_rows.items() if seoul["file"] and src == seoul["file"].name),
            "matchedRows": seoul["matched"],
            "matchedStationLinePairs": len(seoul["pairs"]),
            "blankDepartureRows": seoul["blank"],
            "dayTypeRows": dict(sorted(seoul["days"].items())),
            "dayTypes": dict(DAY_LABELS),
            "windows": {k: {"label": v["label"]} for k, v in WINDOWS.items()},
            "method": (
                "For each matched station, line, source day type, and direction, sort scheduled departure times and "
                "average gaps between consecutive departures that both fall inside the same half-open time window. "
                "A window with fewer than two departures has no interval. Each window also reports its departure "
                "count and first/last departure. Windows marked basis=stated-headway come from a published "
                "operating-hours/headway band and carry no count or first/last."
            ),
            "sources": [
                {"file": i.path.name, "schema": i.schema, "date": source_date(i.path),
                 "records": per_source[i.path.name]["records"], "superseded": per_source[i.path.name]["superseded"]}
                for i in plan
            ],
            "directionLabels": direction_labels,
            "headwayRanges": ranges,
        },
        "stations": stations,
    }
    return {
        "payload": payload, "coverage": coverage, "ctx": ctx, "quality": quality, "registry": registry,
        "schema_report": schema_report, "stats": stats, "engine": engine, "plan": plan, "dep_pairs": dep_pairs,
        "claimed": claimed,
    }


# --------------------------------------------------------------------------
def station_tier(line_data):
    has_dep = has_band = has_interval = False
    days = set()
    for day, directions in line_data.items():
        for direction, periods in directions.items():
            for summary in periods.values():
                if summary.get("basis") == "stated-headway":
                    has_band = True
                    days.add(day)
                elif summary["departureCount"]:
                    has_dep = True
                    days.add(day)
                if summary["intervalCount"]:
                    has_interval = True
    return has_dep, has_band, has_interval, sorted(days)


def build_coverage(registry, stations, ranges, ctx):
    rows = []
    operators = [{"operator": SEOUL_OPERATOR, "lineKeys": [str(n) for n in range(1, 10)]}] + [
        {"operator": o["operator"], "lineKeys": [o["lineKey"]]} for o in OPERATORS
    ]
    station_rows = []
    for op in operators:
        pair_total = covered = departures = bands_only = ranges_only = with_interval = 0
        missing = []
        for line_key in op["lineKeys"]:
            for sid in registry.line_members.get(line_key, []):
                pair_total += 1
                line_data = stations.get(str(sid), {}).get(line_key)
                ko, en = registry.label(sid)
                status, days = "missing", []
                if line_data:
                    has_dep, has_band, has_interval, days = station_tier(line_data)
                    if has_dep:
                        status = "per-train-times"
                    elif has_band:
                        status = "published-headway-only"
                    if status != "missing":
                        covered += 1
                        departures += status == "per-train-times"
                        bands_only += status == "published-headway-only"
                        with_interval += has_interval
                if status == "missing":
                    if line_key in ranges:
                        status, ranges_only = "range-only-not-counted", ranges_only + 1
                    missing.append(ko)
                station_rows.append({
                    "operator": op["operator"], "lineKey": line_key, "stationId": sid, "stationKo": ko,
                    "stationEn": en, "status": status, "dayTypes": "/".join(days),
                })
        rows.append({
            "operator": op["operator"], "lineKeys": op["lineKeys"], "totalStations": pair_total,
            "covered": covered, "missing": pair_total - covered,
            "percent": round(100 * covered / pair_total, 1) if pair_total else 0.0,
            "perTrainTimes": departures, "publishedHeadwayOnly": bands_only, "withComputedHeadway": with_interval,
            "rangeOnlyNotCounted": ranges_only, "missingStations": missing,
        })
    unique_total = len(registry.stations)
    unique_covered = len({int(sid) for sid, lines in stations.items()
                          for lk, d in lines.items() if any(station_tier(d)[:2])})
    return {
        "operators": rows,
        "stationRows": station_rows,
        "totals": {
            "registryStations": unique_total,
            "registryStationLinePairs": sum(r["totalStations"] for r in rows),
            "coveredStationLinePairs": sum(r["covered"] for r in rows),
            "uniqueStationsCovered": unique_covered,
            "percentStationLinePairs": round(100 * sum(r["covered"] for r in rows) / max(1, sum(r["totalStations"] for r in rows)), 1),
        },
    }
