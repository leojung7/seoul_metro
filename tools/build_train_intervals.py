#!/usr/bin/env python3
"""Build train-interval, coverage and validation outputs from every timetable source.

Sources are auto-detected (Seoul Metro CSV, the national multi-operator workbook,
or any per-operator per-stop CSV/XLSX whose headers can be mapped). See
TIMETABLE_PIPELINE.md.

    python tools/build_train_intervals.py
    python tools/build_train_intervals.py --source data-sources/timetable --export-normalized build/unified.csv.gz
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from timetable.frequency import WINDOWS, parse_departure, summarize_window  # noqa: E402,F401  (re-exported: existing tests import these)
from timetable.pipeline import run  # noqa: E402
from timetable.reports import write_all  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
SOURCE_DIR = ROOT / "data-sources" / "timetable"
OUTPUT = ROOT / "train-intervals.js"
COVERAGE_OUTPUT = ROOT / "timetable-coverage.js"
REPORTS_DIR = ROOT / "reports" / "timetable"


def build(source, station_data):
    """Backward-compatible helper: payload for a single timetable file."""
    return run(ROOT, [Path(source)], Path(station_data), {}, log=lambda *a: None)["payload"]


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, action="append", help="timetable file or directory (repeatable); default data-sources/timetable")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    parser.add_argument("--coverage-output", type=Path, default=COVERAGE_OUTPUT)
    parser.add_argument("--reports-dir", type=Path, default=REPORTS_DIR)
    parser.add_argument("--export-normalized", type=Path, help="write the unified timetable model as gzip CSV (audit)")
    args = parser.parse_args()

    result = run(ROOT, args.source or [SOURCE_DIR], ROOT / "data.js", {}, export_normalized=args.export_normalized)
    dash = write_all(result, args.reports_dir)

    args.output.write_text(
        "window.TRAIN_INTERVALS = " + json.dumps(result["payload"], ensure_ascii=False, separators=(",", ":")) + ";\n",
        encoding="utf-8",
    )
    args.coverage_output.write_text(
        "window.TIMETABLE_COVERAGE = " + json.dumps(dash, ensure_ascii=False, separators=(",", ":")) + ";\n",
        encoding="utf-8",
    )
    t = dash["totals"]
    print(
        f"Built {args.output.name}: {len(result['payload']['stations'])} stations, "
        f"{result['stats']['groups']} station/line/day/direction groups; "
        f"coverage {t['coveredStationLinePairs']}/{t['registryStationLinePairs']} station-line pairs ({t['percentStationLinePairs']} %)."
    )
    errors = [i for i in result["quality"].items() if i["severity"] == "error"]
    print(f"Reports: {args.reports_dir} ({len(errors)} error-level data-quality findings, all itemised).")


if __name__ == "__main__":
    main()
