"""Validation + coverage reports (requirements 8, 10, 13)."""

import csv
import json
from collections import Counter, defaultdict
from pathlib import Path

from .frequency import WINDOWS
from .operators import OPERATORS, SEOUL_OPERATOR


def _csv(path, header, rows):
    with Path(path).open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(header)
        writer.writerows(rows)


def fmt_range(r):
    def one(sec):
        m, s = divmod(int(sec), 60)
        return f"{m}m{s:02d}s" if s else f"{m}m"
    return f"{one(r['minSeconds'])}~{one(r['maxSeconds'])}"


def operator_notes(result):
    """Human-readable, data-derived notes explaining partial/zero coverage."""
    engine, claimed, ctx = result["engine"], result["claimed"], result["ctx"]
    ranges = result["payload"]["meta"]["headwayRanges"]
    notes = {}
    for op in OPERATORS:
        key = op["lineKey"]
        if key in ranges:
            sample = next(iter(next(iter(ranges[key].values())).values()))
            notes[op["operator"]] = (
                f"The source gives only a published headway range ({fmt_range(sample)}) per train row, with no per-train "
                "times, so no period average, train count or first/last train can be computed. Not counted as covered.",
                f"원자료에는 공시된 배차간격 범위({fmt_range(sample)})만 있고 열차별 시각이 없어 시간대별 평균 간격·열차 수·첫차/막차를 "
                "계산할 수 없습니다. 적용된 것으로 세지 않았습니다.",
            )
        elif key not in claimed and not ctx.band_rows.get(key):
            notes[op["operator"]] = ("No timetable for this line exists in the supplied files.",
                                     "제공된 파일에 이 노선의 시간표가 없습니다.")
        elif ctx.band_rows.get(key):
            days = sorted({d for (d, _dir, *_r) in ctx.band_rows_unique[key]})
            notes[op["operator"]] = (
                "The source publishes operating-hours/headway bands instead of train times. Only periods fully covered by "
                f"one stated headway are shown (day types with bands: {', '.join(days)}); counts and first/last train are not available.",
                "원자료에 열차별 시각 대신 운영시간·배차간격 구간만 공시되어 있습니다. 하나의 공시 간격이 시간대 전체를 덮는 경우만 "
                f"표시하며(구간이 있는 요일 구분: {', '.join(days)}), 열차 수와 첫차/막차는 제공되지 않습니다.",
            )
    return notes


def write_all(result, out_dir):
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    registry, ctx, quality = result["registry"], result["ctx"], result["quality"]
    coverage, payload = result["coverage"], result["payload"]
    notes = operator_notes(result)
    for row in coverage["operators"]:
        row["note"], row["noteKo"] = notes.get(row["operator"], ("", ""))

    # 1/2 stations with / without timetable data ------------------------------------
    dep_pairs = result["dep_pairs"]
    ranges = payload["meta"]["headwayRanges"]
    claimed = result["claimed"]
    codes = {}
    with_rows, without_rows = [], []
    for r in coverage["stationRows"]:
        code = registry.stations[r["stationId"]][8].get(r["lineKey"], "")
        base = [r["operator"], r["lineKey"], r["stationId"], r["stationKo"], r["stationEn"], code]
        if r["status"] in ("per-train-times", "published-headway-only"):
            with_rows.append(base + [r["status"], r["dayTypes"], dep_pairs.get((r["stationId"], r["lineKey"]), 0)])
        else:
            if r["lineKey"] in ranges:
                reason = "source states only a headway range, no per-train times"
            elif r["lineKey"] not in claimed:
                reason = "no timetable source for this line in the supplied files"
            else:
                reason = "line is in the source but this station never appears in it"
            without_rows.append(base + [reason])
    _csv(out / "stations_with_timetable.csv",
         ["operator", "lineKey", "stationId", "stationKo", "stationEn", "registryCode", "evidence", "dayTypes", "departureRecords"], with_rows)
    _csv(out / "stations_without_timetable.csv",
         ["operator", "lineKey", "stationId", "stationKo", "stationEn", "registryCode", "reason"], without_rows)

    # 3 unmatched names + resolutions ------------------------------------------------
    unmatched_rows = []
    for line_key, counter in ctx.unmatched.items():
        for (name, code), n in counter.most_common():
            unmatched_rows.append([line_key, name, code, n, " / ".join(registry.suggestions(line_key, name)), "suggestions only - never auto-applied"])
    _csv(out / "unmatched_station_names.csv", ["lineKey", "sourceName", "sourceCode", "stopRecords", "closestRegistryNames", "note"], unmatched_rows)

    resolution_rows = []
    for line_key, counter in sorted(ctx.source_stops.items()):
        agg = Counter()
        for (name, code, method, sid), n in counter.items():
            if sid is not None and method in ("curated-alias", "alias", "en", "code"):
                agg[(name, registry.label(sid)[0], method)] += n
        for (name, ko, method), n in agg.most_common():
            resolution_rows.append([line_key, name, ko, method, n])
    _csv(out / "station_name_resolutions.csv", ["lineKey", "sourceName", "registryStation", "method", "stopRecords"], resolution_rows)

    # 4 duplicate stations -------------------------------------------------------------
    dup_rows = []
    seen_names = defaultdict(list)
    for sid, st in enumerate(registry.stations):
        for line_key in registry.membership[sid]:
            seen_names[(line_key, st[0])].append(sid)
    for (line_key, name), ids in seen_names.items():
        if len(ids) > 1:
            dup_rows.append(["registry-duplicate-name", line_key, name, ",".join(map(str, ids)), "same Korean name on several registry stations of one line"])
    for (line_key, sid), names in sorted(ctx.merged_names.items()):
        if len(names) > 1:
            dup_rows.append(["source-spelling-variants-merged", line_key, registry.label(sid)[0], " | ".join(sorted(names)),
                             "several source spellings resolve to one registry station"])
    code_variants = defaultdict(set)
    for line_key, counter in ctx.source_stops.items():
        if ctx.code_reliability.get(line_key, {}).get("kind") == "sequence-index":
            continue
        for (name, code, method, sid), n in counter.items():
            if sid is not None and code:
                code_variants[(line_key, sid)].add(code)
    for (line_key, sid), cs in sorted(code_variants.items()):
        if len(cs) > 1:
            dup_rows.append(["multiple-source-codes", line_key, registry.label(sid)[0], " | ".join(sorted(cs)[:12]),
                             f"{len(cs)} different source codes for one station"])
    for item in quality.items():
        if item["code"] == "duplicate-stop-in-train":
            dup_rows.append(["station-repeated-within-train", item["line"], "", json.dumps(item["samples"][:3], ensure_ascii=False),
                             f"{item['count']} trains list the same station more than once"])
    _csv(out / "duplicate_stations.csv", ["type", "line", "station", "detail", "note"], dup_rows)

    # 5 duplicate train records ------------------------------------------------------
    drows = [[r.operator, r.lineKey, r.weekdayType, r.trainNumber, r.stationNameKo, r.direction, r.departureTime, r.arrivalTime, r.sourceFile, r.sourceRow]
             for r in ctx.duplicate_records]
    _csv(out / "duplicate_train_records.csv",
         ["operator", "lineKey", "weekdayType", "trainNumber", "station", "direction", "departure", "arrival", "sourceFile", "sourceRow"], drows)
    reused = [(k, n) for k, n in ctx.train_reuse.items() if n > 1]
    _csv(out / "reused_train_numbers.csv", ["lineKey", "weekdayType", "trainNumber", "trips"], [[*k, n] for k, n in sorted(reused)])

    # data-quality issues -----------------------------------------------------------
    qrows = [[i["severity"], i["code"], i["operator"], i["line"], i["source"], i["count"], i["action"], i["message"],
              json.dumps(i["samples"][:5], ensure_ascii=False)] for i in quality.items()]
    _csv(out / "data_quality_issues.csv", ["severity", "code", "operator", "line", "source", "count", "action", "message", "samples"], qrows)

    # source inventory ---------------------------------------------------------------
    inv = []
    layouts = defaultdict(dict)
    for (src, line, layout), n in ctx.layout_rows.items():
        layouts[(src, line)][layout] = n
    for (src, line), n in sorted(ctx.line_rows.items()):
        oos = [(r, c) for (s, l, r), c in ctx.out_of_scope.items() if s == src and l == line]
        inv.append([src, line, n, json.dumps(layouts.get((src, line), {}), ensure_ascii=False),
                    "out-of-scope: " + oos[0][0] if oos else "ingested"])
    _csv(out / "source_inventory.csv", ["sourceFile", "sourceLine", "rows", "layoutRows", "status"], inv)

    (out / "schema_detection.json").write_text(json.dumps({
        "files": result["schema_report"],
        "codeReliability": ctx.code_reliability,
        "layoutRows": {f"{s} | {l} | {k}": n for (s, l, k), n in sorted(ctx.layout_rows.items())},
    }, ensure_ascii=False, indent=1), encoding="utf-8")

    # coverage ---------------------------------------------------------------------
    _csv(out / "coverage_by_operator.csv",
         ["operator", "totalStations", "coveredStations", "missingStations", "percentComplete", "perTrainTimes",
          "publishedHeadwayOnly", "withComputedHeadway", "note"],
         [[r["operator"], r["totalStations"], r["covered"], r["missing"], r["percent"], r["perTrainTimes"],
           r["publishedHeadwayOnly"], r["withComputedHeadway"], r["note"]] for r in coverage["operators"]])
    _csv(out / "coverage_by_station.csv", ["operator", "lineKey", "stationId", "stationKo", "stationEn", "status", "dayTypes"],
         [[r["operator"], r["lineKey"], r["stationId"], r["stationKo"], r["stationEn"], r["status"], r["dayTypes"]] for r in coverage["stationRows"]])

    write_markdown(result, out, notes, len(drows), reused, unmatched_rows, dup_rows)

    # compact payload for the in-app dashboard
    reasons = {}
    for row in without_rows:
        reasons[(row[1], row[2])] = row[-1]
    dash = {
        "sources": payload["meta"]["sources"],
        "totals": coverage["totals"],
        "operators": [
            {
                "operator": r["operator"], "lineKeys": r["lineKeys"], "total": r["totalStations"], "covered": r["covered"],
                "missing": r["missing"], "percent": r["percent"], "perTrainTimes": r["perTrainTimes"],
                "publishedHeadwayOnly": r["publishedHeadwayOnly"], "withComputedHeadway": r["withComputedHeadway"],
                "note": r["note"], "noteKo": r["noteKo"],
                "missingStations": [
                    {"id": s["stationId"], "ko": s["stationKo"], "en": s["stationEn"], "reason": reasons.get((s["lineKey"], s["stationId"]), "")}
                    for s in coverage["stationRows"] if s["operator"] == r["operator"] and s["status"] not in ("per-train-times", "published-headway-only")
                ],
            }
            for r in coverage["operators"]
        ],
    }
    return dash


def write_markdown(result, out, notes, dup_train_rows, reused, unmatched_rows, dup_rows):
    ctx, quality, coverage, payload = result["ctx"], result["quality"], result["coverage"], result["payload"]
    registry = result["registry"]
    t = coverage["totals"]
    lines = ["# Timetable coverage report", ""]
    lines += [
        f"Registry: **{t['registryStations']}** unique stations, **{t['registryStationLinePairs']}** station-line pairs "
        f"(a transfer station counts once per operator).",
        f"Covered station-line pairs: **{t['coveredStationLinePairs']}** ({t['percentStationLinePairs']} %). "
        f"Unique stations with at least one covered line: **{t['uniqueStationsCovered']}**.", "",
        "| Operator | Total stations | Covered | Missing | % complete | Per-train times | Published headway only | With computed headway |",
        "|---|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for r in coverage["operators"]:
        lines.append(f"| {r['operator']} | {r['totalStations']} | {r['covered']} | {r['missing']} | {r['percent']} | "
                     f"{r['perTrainTimes']} | {r['publishedHeadwayOnly']} | {r['withComputedHeadway']} |")
    lines += ["", "## Why coverage is not 100 %", ""]
    for r in coverage["operators"]:
        if r["note"] or r["missing"]:
            lines.append(f"- **{r['operator']}** - {r['note'] or str(r['missing']) + ' stations missing'}")
    lines += ["", "Definitions: *covered* = the station-line has per-train departure times, or a published headway band that "
              "fully covers at least one period. *With computed headway* = at least one period has two or more departures, so an "
              "average gap exists. Stations are never counted as covered on the strength of estimates.", ""]
    (out / "coverage-report.md").write_text("\n".join(lines), encoding="utf-8")

    v = ["# Timetable validation report", ""]
    v += ["## Sources and detected schemas", "", "| File | Kind | Schema | Records used |", "|---|---|---|---:|"]
    used = {s["file"]: s for s in payload["meta"]["sources"]}
    for s in result["schema_report"]:
        v.append(f"| {s['file']} | {s['kind']} | {s['schema']} | {used.get(s['file'], {}).get('records', '-')} |")
    v += ["", "## Source rows by line", "", "| Source line | Rows | Status |", "|---|---:|---|"]
    oos = {(s, l): r for (s, l, r), n in ctx.out_of_scope.items()}
    for (src, line), n in sorted(ctx.line_rows.items()):
        v.append(f"| {line} | {n} | {'not ingested - ' + oos[(src, line)] if (src, line) in oos else 'ingested'} |")
    v += ["", "## Code reliability (are source station codes comparable with registry codes?)", ""]
    for line_key, c in sorted(ctx.code_reliability.items()):
        label = {"none": "stop rows without station codes", "sequence-index": "numbers are stop sequence 001..N, not station codes",
                 "unverified": "codes not comparable with registry codes", "registry-code": "codes match registry codes"}.get(c["kind"], c["kind"])
        stats = f" (code/name agree {c['codeNameAgree']}, disagree {c['codeNameDisagree']})" if c["kind"] in ("registry-code", "unverified") else ""
        v.append(f"- {line_key}: {label}{stats} - {'codes used for matching' if c['usable'] else 'names used for matching'}")
    v += ["", "## Station matching", "",
          f"- Unmatched source station names: **{len(unmatched_rows)}** (see unmatched_station_names.csv)",
          f"- Duplicate-station findings: **{len(dup_rows)}** (see duplicate_stations.csv)",
          f"- Exact duplicate train records detected and excluded: **{sum(ctx.duplicate_count.values())}**",
          f"- Train numbers reused for more than one trip on the same day type: **{len(reused)}** (see reused_train_numbers.csv; informational)",
          f"- Curated aliases in use: **{len(registry.curated_entries)}** (tools/timetable/station_aliases.json, each with evidence)", ""]
    v += ["## Data-quality findings", "", "| Severity | Code | Line | Count | Action | What it means |", "|---|---|---|---:|---|---|"]
    for i in quality.items():
        v.append(f"| {i['severity']} | {i['code']} | {i['line'] or i['operator']} | {i['count']} | {i['action']} | {i['message']} |")
    v += ["", "Nothing is dropped silently: every excluded or corrected record is counted above and sampled in data_quality_issues.csv.", ""]
    (out / "validation-report.md").write_text("\n".join(v), encoding="utf-8")
    (out / "validation-report.json").write_text(json.dumps({
        "coverage": coverage["operators"], "totals": coverage["totals"],
        "quality": quality.items(), "unmatchedStationNames": len(unmatched_rows),
        "duplicateStationFindings": len(dup_rows), "duplicateTrainRecords": dup_train_rows,
        "stats": result["stats"],
    }, ensure_ascii=False, indent=1), encoding="utf-8")
