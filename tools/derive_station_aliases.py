#!/usr/bin/env python3
"""Regenerate tools/timetable/station_aliases.json from train stop-sequence evidence.

Run after adding new timetable sources. Review the diff: every entry carries the
evidence it was derived from (trains that agree / trains seen).
"""

import argparse
import difflib
import json
from datetime import date
from pathlib import Path

from timetable.alias_inference import infer_candidates
from timetable.pipeline import run

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(__file__).resolve().parent / "timetable" / "station_aliases.json"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, action="append", default=None)
    parser.add_argument("--output", type=Path, default=OUT)
    args = parser.parse_args()
    # run without curated aliases so every unmatched name is re-evaluated
    sources = args.source or [ROOT / "data-sources" / "timetable"]
    result = run(ROOT, sources, ROOT / "data.js", {}, log=lambda *a: None, aliases_path=None)
    entries = []
    for c in infer_candidates(result["ctx"], result["registry"]):
        ratio = difflib.SequenceMatcher(None, c["source"], c["station"]).ratio()
        strong = c["support"] >= 20 or (c["support"] >= 1 and (c["nameSimilar"] or ratio >= 0.85))
        if c["consistency"] >= 0.95 and strong:
            entries.append({
                "lineKey": c["lineKey"], "source": c["source"], "station": c["station"],
                "evidence": f"stop-sequence: {c['support']} of {c['trainsSeen']} trains place this unmatched stop exactly "
                            f"where the registry has {c['station']}" + ("" if c["support"] >= 20 else " (LOW SUPPORT - review)"),
            })
    args.output.write_text(json.dumps({"generated": date.today().isoformat(), "aliases": entries}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"wrote {len(entries)} aliases to {args.output}")


if __name__ == "__main__":
    main()
