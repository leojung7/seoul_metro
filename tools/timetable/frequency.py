"""Frequency engine shared by every operator.

Periods (requirement 5), half-open windows in seconds from service-day start:

    morning  [07:00, 09:00)    midday  [10:00, 16:00)
    evening  [17:00, 19:00)    late    [20:00, end of service day)

For every station + line + day type + direction and every period the engine
reports the average headway, train (departure) count, first train and last
train. Averages are the arithmetic mean of gaps between consecutive scheduled
departures *inside the same window*; nothing is interpolated or estimated.

Two evidence bases exist and are never mixed inside one window:

* departures      - discrete scheduled departures (the normal case)
* stated-headway  - a published "operating hours X~Y, every N minutes" band.
                    Only produced when ONE stated headway covers the whole
                    window. No train count / first / last is invented for it.
"""

from collections import defaultdict

WINDOWS = {
    "morning": {"start": 7 * 3600, "end": 9 * 3600, "label": "07:00-09:00"},
    "midday": {"start": 10 * 3600, "end": 16 * 3600, "label": "10:00-16:00"},
    "evening": {"start": 17 * 3600, "end": 19 * 3600, "label": "17:00-19:00"},
    "late": {"start": 20 * 3600, "end": None, "label": "20:00+"},
}


# --------------------------------------------------------------------------
# Functions kept byte-compatible with the original build_train_intervals.py
# --------------------------------------------------------------------------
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


# --------------------------------------------------------------------------
# Extended summary (adds first / last train)
# --------------------------------------------------------------------------
def summarize_period(times, start, end):
    """summarize_window() plus the first and last departure inside the window.

    `times` must be sorted. The three original keys are unchanged so existing
    consumers (app.js) keep working; firstSeconds/lastSeconds are additive.
    """
    selected = [value for value in times if start <= value and (end is None or value < end)]
    gaps = [right - left for left, right in zip(selected, selected[1:])]
    return {
        "averageSeconds": round(sum(gaps) / len(gaps), 6) if gaps else None,
        "departureCount": len(selected),
        "intervalCount": len(gaps),
        "firstSeconds": selected[0] if selected else None,
        "lastSeconds": selected[-1] if selected else None,
    }


def summarize_band_window(bands, start, end):
    """Stated headway for one window, or (None, reason).

    `bands` is an iterable of (band_start, band_end, headway_seconds). A value is
    returned only if one distinct headway covers the whole window without gaps.
    """
    bands = sorted(set(bands))
    if not bands:
        return None, "no-band"
    if end is None:  # open-ended window: runs to the end of the stated service
        end = max(b[1] for b in bands)
        if end <= start:
            return None, "no-band"
    overlapping = [b for b in bands if b[0] < end and b[1] > start]
    if not overlapping:
        return None, "no-band"
    headways = {b[2] for b in overlapping}
    if len(headways) > 1:
        return None, "mixed-headways"
    cursor = start
    for b_start, b_end, _ in sorted(overlapping):
        if b_start > cursor:
            return None, "partial-coverage"
        cursor = max(cursor, b_end)
    if cursor < end:
        return None, "partial-coverage"
    return headways.pop(), None


class FrequencyEngine:
    """Accumulates departures / bands and produces the station summaries."""

    def __init__(self, windows=WINDOWS):
        self.windows = windows
        self.groups = defaultdict(list)  # (station_id, line_key, day, direction) -> [sec]
        self.bands = defaultdict(set)  # (line_key, day, direction) -> {(start, end, headway_sec)}
        self.ranges = {}  # (line_key, day, direction) -> {"minSeconds","maxSeconds",...}
        self.departure_rows = 0

    def add_departure(self, station_id, line_key, day, direction, seconds):
        self.groups[(station_id, line_key, day, direction)].append(seconds)
        self.departure_rows += 1

    def add_band(self, line_key, day, direction, start, end, headway_seconds):
        self.bands[(line_key, day, direction)].add((start, end, headway_seconds))

    def add_range(self, line_key, day, direction, min_seconds, max_seconds):
        key = (line_key, day, direction)
        old = self.ranges.get(key)
        if old:
            min_seconds = min(min_seconds, old["minSeconds"])
            max_seconds = max(max_seconds, old["maxSeconds"])
        self.ranges[key] = {"minSeconds": min_seconds, "maxSeconds": max_seconds}

    def band_line_days(self):
        return {(line, day) for (line, day, _direction) in self.bands}

    def build_stations(self, line_station_ids, skip_departure_lines_days=frozenset()):
        """Return (stations_payload, stats).

        `line_station_ids[line_key]` lists the registry station ids of lines that
        have stated-headway bands; the band is attached to each of them.
        `skip_departure_lines_days` holds (line, day) pairs whose discrete
        departures are partial (band-only lines) and must not be counted.
        """
        stations = {}
        stats = {"groups": 0, "windows": 0, "windowsWithInterval": 0, "skippedPartialDepartures": 0}

        for (station_id, line_key, day, direction), departures in sorted(self.groups.items(), key=_sort_key):
            if (line_key, day) in skip_departure_lines_days:
                stats["skippedPartialDepartures"] += len(departures)
                continue
            departures.sort()
            day_data = stations.setdefault(str(station_id), {}).setdefault(line_key, {}).setdefault(day, {})
            day_data[direction] = {
                period: summarize_period(departures, bounds["start"], bounds["end"])
                for period, bounds in self.windows.items()
            }
            stats["groups"] += 1
            for summary in day_data[direction].values():
                stats["windows"] += 1
                stats["windowsWithInterval"] += summary["intervalCount"] > 0

        for (line_key, day, direction), band_set in sorted(self.bands.items()):
            summaries = {}
            for period, bounds in self.windows.items():
                headway, reason = summarize_band_window(band_set, bounds["start"], bounds["end"])
                if headway is None:
                    continue
                summaries[period] = {
                    "averageSeconds": float(headway),
                    "departureCount": None,
                    "intervalCount": None,
                    "firstSeconds": None,
                    "lastSeconds": None,
                    "basis": "stated-headway",
                }
            if not summaries:
                continue
            for station_id in line_station_ids.get(line_key, ()):
                day_data = stations.setdefault(str(station_id), {}).setdefault(line_key, {}).setdefault(day, {})
                if direction in day_data:  # never overwrite departure-derived data
                    continue
                day_data[direction] = {
                    period: summaries.get(period, _empty_summary()) for period in self.windows
                }
        return stations, stats


def _empty_summary():
    return {
        "averageSeconds": None,
        "departureCount": 0,
        "intervalCount": 0,
        "firstSeconds": None,
        "lastSeconds": None,
    }


def _sort_key(item):
    (station_id, line_key, day, direction), _ = item
    return (station_id, str(line_key), day, direction)
