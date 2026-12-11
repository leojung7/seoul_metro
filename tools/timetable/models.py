"""Unified internal timetable model and shared constants."""

from collections import defaultdict
from dataclasses import dataclass
from typing import Optional

# The single internal timetable model (requirement 3). Every operator-specific
# format is converted to exactly these fields; the extra audit fields below are
# kept on the record so every report line can be traced back to a source row.
UNIFIED_FIELDS = (
    "operator",
    "line",
    "stationNameKo",
    "stationNameEn",
    "stationCode",
    "serviceType",
    "direction",
    "weekdayType",
    "departureTime",
    "arrivalTime",
    "trainNumber",
)

DAY_CODES = ("DAY", "SAT", "END")
DAY_LABELS = {"DAY": "Weekday", "SAT": "Saturday", "END": "Sunday/Holiday"}
SERVICE_TYPES = ("LOCAL", "EXPRESS", "DIRECT")


@dataclass(slots=True)
class TimetableRecord:
    # --- unified model -----------------------------------------------------
    operator: str
    line: str
    stationNameKo: str
    stationNameEn: Optional[str]
    stationCode: Optional[str]
    serviceType: str
    direction: str
    weekdayType: str  # canonical day-code set, e.g. "DAY", "SAT+END"
    departureTime: Optional[str]  # "HH:MM:SS" service-day clock (may be >= 24:00:00)
    arrivalTime: Optional[str]
    trainNumber: str
    # --- audit fields (not part of the published model) --------------------
    lineKey: str = ""
    stationId: Optional[int] = None
    dayCodes: tuple = ()
    sourceFile: str = ""
    sourceRow: int = 0
    sourceStationName: str = ""
    sourceStationCode: Optional[str] = None
    matchMethod: str = ""

    def as_unified(self):
        return {name: getattr(self, name) for name in UNIFIED_FIELDS}


def seconds_to_clock(seconds):
    """Seconds since service-day start -> 'HH:MM:SS' (hours may exceed 23)."""
    if seconds is None:
        return None
    seconds = int(round(seconds))
    return f"{seconds // 3600:02d}:{seconds % 3600 // 60:02d}:{seconds % 60:02d}"


class QualityLog:
    """Collects data-quality findings so nothing is dropped silently."""

    def __init__(self, sample_limit=8):
        self.sample_limit = sample_limit
        self._items = {}

    def add(self, code, *, source="", operator="", line="", message="", action="flagged",
            severity="warning", sample=None, count=1):
        key = (code, source, operator, line)
        item = self._items.get(key)
        if item is None:
            item = self._items[key] = {
                "code": code,
                "severity": severity,
                "source": source,
                "operator": operator,
                "line": line,
                "message": message,
                "action": action,
                "count": 0,
                "samples": [],
            }
        item["count"] += count
        if sample is not None and len(item["samples"]) < self.sample_limit:
            item["samples"].append(sample)

    def items(self):
        order = {"error": 0, "warning": 1, "info": 2}
        return sorted(
            self._items.values(),
            key=lambda i: (order.get(i["severity"], 3), i["code"], i["operator"], i["line"], i["source"]),
        )

    def count(self, code):
        return sum(i["count"] for i in self._items.values() if i["code"] == code)


def nested():
    return defaultdict(nested)
