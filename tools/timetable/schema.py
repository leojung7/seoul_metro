"""Automatic schema detection (requirement 2) and raw row readers.

`detect_schema(path)` inspects the header of a CSV/XLSX file and returns a
SchemaInfo. Detection is content-based (never filename-based):

* ``seoul-metro-csv``      exact 12-column Seoul Metro train timetable
* ``national-standard``    공공데이터 "도시철도 운행정보" standard layout, one
                           workbook for many operators. Rows come in three
                           layouts, classified per row by the normalizer:
                           stop-rows, packed trains, headway bands/ranges
* ``generic-stop-rows``    any other per-stop timetable whose headers can be
                           mapped through the synonym table below (the mapping
                           used is recorded for review)
* ``not-timetable``        recognised non-timetable data (e.g. ridership)
* ``unknown``              unrecognised - reported, never silently skipped
"""

import csv
import re
from dataclasses import dataclass, field
from pathlib import Path

SEOUL_COLUMNS = [
    "고유번호", "호선", "역사코드", "역사명", "주중주말", "방향",
    "급행여부", "열차코드", "열차도착시간", "열차출발시간", "출발역", "도착역",
]

NATIONAL_REQUIRED = {"열차번호", "노선명", "운행구간기점명", "운행구간종점명", "요일구분", "운행구간정거장", "정거장도착시각"}
NATIONAL_DEPARTURE_HEADERS = ("정가장출발시각", "정거장출발시각")  # sic: the published header has a typo

NOT_TIMETABLE = [
    ("ridership-station-boardings", {"역명", "승차인원", "하차인원"}),
    ("ridership-card-daily", {"사용일자", "노선명", "역명", "승차총승객수"}),
    ("ridership-hourly", {"사용월", "호선명", "역명"}),
]

GENERIC_SYNONYMS = {
    "line": ["호선", "노선", "노선명", "line", "linename", "route"],
    "stationNameKo": ["역사명", "역명", "정거장", "정거장명", "운행구간정거장", "역", "station", "stationname", "stationnameko"],
    "stationNameEn": ["영문역명", "역명영문", "역명(영문)", "stationen", "stationnameen", "englishname"],
    "stationCode": ["역사코드", "역코드", "역번호", "stationcode", "stationid"],
    "direction": ["방향", "상하행", "상하행구분", "direction", "updown"],
    "weekdayType": ["주중주말", "요일구분", "요일", "운행요일", "daytype", "weekday", "weekdaytype"],
    "departureTime": ["열차출발시간", "출발시각", "출발시간", "정거장출발시각", "정가장출발시각", "departure", "departuretime", "dep"],
    "arrivalTime": ["열차도착시간", "도착시각", "도착시간", "정거장도착시각", "arrival", "arrivaltime", "arr"],
    "trainNumber": ["열차코드", "열차번호", "차번", "train", "trainno", "trainnumber"],
    "serviceType": ["급행여부", "운행유형", "열차종류", "급행", "service", "servicetype"],
    "origin": ["출발역", "운행구간기점명", "origin"],
    "destination": ["도착역", "운행구간종점명", "destination", "dest"],
}


@dataclass
class SchemaInfo:
    path: Path
    kind: str  # timetable | not-timetable | unknown
    schema: str
    sheet: str = ""
    encoding: str = ""
    header: list = field(default_factory=list)
    mapping: dict = field(default_factory=dict)
    confidence: float = 0.0
    notes: list = field(default_factory=list)

    def as_dict(self):
        return {
            "file": self.path.name,
            "kind": self.kind,
            "schema": self.schema,
            "sheet": self.sheet,
            "encoding": self.encoding,
            "confidence": round(self.confidence, 3),
            "header": self.header,
            "mapping": self.mapping,
            "notes": self.notes,
        }


def _clean(value):
    return re.sub(r"\s+", "", str(value if value is not None else "").lstrip("\ufeff"))


def _syn_key(value):
    return re.sub(r"[\s_\-]", "", str(value)).lower()


def sniff_encoding(path):
    raw = Path(path).read_bytes()[:200_000]
    for encoding in ("utf-8-sig", "cp949"):
        try:
            raw.decode(encoding)
            return encoding
        except UnicodeDecodeError:
            # the sample may cut a multibyte character in half; retry without the tail
            try:
                raw[:-4].decode(encoding)
                return encoding
            except UnicodeDecodeError:
                continue
    return "utf-8-sig"


def _read_header(path):
    """-> list of (sheet_name, encoding, header) candidates."""
    path = Path(path)
    suffix = path.suffix.lower()
    if suffix in {".xlsx", ".xlsm"}:
        try:
            import openpyxl
        except ImportError as error:  # pragma: no cover - environment specific
            raise RuntimeError("Reading .xlsx timetables requires openpyxl: pip install openpyxl") from error
        workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
        found = []
        for sheet in workbook.worksheets:
            first = next(sheet.iter_rows(min_row=1, max_row=1, values_only=True), None)
            if first:
                found.append((sheet.title, "xlsx", [_clean(v) for v in first if v is not None and _clean(v)]))
        workbook.close()
        return found
    if suffix in {".csv", ".txt"}:
        encoding = sniff_encoding(path)
        with path.open(encoding=encoding, newline="") as stream:
            header = next(csv.reader(stream), [])
        return [("", encoding, [_clean(v) for v in header if _clean(v)])]
    return []


def detect_schema(path):
    """Return the best SchemaInfo for each readable sheet of `path`."""
    path = Path(path)
    infos = []
    try:
        candidates = _read_header(path)
    except RuntimeError as error:
        return [SchemaInfo(path, "unknown", "unreadable", notes=[str(error)])]
    if not candidates:
        return [SchemaInfo(path, "unknown", "unreadable", notes=["No readable header row (unsupported file type or empty file)."])]

    for sheet, encoding, header in candidates:
        header_set = set(header)
        if header == [_clean(c) for c in SEOUL_COLUMNS]:
            infos.append(SchemaInfo(path, "timetable", "seoul-metro-csv", sheet, encoding, header, confidence=1.0,
                                    notes=["Exact match to the Seoul Metro 12-column timetable."]))
            continue
        if NATIONAL_REQUIRED <= header_set and header_set & set(NATIONAL_DEPARTURE_HEADERS):
            infos.append(SchemaInfo(path, "timetable", "national-standard", sheet, encoding, header, confidence=1.0,
                                    notes=["Multi-operator national standard layout; per-row layout (stop rows / packed "
                                           "trains / headway bands) is classified during normalization."]))
            continue
        skip = next((name for name, cols in NOT_TIMETABLE if cols <= header_set), None)
        if skip:
            infos.append(SchemaInfo(path, "not-timetable", skip, sheet, encoding, header, confidence=1.0,
                                    notes=["Recognised as non-timetable data; not used by the timetable pipeline."]))
            continue
        mapping = {}
        for field_name, synonyms in GENERIC_SYNONYMS.items():
            wanted = {_syn_key(s) for s in synonyms}
            for column in header:
                if _syn_key(column) in wanted:
                    mapping[field_name] = column
                    break
        needed = {"stationNameKo", "departureTime"}
        if needed <= set(mapping):
            score = len(mapping) / len(GENERIC_SYNONYMS)
            notes = ["Auto-mapped through the header synonym table - review the mapping."]
            missing = [f for f in ("line", "direction", "weekdayType", "trainNumber") if f not in mapping]
            if missing:
                notes.append("Columns not found: " + ", ".join(missing))
            infos.append(SchemaInfo(path, "timetable", "generic-stop-rows", sheet, encoding, header, mapping, score, notes))
            continue
        infos.append(SchemaInfo(path, "unknown", "unrecognised", sheet, encoding, header, confidence=0.0,
                                notes=["Header does not match any known timetable schema. Columns: " + ", ".join(header[:20])]))
    return infos


def iter_rows(info):
    """Yield (row_number, {header: value}) for one detected sheet."""
    path = info.path
    header = info.header
    if info.encoding == "xlsx":
        import openpyxl

        workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
        sheet = workbook[info.sheet]
        names = None
        for number, row in enumerate(sheet.iter_rows(values_only=True), start=1):
            if names is None:
                names = [_clean(v) for v in row]
                continue
            if row is None or all(v is None or v == "" for v in row):
                continue
            yield number, {name: value for name, value in zip(names, row) if name}
        workbook.close()
        return
    with path.open(encoding=info.encoding, newline="") as stream:
        reader = csv.reader(stream)
        names = [_clean(v) for v in next(reader, [])]
        for number, row in enumerate(reader, start=2):
            if not row:
                continue
            yield number, {name: value for name, value in zip(names, row) if name}
