"""Normalization layer (requirement 3).

Every supported source format is converted into ``TimetableRecord`` objects
(the unified model). The national-standard workbook mixes four layouts, which
are classified per row:

  stop      one row per train stop, real time cells                (Korail-style lines)
  packed    one row per train, all stops in one delimited cell     (Shinbundang, Sillim ...)
  band      "운영시간 7:00 ~ 21:00 운행간격 6분" text instead of times   (Yongin EverLine)
  range     "운행시격 2분30초~10분" text instead of times              (Incheon Line 2)

Only `stop` and `packed` rows carry per-train times. `band` and `range` rows are
kept as stated headways and never converted into invented departures.
"""

import datetime
import re
from collections import Counter, defaultdict
from dataclasses import dataclass, field

from .frequency import parse_departure
from .models import DAY_CODES, TimetableRecord, seconds_to_clock
from .operators import SEOUL_OPERATOR, operator_for_filename, operator_for_source_line
from .schema import NATIONAL_DEPARTURE_HEADERS, iter_rows

# --------------------------------------------------------------------------
# Small parsers
# --------------------------------------------------------------------------
BAND_RE = re.compile(r"운영시간\s*-?\s*(\d{1,2}):(\d{2})\s*~\s*(\d{1,2}):(\d{2})\s*운행간격\s*-?\s*(\d+)\s*분")
RANGE_RE = re.compile(r"운행시격\s*(?:(\d+)\s*분)?\s*(?:(\d+)\s*초)?\s*~\s*(?:(\d+)\s*분)?\s*(?:(\d+)\s*초)?")
TIME_RE = re.compile(r"^(\d{1,2}):(\d{2})(?::(\d{2}))?$")
PLACEHOLDER_RE = re.compile(r"^[\s:\-]*$")
CODE_TOKEN_RE = re.compile(r"^(?P<code>[A-Za-z]*\d+)-?(?P<rest>.*)$", re.S)
PACK_SPLIT_RE = re.compile(r"[+,/](?=[A-Za-z]*\d+(?:-|[^\d:+,/\s]))")
AREX_TIME_RE = re.compile(r"(\d+)\+(\d{1,2}:\d{2}(?::\d{2})?)")
PACKED_STATION_RE = re.compile(r"^[A-Za-z]*\d+-\S")

DAY_TOKENS = {
    "평일": {"DAY"},
    "토요일": {"SAT"}, "토": {"SAT"},
    "일요일": {"END"}, "일": {"END"},
    "공휴일": {"END"}, "휴일": {"END"},
    "주말": {"SAT", "END"},
}
SERVICE_LABELS = {"일반": "LOCAL", "급행": "EXPRESS", "직통": "DIRECT", "0": "LOCAL", "1": "EXPRESS"}
SEOUL_DIRECTIONS = {"UP", "DOWN", "IN", "OUT"}
HALF_DAY = 12 * 3600
SERVICE_DAY_START = 4 * 3600  # a first time before 04:00 belongs to the previous service day


def map_day_label(label):
    """'토요일+휴일' -> (('SAT','END'), None). Unknown tokens -> ((), reason)."""
    text = re.sub(r"\s+", "", str(label or ""))
    codes, unknown = set(), []
    for token in re.split(r"[+/,·]", text):
        if token in DAY_TOKENS:
            codes |= DAY_TOKENS[token]
        elif token:
            unknown.append(token)
    ordered = tuple(code for code in DAY_CODES if code in codes)
    return ordered, (",".join(unknown) if unknown else None)


def to_seconds(value):
    """Cell -> (seconds | None, status) with status ok | missing | invalid."""
    if value is None:
        return None, "missing"
    if isinstance(value, datetime.datetime):
        value = value.time()
    if isinstance(value, datetime.time):
        return value.hour * 3600 + value.minute * 60 + value.second, "ok"
    if isinstance(value, float) and value != value:  # NaN
        return None, "missing"
    text = str(value).strip()
    if PLACEHOLDER_RE.match(text):
        return None, "missing"
    match = TIME_RE.match(text)
    if not match:
        return None, "invalid"
    hour, minute, second = int(match.group(1)), int(match.group(2)), int(match.group(3) or 0)
    if minute > 59 or second > 59 or hour > 30:
        return None, "invalid"
    return hour * 3600 + minute * 60 + second, "ok"


def unroll(values):
    """Make a train's times monotonic across midnight.

    `values` are seconds-or-None in travel order (arr0, dep0, arr1, dep1 ...).
    The source stores after-midnight times as 00:xx; a drop of 12 h or more
    means the clock rolled over, so 24 h is added from there on. Smaller drops
    are real inconsistencies and are returned as events (index, previous,
    current) for the caller to classify.
    Returns (values, rollovers, backward_events, started_after_midnight).
    """
    out, offset, prev = [], 0, None
    rollovers = 0
    events = []
    started_after_midnight = False
    first = next((v for v in values if v is not None), None)
    if first is not None and first < SERVICE_DAY_START:
        offset, started_after_midnight = 86400, True
    for index, value in enumerate(values):
        if value is None:
            out.append(None)
            continue
        current = value + offset
        if prev is not None and current < prev:
            if prev - current >= HALF_DAY:
                offset += 86400
                current += 86400
                rollovers += 1
            else:
                events.append((index, prev, current))
        out.append(current)
        prev = max(prev, current) if prev is not None else current
    return out, rollovers, events, started_after_midnight


def major_events(events):
    """Backward steps that are not minute-rounding between a stop's own arrival and departure."""
    return [e for e in events if not (e[0] % 2 == 1 and e[1] - e[2] <= 60)]


def repair_outliers(sequence, max_values=3):
    """Blank isolated impossible time cells (e.g. '5:32:39' between 8:41 and 8:47).

    Only a value whose removal alone makes the train monotonic is blanked, and
    only when exactly one of the two candidates (the low value or the high value
    before it) fixes the train. Otherwise returns None and the train is
    quarantined. Returns (new_sequence, [(index, original_value)]) or None.
    """
    seq, removed = list(sequence), []
    for _ in range(max_values):
        unrolled, _, events, _ = unroll(seq)
        major = major_events(events)
        if not major:
            return seq, removed
        index, previous, current = major[0]
        prev_index = max((i for i in range(index) if unrolled[i] == previous), default=None)
        fixes = []
        for candidate in {index, prev_index} - {None}:
            trial = list(seq)
            trial[candidate] = None
            _, _, trial_events, _ = unroll(trial)
            if len(major_events(trial_events)) < len(major):
                fixes.append(candidate)
        if len(fixes) != 1:
            return None
        removed.append((fixes[0], seq[fixes[0]]))
        seq[fixes[0]] = None
    unrolled, _, events, _ = unroll(seq)
    return (seq, removed) if not major_events(events) else None


def split_station_cell(cell):
    """'D04-신사+D05-논현' / '3125-예술회관,3126-…' -> [(code, name)]."""
    stops = []
    for token in PACK_SPLIT_RE.split(str(cell).strip()):
        match = CODE_TOKEN_RE.match(token.strip())
        if not match:
            return None
        stops.append((match.group("code"), match.group("rest").strip()))
    return stops


def split_time_cell(cell):
    """Packed time cell -> [(code, raw_time)]; handles 'D19-10:17+…', '001-5:30/…' and AREX '001+06:00+002+06:45'."""
    if cell is None or (isinstance(cell, float) and cell != cell):
        return []
    text = str(cell).strip()
    if AREX_TIME_RE.match(text):
        return AREX_TIME_RE.findall(text)
    pairs = []
    for token in PACK_SPLIT_RE.split(text):
        match = CODE_TOKEN_RE.match(token.strip())
        if not match:
            return None
        pairs.append((match.group("code"), match.group("rest")))
    return pairs


# --------------------------------------------------------------------------
# Context shared by all normalizers
# --------------------------------------------------------------------------
@dataclass
class RawStop:
    code: str
    name: str
    arrival: object
    departure: object
    row: int
    name_en: str = None


@dataclass
class RawTrain:
    source_file: str
    source_row: int
    line_name: str
    day_label: str
    service_label: str
    train_number: str
    origin: str
    destination: str
    layout: str
    stops: list = field(default_factory=list)
    explicit_direction: str = None


class Context:
    """Registry + quality log + statistics collected while normalizing."""

    def __init__(self, registry, quality):
        self.registry = registry
        self.quality = quality
        self.layout_rows = Counter()  # (source, line_name, layout) -> rows
        self.line_rows = Counter()  # (source, line_name) -> rows
        self.out_of_scope = Counter()  # (source, line_name, reason) -> rows
        self.day_labels = defaultdict(Counter)  # lineKey -> label -> rows
        self.service_labels = defaultdict(Counter)
        self.data_dates = defaultdict(Counter)  # source line -> date -> rows
        self.code_reliability = {}  # lineKey -> dict
        self.line_notes = defaultdict(list)  # lineKey -> schema notes
        self.match_cache = {}
        self.source_stops = defaultdict(Counter)  # lineKey -> (name, code, method, station_id) -> stop rows
        self.merged_names = defaultdict(set)  # (lineKey, station_id) -> {source names}
        self.direction_destinations = defaultdict(Counter)  # (lineKey, direction) -> destination -> trains
        self.trains = Counter()  # lineKey -> trains
        self.stop_records = Counter()  # lineKey -> records
        self.unmatched = defaultdict(Counter)  # lineKey -> (name, code) -> stop rows
        self.alias_evidence = defaultdict(Counter)  # lineKey -> (source name, registry ko, code) -> n
        self.duplicate_records = []  # sample rows for the duplicate report
        self.duplicate_count = Counter()
        self.simultaneous_departures = Counter()
        self.band_rows = Counter()
        self.range_rows = Counter()
        self.band_rows_unique = defaultdict(set)
        self.range_conflicts = []
        self.seen_keys = set()
        self.train_reuse = Counter()
        self.source_dates = {}
        self.gap_sequences = defaultdict(list)  # lineKey -> [[(station_id|None, name), ...]] for trains with unmatched stops


# --------------------------------------------------------------------------
# National-standard workbook
# --------------------------------------------------------------------------
def classify_layout(station_cell, arrival_cell, departure_cell):
    if isinstance(departure_cell, str):
        if BAND_RE.search(departure_cell):
            return "band"
        if RANGE_RE.search(departure_cell):
            return "range"
    station = str(station_cell if station_cell is not None else "")
    if PACKED_STATION_RE.match(station) and (re.search(r"[+,/]", station) or not isinstance(departure_cell, (datetime.time, datetime.datetime))):
        return "packed"
    return "stop"


def read_national(info, ctx):
    """Yield RawTrain objects (and band/range trains) from a national-standard sheet."""
    source = info.path.name
    departure_header = next(h for h in NATIONAL_DEPARTURE_HEADERS if h in info.header)
    current, current_key = None, None
    for row_number, row in iter_rows(info):
        line_name = str(row.get("노선명", "")).strip()
        ctx.line_rows[(source, line_name)] += 1
        op, reason = operator_for_source_line(line_name)
        asof = row.get("데이터기준일자")
        if isinstance(asof, datetime.datetime):
            asof = asof.date().isoformat()
        ctx.data_dates[line_name][str(asof)[:10]] += 1
        if op is None:
            ctx.out_of_scope[(source, line_name, reason)] += 1
            continue

        station_cell = row.get("운행구간정거장")
        arrival_cell = row.get("정거장도착시각")
        departure_cell = row.get(departure_header)
        layout = classify_layout(station_cell, arrival_cell, departure_cell)
        ctx.layout_rows[(source, line_name, layout)] += 1
        day_label = str(row.get("요일구분", "")).strip()
        ctx.day_labels[op["lineKey"]][day_label] += 1
        service_label = str(row.get("운행유형", "")).strip()
        ctx.service_labels[op["lineKey"]][service_label] += 1

        base = dict(
            source_file=source, source_row=row_number, line_name=line_name, day_label=day_label,
            service_label=service_label, train_number=str(row.get("열차번호", "")).strip(),
            origin=str(row.get("운행구간기점명", "")).strip(), destination=str(row.get("운행구간종점명", "")).strip(),
        )
        if layout == "stop":
            key = (line_name, day_label, base["train_number"], base["origin"], base["destination"])
            if key != current_key:
                if current is not None:
                    yield current
                current_key = key
                current = RawTrain(layout="stop", **base)
            current.stops.append(RawStop("", str(station_cell).strip(), arrival_cell, departure_cell, row_number))
            continue

        if current is not None:
            yield current
            current, current_key = None, None
        train = RawTrain(layout=layout, **base)
        if layout == "packed":
            stations = split_station_cell(station_cell)
            if stations is None:
                ctx.quality.add("unparseable-station-cell", source=source, operator=op["operator"], line=line_name,
                                message="Packed station cell could not be split into code-name tokens; train kept out of the engine.",
                                action="excluded", severity="error",
                                sample={"row": row_number, "train": base["train_number"], "cell": str(station_cell)[:80]})
                continue
            arrivals = split_time_cell(arrival_cell)
            departures = split_time_cell(departure_cell)
            if arrivals is None or departures is None:
                ctx.quality.add("unparseable-time-cell", source=source, operator=op["operator"], line=line_name,
                                message="Packed time cell could not be split into code-time tokens; train kept out of the engine.",
                                action="excluded", severity="error",
                                sample={"row": row_number, "train": base["train_number"], "dep": str(departure_cell)[:80]})
                continue
            paired = pair_packed(stations, arrivals, departures)
            if paired is None:
                ctx.quality.add("packed-length-mismatch", source=source, operator=op["operator"], line=line_name,
                                message="Station and time tokens could not be paired by code or position; train kept out of the engine.",
                                action="excluded", severity="error",
                                sample={"row": row_number, "train": base["train_number"],
                                        "stations": len(stations), "arrivals": len(arrivals), "departures": len(departures)})
                continue
            train.stops = [RawStop(code, name, arr, dep, row_number) for (code, name, arr, dep) in paired]
        else:
            train.stops = [RawStop("", "", arrival_cell, departure_cell, row_number)]
        yield train
    if current is not None:
        yield current


def pair_packed(stations, arrivals, departures):
    """Join station tokens with arrival/departure tokens by code, falling back to position."""
    def by_code(items):
        mapping = {}
        for code, value in items:
            if code in mapping:
                return None
            mapping[code] = value
        return mapping

    codes = [code for code, _ in stations]
    arr_map, dep_map = by_code(arrivals), by_code(departures)
    if (
        dep_map is not None and (arr_map is not None)
        and len(set(codes)) == len(codes)
        and set(dep_map) <= set(codes) and set(arr_map) <= set(codes)
    ):
        return [(code, name, arr_map.get(code), dep_map.get(code)) for code, name in stations]
    # positional fallback (e.g. repeated station codes) - only when lengths agree exactly
    if len(departures) == len(stations) and (not arrivals or len(arrivals) == len(stations)):
        return [
            (code, name, arrivals[i][1] if arrivals else None, departures[i][1])
            for i, (code, name) in enumerate(stations)
        ]
    return None


def derive_code_reliability(trains_by_line, ctx):
    """Decide per line whether source station codes are comparable with registry codes."""
    registry = ctx.registry
    for line_key, trains in trains_by_line.items():
        pairs = Counter()
        sequence_rows = total_rows = 0
        for train in trains:
            if train.layout != "packed":
                continue
            total_rows += 1
            codes = [stop.code for stop in train.stops]
            if all(c.isdigit() and int(c) == i + 1 for i, c in enumerate(codes)):
                sequence_rows += 1
            for stop in train.stops:
                pairs[(stop.code, stop.name)] += 1
        agree = disagree = 0
        for (code, name), _ in pairs.items():
            if total_rows and sequence_rows / total_rows > 0.95:
                break  # codes are 001..N stop numbers: any registry "agreement" would be coincidence
            code_hit = registry.match(line_key, "\u0000", code=code, use_code=True)
            name_hit = registry.match(line_key, name, use_code=False)
            if code_hit.ok and name_hit.ok:
                agree += code_hit.station_id == name_hit.station_id
                disagree += code_hit.station_id != name_hit.station_id
        reliable = agree >= 3 and agree / max(1, agree + disagree) >= 0.9
        kind = "none"
        if total_rows:
            kind = "sequence-index" if sequence_rows / total_rows > 0.95 else ("registry-code" if reliable else "unverified")
        ctx.code_reliability[line_key] = {
            "packedTrains": total_rows, "sequenceIndexTrains": sequence_rows,
            "codeNameAgree": agree, "codeNameDisagree": disagree, "usable": reliable, "kind": kind,
        }


def normalize_national(info, ctx, engine):
    """Run the whole national workbook: returns an iterator of TimetableRecord."""
    source = info.path.name
    trains_by_line = defaultdict(list)
    for train in read_national(info, ctx):
        op, _ = operator_for_source_line(train.line_name)
        trains_by_line[op["lineKey"]].append((op, train))
    derive_code_reliability({k: [t for _, t in v] for k, v in trains_by_line.items()}, ctx)

    for line_key, items in trains_by_line.items():
        op = items[0][0]
        use_code = ctx.code_reliability.get(line_key, {}).get("usable", False)
        for _, train in items:
            if train.layout in ("band", "range"):
                handle_band_or_range(train, op, ctx, engine, source)
                continue
            yield from process_train(train, op, ctx, use_code, source)


def handle_band_or_range(train, op, ctx, engine, source):
    registry = ctx.registry
    line_key = op["lineKey"]
    day_codes, unknown = map_day_label(train.day_label)
    if unknown or not day_codes:
        ctx.quality.add("unmapped-day-label", source=source, operator=op["operator"], line=train.line_name,
                        message=f"Day label {train.day_label!r} is not one of the known day sets.", action="excluded",
                        sample={"row": train.source_row, "label": train.day_label})
        return
    direction = infer_direction(train, registry, line_key, ctx, op, source)
    text = train.stops[0].departure
    arrival_text = train.stops[0].arrival
    if train.layout == "band":
        m = BAND_RE.search(text)
        start = int(m.group(1)) * 3600 + int(m.group(2)) * 60
        end = int(m.group(3)) * 3600 + int(m.group(4)) * 60
        headway = int(m.group(5)) * 60
        ctx.band_rows[line_key] += 1
        for day in day_codes:
            ctx.band_rows_unique[line_key].add((day, direction, start, end, headway))
            if direction in ("UP", "DOWN"):
                engine.add_band(line_key, day, direction, start, end, headway)
        return
    m = RANGE_RE.search(text)
    low = int(m.group(1) or 0) * 60 + int(m.group(2) or 0)
    high = int(m.group(3) or 0) * 60 + int(m.group(4) or 0)
    ctx.range_rows[line_key] += 1
    if isinstance(arrival_text, str):
        a = RANGE_RE.search(arrival_text)
        if a:
            a_low = int(a.group(1) or 0) * 60 + int(a.group(2) or 0)
            a_high = int(a.group(3) or 0) * 60 + int(a.group(4) or 0)
            if (a_low, a_high) != (low, high):
                ctx.quality.add("headway-range-arrival-departure-differ", source=source, operator=op["operator"],
                                line=train.line_name,
                                message="Arrival and departure columns state different headway ranges; the departure column is used.",
                                action="flagged", severity="info",
                                sample={"row": train.source_row, "arrival": arrival_text, "departure": text})
    if direction in ("UP", "DOWN"):
        for day in day_codes:
            engine.add_range(line_key, day, direction, low, high)


def infer_direction(train, registry, line_key, ctx, op, source):
    """Direction from first/last matched stops (or origin/destination names)."""
    order = registry.ordinals(line_key)
    names = []
    if train.layout in ("band", "range") or not train.stops or len(train.stops) < 2:
        names = [train.origin, train.destination]
    else:
        names = [train.stops[0].name, train.stops[-1].name]
    ids = []
    for name in names:
        hit = registry.match(line_key, name, use_code=False)
        ids.append(hit.station_id if hit.ok else None)
    return direction_from_ordinals(ids, order)


def direction_from_ordinals(ids, order):
    known = [order[i] for i in ids if i is not None and i in order]
    if len(known) < 2 or known[0] == known[-1]:
        return "UNKNOWN"
    return "UP" if known[-1] < known[0] else "DOWN"


def process_train(train, op, ctx, use_code, source):
    registry = ctx.registry
    line_key = op["lineKey"]
    quality = ctx.quality
    day_codes, unknown = map_day_label(train.day_label)
    if unknown or not day_codes:
        quality.add("unmapped-day-label", source=source, operator=op["operator"], line=train.line_name,
                    message=f"Day label {train.day_label!r} is not one of the known day sets; records kept in the unified output but not used for frequency.",
                    action="retained-unused", sample={"row": train.source_row, "label": train.day_label})
    weekday_type = "+".join(day_codes) if day_codes else "UNMAPPED"
    service = SERVICE_LABELS.get(train.service_label)
    if service is None:
        quality.add("unknown-service-type", source=source, operator=op["operator"], line=train.line_name,
                    message=f"Service label {train.service_label!r} not recognised; recorded as LOCAL.", action="flagged",
                    sample={"row": train.source_row, "label": train.service_label})
        service = "LOCAL"

    # ---- times --------------------------------------------------------
    raw_sequence = []
    stop_times = []
    for index, stop in enumerate(train.stops):
        arr, arr_status = to_seconds(stop.arrival)
        dep, dep_status = to_seconds(stop.departure)
        for status, raw, kind in ((arr_status, stop.arrival, "arrival"), (dep_status, stop.departure, "departure")):
            if status == "invalid":
                quality.add("invalid-time", source=source, operator=op["operator"], line=train.line_name,
                            message="Time token could not be parsed; the stop keeps no value for it.", action="flagged",
                            severity="error", sample={"row": stop.row, "train": train.train_number, "kind": kind, "value": str(raw)[:30]})
        stop_times.append((arr, dep))
        raw_sequence.extend([arr, dep])
    unrolled, rollovers, events, after_midnight = unroll(raw_sequence)
    major = major_events(events)
    removed_indexes = set()
    if major:
        repaired = repair_outliers(raw_sequence)
        if repaired is not None:
            raw_sequence, removed = repaired
            for index, original in removed:
                removed_indexes.add(index)
                quality.add("outlier-time-removed", source=source, operator=op["operator"], line=train.line_name,
                            message="One time cell contradicts the rest of its train (removing only that cell makes the train consistent). "
                                    "The single value was blanked, not replaced; the rest of the train is used.",
                            action="corrected", severity="warning",
                            sample={"row": train.source_row, "train": train.train_number, "day": train.day_label,
                                    "stop": train.stops[index // 2].name, "kind": "departure" if index % 2 else "arrival",
                                    "removedValue": seconds_to_clock(original)})
            unrolled, rollovers, events, after_midnight = unroll(raw_sequence)
            major = major_events(events)
    if rollovers:
        quality.add("midnight-rollover", source=source, operator=op["operator"], line=train.line_name,
                    message="After-midnight times stored as 00:xx were moved to 24:xx (+24h) so the train's clock is monotonic.",
                    action="corrected", severity="info", count=1,
                    sample={"row": train.source_row, "train": train.train_number})
    if after_midnight:
        quality.add("train-starts-after-midnight", source=source, operator=op["operator"], line=train.line_name,
                    message="First time of the train is before 04:00; treated as the previous service day (+24h).",
                    action="corrected", severity="info", sample={"row": train.source_row, "train": train.train_number})
    # A drop of <= 60 s between a stop's own arrival and departure is minute-rounding in the source.
    minor = len(events) - len(major)
    if minor:
        quality.add("dwell-rounding", source=source, operator=op["operator"], line=train.line_name,
                    message="Departure is up to 60 s earlier than the same stop's arrival (minute rounding in the source); kept as supplied.",
                    action="flagged", severity="info", count=minor, sample={"row": train.source_row, "train": train.train_number})
    train_inconsistent = bool(major)
    if train_inconsistent:
        index, before, after = major[0]
        quality.add("train-times-inconsistent", source=source, operator=op["operator"], line=train.line_name,
                    message="Times go backwards between stops and no single cell explains it (not midnight, not rounding). The train's own "
                            "times contradict its stop order, so it is excluded from frequency calculations rather than guessed at; "
                            "the records stay in the unified output.",
                    action="excluded-from-frequency", severity="error",
                    sample={"row": train.source_row, "train": train.train_number, "day": train.day_label,
                            "stop": train.stops[index // 2].name, "previous": seconds_to_clock(before), "then": seconds_to_clock(after)})

    # ---- stations ----------------------------------------------------------
    matches = []
    for stop in train.stops:
        cache_key = (line_key, stop.code, stop.name, use_code)
        hit = ctx.match_cache.get(cache_key)
        if hit is None:
            hit = registry.match(line_key, stop.name, code=stop.code or None, name_en=stop.name_en, use_code=use_code)
            ctx.match_cache[cache_key] = hit
        matches.append(hit)

    if any(not m.ok for m in matches) and len(ctx.gap_sequences[line_key]) < 20000:
        ctx.gap_sequences[line_key].append([(m.station_id, stop.name) for m, stop in zip(matches, train.stops)])

    direction = train.explicit_direction or direction_from_ordinals(
        [m.station_id for m in matches], registry.ordinals(line_key)
    )
    if direction == "UNKNOWN":
        quality.add("direction-undetermined", source=source, operator=op["operator"], line=train.line_name,
                    message="Direction could not be derived (fewer than two matched stops, or first and last stop coincide); records kept but not used for frequency.",
                    action="retained-unused", severity="warning",
                    sample={"row": train.source_row, "train": train.train_number, "from": train.origin, "to": train.destination})
    else:
        ctx.direction_destinations[(line_key, direction)][train.destination] += 1
    ctx.trains[line_key] += 1
    ctx.train_reuse[(line_key, weekday_type, train.train_number)] += 1

    # ---- duplicate stop inside one train ---------------------------------
    seen_ids = Counter(m.station_id for m in matches if m.station_id is not None)
    repeated = [sid for sid, n in seen_ids.items() if n > 1]
    if repeated:
        quality.add("duplicate-stop-in-train", source=source, operator=op["operator"], line=train.line_name,
                    message="The same registry station appears more than once in one train's stop list.", action="flagged",
                    sample={"row": train.source_row, "train": train.train_number, "station": registry.label(repeated[0])[0]})

    # ---- emit records --------------------------------------------------------
    last = len(train.stops) - 1
    for index, (stop, match) in enumerate(zip(train.stops, matches)):
        arr = unrolled[index * 2]
        dep = unrolled[index * 2 + 1]
        if dep is None and index != last and (index * 2 + 1) not in removed_indexes:
            quality.add("missing-departure-mid-train", source=source, operator=op["operator"], line=train.line_name,
                        message="A non-terminal stop has no departure time.", action="flagged",
                        sample={"row": stop.row, "train": train.train_number, "station": stop.name})
        station_ko = stop.name
        station_en = None
        if match.ok:
            registry_ko, station_en = registry.label(match.station_id)
            ctx.merged_names[(line_key, match.station_id)].add(stop.name)
            if match.detail == "code-only":
                ctx.alias_evidence[line_key][(stop.name, registry_ko, stop.code)] += 1
            elif match.detail == "code-name-conflict":
                quality.add("code-name-conflict", source=source, operator=op["operator"], line=train.line_name,
                            message="Source code and source name point at different registry stations; the code was used.",
                            action="flagged", severity="warning",
                            sample={"row": stop.row, "name": stop.name, "code": stop.code,
                                    "code_station": registry_ko, "name_station": registry.label(match.candidates[0])[0]})
        else:
            ctx.unmatched[line_key][(stop.name, stop.code)] += 1
        ctx.source_stops[line_key][(stop.name, stop.code, match.method, match.station_id)] += 1
        record = TimetableRecord(
            operator=op["operator"], line=op["line"], stationNameKo=station_ko, stationNameEn=station_en,
            stationCode=stop.code or None, serviceType=service, direction=direction, weekdayType=weekday_type,
            departureTime=seconds_to_clock(dep), arrivalTime=seconds_to_clock(arr), trainNumber=train.train_number,
            lineKey=line_key, stationId=match.station_id, dayCodes=day_codes, sourceFile=source,
            sourceRow=stop.row, sourceStationName=stop.name, sourceStationCode=stop.code or None,
            matchMethod=match.method if match.ok else match.method,
        )
        if train_inconsistent:
            record.matchMethod = record.matchMethod + "|excluded:inconsistent-train"
        ctx.stop_records[line_key] += 1
        yield record


# --------------------------------------------------------------------------
# Generic per-stop CSV / XLSX (header synonym mapped)
# --------------------------------------------------------------------------
GENERIC_DIRECTIONS = {
    "UP": "UP", "DOWN": "DOWN", "IN": "IN", "OUT": "OUT",
    "상행": "UP", "하행": "DOWN", "내선": "IN", "외선": "OUT",
}
GENERIC_DAY_ALIASES = {
    "DAY": "평일", "WEEKDAY": "평일", "WEEKDAYS": "평일",
    "SAT": "토요일", "SATURDAY": "토요일",
    "END": "휴일", "SUN": "일요일", "SUNDAY": "일요일", "HOLIDAY": "휴일",
}


def read_generic(info, ctx, default_op):
    """Yield RawTrain objects from a header-mapped per-stop file."""
    m = info.mapping
    source = info.path.name
    current, current_key = None, None
    for row_number, row in iter_rows(info):
        line_name = str(row.get(m.get("line", ""), "") or "").strip()
        op, reason = (operator_for_source_line(line_name) if line_name else (None, None))
        if op is None and line_name == "" and default_op:
            op, reason = default_op, None
        ctx.line_rows[(source, line_name or "(filename)")] += 1
        if op is None:
            ctx.out_of_scope[(source, line_name, reason or "No line column and the file name does not identify an operator")] += 1
            continue
        raw_day = str(row.get(m.get("weekdayType", ""), "") or "").strip()
        day_label = GENERIC_DAY_ALIASES.get(raw_day.upper(), raw_day)
        direction_raw = str(row.get(m.get("direction", ""), "") or "").strip()
        explicit_direction = GENERIC_DIRECTIONS.get(direction_raw.upper() if direction_raw.isascii() else direction_raw)
        service_label = str(row.get(m.get("serviceType", ""), "") or "").strip()
        train_number = str(row.get(m.get("trainNumber", ""), "") or "").strip()
        origin = str(row.get(m.get("origin", ""), "") or "").strip()
        destination = str(row.get(m.get("destination", ""), "") or "").strip()
        stop = RawStop(
            str(row.get(m.get("stationCode", ""), "") or "").strip(),
            str(row.get(m["stationNameKo"], "") or "").strip(),
            row.get(m.get("arrivalTime", "")), row.get(m["departureTime"]), row_number,
            str(row.get(m.get("stationNameEn", ""), "") or "").strip() or None,
        )
        ctx.layout_rows[(source, line_name or "(filename)", "stop")] += 1
        ctx.day_labels[op["lineKey"]][day_label] += 1
        key = (op["lineKey"], day_label, train_number, origin, destination, explicit_direction)
        if key != current_key or not train_number:
            if current is not None:
                yield (op_for_train(current, ctx), current)
            current_key = key
            current = RawTrain(source, row_number, line_name, day_label, service_label or "일반", train_number,
                               origin, destination, "stop", explicit_direction=explicit_direction)
            current._op = op
        current.stops.append(stop)
    if current is not None:
        yield (op_for_train(current, ctx), current)


def op_for_train(train, ctx):
    return train._op


def normalize_generic(info, ctx, engine, default_op=None):
    source = info.path.name
    by_line = defaultdict(list)
    for op, train in read_generic(info, ctx, default_op):
        by_line[op["lineKey"]].append((op, train))
    for line_key, items in by_line.items():
        for op, train in items:
            yield from process_train(train, op, ctx, False, source)


# --------------------------------------------------------------------------
# Seoul Metro CSV (kept semantically identical to the original builder)
# --------------------------------------------------------------------------
def normalize_seoul_csv(info, ctx):
    """Yield TimetableRecords for the Seoul Metro Lines 1-9 CSV.

    Departure parsing, the 00:xx -> 24:xx rule and the DAY/SAT/END codes are
    exactly those of the original build_train_intervals.py.
    """
    registry = ctx.registry
    source = info.path.name
    for row_number, row in iter_rows(info):
        line, code, name = row["호선"], row["역사코드"], row["역사명"]
        day, direction, express = row["주중주말"], row["방향"], row["급행여부"]
        arrival_raw, departure_raw = row["열차도착시간"], row["열차출발시간"]
        ctx.line_rows[(source, f"{line}호선")] += 1
        if day not in DAY_CODES:
            ctx.quality.add("unknown-day-code", source=source, operator=SEOUL_OPERATOR, line=f"{line}호선",
                            message=f"Unknown day code {day!r}; row excluded.", action="excluded", severity="error",
                            sample={"row": row_number, "value": day})
            continue
        if direction not in SEOUL_DIRECTIONS:
            ctx.quality.add("unknown-direction", source=source, operator=SEOUL_OPERATOR, line=f"{line}호선",
                            message=f"Unknown direction {direction!r}; row excluded.", action="excluded", severity="error",
                            sample={"row": row_number, "value": direction})
            continue
        line_key = str(line)
        hit = ctx.match_cache.get((line_key, name))
        if hit is None:
            hit = registry.match(line_key, name, use_code=False)
            ctx.match_cache[(line_key, name)] = hit
        departure = parse_departure(departure_raw, row_number) if departure_raw else None
        arrival = None
        if arrival_raw:
            try:
                arrival = parse_departure(arrival_raw, row_number)
            except ValueError:
                ctx.quality.add("invalid-time", source=source, operator=SEOUL_OPERATOR, line=f"{line}호선",
                                message="Arrival time could not be parsed.", action="flagged", severity="error",
                                sample={"row": row_number, "value": arrival_raw})
        if not hit.ok:
            ctx.unmatched[line_key][(name, code)] += 1
        else:
            ctx.merged_names[(line_key, hit.station_id)].add(name)
        ctx.source_stops[line_key][(name, code, hit.method, hit.station_id)] += 1
        label_ko, label_en = (registry.label(hit.station_id) if hit.ok else (name, None))
        yield TimetableRecord(
            operator=SEOUL_OPERATOR, line=registry.line_label(line_key)[1], stationNameKo=name, stationNameEn=label_en,
            stationCode=code, serviceType="EXPRESS" if express == "1" else "LOCAL", direction=direction,
            weekdayType=day, departureTime=seconds_to_clock(departure), arrivalTime=seconds_to_clock(arrival),
            trainNumber=row["열차코드"], lineKey=line_key, stationId=hit.station_id, dayCodes=(day,),
            sourceFile=source, sourceRow=row_number, sourceStationName=name, sourceStationCode=code,
            matchMethod=hit.method,
        )
        ctx.stop_records[line_key] += 1
