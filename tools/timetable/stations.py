"""Station registry access and matching.

Matching order (requirement 9) - the first tier that yields exactly one station
on the timetable's line wins:

    1. station code     (only for lines whose codes were verified to be
                         comparable with the registry; see CodeReliability)
    2. Korean name      (exact registry name, punctuation/whitespace-insensitive)
    3. English name
    4. known aliases    (registry aliases + display-name variants, then the
                         curated tools/timetable/station_aliases.json)

Every non-trivial decision is reported; suggestions for unmatched names are only
suggestions and are never applied automatically.
"""

import difflib
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

TOOLS_DIR = Path(__file__).resolve().parents[1]
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))

from build_ridership import base_name, load_station_data, normalize  # noqa: E402

PUNCT = re.compile(r"[·ㆍ・.\-_'’`]")
DEFAULT_ALIASES = Path(__file__).with_name("station_aliases.json")


def name_key(value):
    """Whitespace-, '역'- and punctuation-insensitive Korean/English name key."""
    return PUNCT.sub("", normalize(value)).lower()


def base_key(value):
    """Like name_key but without any parenthesised suffix ('기흥(백남준아트센터)' -> '기흥')."""
    return PUNCT.sub("", base_name(value)).lower()


_CODE = re.compile(r"^([A-Z]*)0*(\d+)(.*)$")


def code_key(value):
    """'D04' -> 'D4', '0150' -> '150', 'K409' -> 'K409'."""
    text = re.sub(r"\s+", "", str(value or "")).upper()
    match = _CODE.match(text)
    return f"{match.group(1)}{match.group(2)}{match.group(3)}" if match else text


def digit_core(value):
    digits = re.sub(r"\D", "", str(value or ""))
    return digits.lstrip("0") or ("0" if digits else "")


class Match:
    __slots__ = ("station_id", "method", "detail", "candidates")

    def __init__(self, station_id, method, detail="", candidates=()):
        self.station_id = station_id
        self.method = method
        self.detail = detail
        self.candidates = tuple(candidates)

    @property
    def ok(self):
        return self.station_id is not None


class Registry:
    def __init__(self, data_js, aliases_path=DEFAULT_ALIASES):
        self.data, display_names = load_station_data(Path(data_js))
        self.stations = self.data["S"]
        self.lines = self.data["L"]
        self.routes = self.data["R"]

        membership = [set(station[8]) for station in self.stations]
        for route in self.routes:
            for station_id in route[3]:
                membership[station_id].add(route[1])
        self.membership = membership

        self.line_members = defaultdict(list)
        for station_id, lines in enumerate(membership):
            for line in lines:
                self.line_members[line].append(station_id)
        for ids in self.line_members.values():
            ids.sort()

        # Per-line indexes: line -> key -> {station ids}
        self.by_primary = defaultdict(lambda: defaultdict(set))
        self.by_alias = defaultdict(lambda: defaultdict(set))
        self.by_english = defaultdict(lambda: defaultdict(set))
        self.by_code = defaultdict(lambda: defaultdict(set))
        self.by_digit_core = defaultdict(lambda: defaultdict(set))
        for station_id, station in enumerate(self.stations):
            ko, en, aliases = station[0], station[1], station[9]
            variants = list(aliases) + [item["ko"] for item in display_names.get(ko, {}).values() if item.get("ko")]
            for line in membership[station_id]:
                for key in {name_key(ko), base_key(ko)}:
                    self.by_primary[line][key].add(station_id)
                for label in variants:
                    for key in {name_key(label), base_key(label)}:
                        self.by_alias[line][key].add(station_id)
                if en and en != "nan":
                    for key in {name_key(en), base_key(en)}:
                        self.by_english[line][key].add(station_id)
            for line, code in station[8].items():
                self.by_code[line][code_key(code)].add(station_id)
                self.by_digit_core[line][digit_core(code)].add(station_id)

        self.curated = defaultdict(dict)  # line -> name_key -> (registry ko, evidence)
        self.curated_entries = []
        if aliases_path and Path(aliases_path).exists():
            for entry in json.loads(Path(aliases_path).read_text(encoding="utf-8"))["aliases"]:
                self.curated[entry["lineKey"]][name_key(entry["source"])] = entry
                self.curated_entries.append(entry)

        self._order_cache = {}

    # ------------------------------------------------------------------
    def label(self, station_id):
        station = self.stations[station_id]
        return station[0], station[1]

    def line_label(self, line_key):
        line = self.lines.get(line_key, {})
        return line.get("k", line_key), line.get("e", line_key)

    def ordinals(self, line_key):
        """Station id -> ordinal along the line (registry route order).

        Stations that only appear on a branch route are placed next to the
        junction so a train's direction can be derived from its first and last
        stops. This is a deterministic *ordering*, not an official 상행/하행.
        """
        if line_key in self._order_cache:
            return self._order_cache[line_key]
        order = {}
        for route in (r for r in self.routes if r[1] == line_key):
            ids = route[3]
            known = [(pos, order[sid]) for pos, sid in enumerate(ids) if sid in order]
            if not known:
                base = max(order.values(), default=-1) + 1
                for pos, sid in enumerate(ids):
                    order[sid] = base + pos
                continue
            for pos, sid in enumerate(ids):
                if sid in order:
                    continue
                nearest_pos, nearest_ord = min(known, key=lambda item: abs(item[0] - pos))
                order[sid] = nearest_ord + 0.1 * abs(nearest_pos - pos)
        self._order_cache[line_key] = order
        return order

    # ------------------------------------------------------------------
    def match(self, line_key, name_ko, *, code=None, name_en=None, use_code=False):
        """Resolve a source station to a registry station on `line_key`."""
        members = set(self.line_members.get(line_key, ()))
        if not members:
            return Match(None, "unknown-line", f"no registry line {line_key!r}")

        # 1. station code -------------------------------------------------
        code_hit = None
        if use_code and code:
            hits = self.by_code[line_key].get(code_key(code), set()) & members
            if not hits and not re.search(r"[A-Za-z]", str(code)):
                hits = self.by_digit_core[line_key].get(digit_core(code), set()) & members
            if len(hits) == 1:
                code_hit = next(iter(hits))

        # 2-4. names --------------------------------------------------------
        tiers = (
            ("ko", self.by_primary),
            ("en", self.by_english),
            ("alias", self.by_alias),
        )
        keys = [name_key(name_ko), base_key(name_ko)]
        name_hit, name_method, ambiguous = None, None, ()
        for method, index in tiers:
            probe = keys if method != "en" else [name_key(name_en or ""), base_key(name_en or "")] if name_en else []
            found = set()
            for key in probe:
                if key:
                    found |= index[line_key].get(key, set()) & members
            if len(found) == 1:
                name_hit, name_method = next(iter(found)), method
                break
            if len(found) > 1:
                ambiguous = tuple(sorted(found))
                break
        # curated aliases (explicit, evidence-backed table)
        if name_hit is None and not ambiguous:
            entry = self.curated.get(line_key, {}).get(name_key(name_ko))
            if entry:
                found = self.by_primary[line_key].get(name_key(entry["station"]), set()) & members
                if len(found) == 1:
                    name_hit, name_method = next(iter(found)), "curated-alias"

        if code_hit is not None:
            if name_hit is not None and name_hit != code_hit:
                return Match(
                    code_hit, "code", "code-name-conflict",
                    candidates=(name_hit,),
                )
            note = "" if name_hit == code_hit else "code-only"  # name differs -> alias evidence
            return Match(code_hit, "code", note)
        if name_hit is not None:
            return Match(name_hit, name_method)
        if ambiguous:
            return Match(None, "ambiguous", "multiple registry stations", candidates=ambiguous)
        # No cross-line fallback: a name that exists only on another line is a
        # genuine mismatch and must be reported, not guessed.
        return Match(None, "unmatched", "no registry station with this name on the line")

    def suggestions(self, line_key, name_ko, limit=3):
        pool = {}
        for station_id in self.line_members.get(line_key, ()):
            pool[name_key(self.stations[station_id][0])] = self.stations[station_id][0]
        close = difflib.get_close_matches(name_key(name_ko), list(pool), n=limit, cutoff=0.5)
        return [pool[key] for key in close]
