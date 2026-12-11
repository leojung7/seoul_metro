"""Operator / line configuration.

This is a *mapping table*, not data: it says which source line name belongs to
which operator and to which registry line key (data.js `D.L` key). `operator`
uses the names from the project brief.
"""

import re
import unicodedata

SEOUL_OPERATOR = "Seoul Metro"

# operator label, registry line key, source line names found in national-standard files
OPERATORS = [
    {"operator": "Shinbundang Line", "line": "Shinbundang Line", "lineKey": "신분당선", "sourceLines": ["신분당선"]},
    {"operator": "Suin-Bundang Line", "line": "Suin-Bundang Line", "lineKey": "수인분당선", "sourceLines": ["수인분당선"]},
    {"operator": "Gyeongui-Jungang Line", "line": "Gyeongui-Jungang Line", "lineKey": "경의선", "sourceLines": ["경의중앙선"]},
    {"operator": "Gyeonggang Line", "line": "Gyeonggang Line", "lineKey": "경강선", "sourceLines": ["경강선"]},
    {"operator": "Gyeongchun Line", "line": "Gyeongchun Line", "lineKey": "경춘선", "sourceLines": ["경춘선"]},
    {"operator": "GTX-A", "line": "GTX-A", "lineKey": "GTX-A", "sourceLines": []},
    {"operator": "AREX", "line": "AREX", "lineKey": "공항철도", "sourceLines": ["인천국제공항선", "공항철도"]},
    {"operator": "Seohae Line", "line": "Seohae Line", "lineKey": "서해선", "sourceLines": ["서해선"]},
    {"operator": "Ui-Sinseol LRT", "line": "Ui-Sinseol LRT", "lineKey": "우이신설경전철", "sourceLines": ["수도권 경량도시철도 우이신설선", "우이신설선"]},
    {"operator": "Yongin EverLine", "line": "Yongin EverLine", "lineKey": "용인경전철", "sourceLines": ["에버라인", "용인에버라인"]},
    {"operator": "Gimpo Goldline", "line": "Gimpo Goldline", "lineKey": "김포도시철도", "sourceLines": ["김포골드라인"]},
    {"operator": "Incheon Line 1", "line": "Incheon Line 1", "lineKey": "인천선", "sourceLines": ["인천지하철 1호선"]},
    {"operator": "Incheon Line 2", "line": "Incheon Line 2", "lineKey": "인천2호선", "sourceLines": ["인천지하철 2호선"]},
    {"operator": "Uijeongbu LRT", "line": "Uijeongbu LRT", "lineKey": "의정부경전철", "sourceLines": ["의정부", "의정부경전철"]},
    {"operator": "Sillim Line", "line": "Sillim Line", "lineKey": "신림선", "sourceLines": ["수도권 경량도시철도 신림선", "신림선"]},
]

SEOUL_LINES = {str(n): f"서울 도시철도 {n}호선" for n in range(1, 10)}

# Source lines that exist in the supplied files but are deliberately NOT ingested.
OUT_OF_SCOPE = {
    **{name: "Superseded: the dated Seoul Metro CSV already supplies Lines 1-9 in full"
       for name in SEOUL_LINES.values()},
    "경부선": "Korail section of Seoul Line 1 - not in the requested operator list",
    "경인선": "Korail section of Seoul Line 1 - not in the requested operator list",
    "일산선": "Korail section of Seoul Line 3 - not in the requested operator list",
    "안산과천선": "Korail section of Seoul Line 4 - not in the requested operator list",
    "수도권 도시철도 7호선": "Line 7 extension - not in the requested operator list",
    "동해선": "Outside the Seoul-area station registry",
    "광주1호선": "Outside the Seoul-area station registry",
    "부산김해경전철": "Outside the Seoul-area station registry",
}
for _prefix in ("부산 도시철도", "대구도시철도", "대전 도시철도"):
    for _n in range(1, 5):
        OUT_OF_SCOPE[f"{_prefix} {_n}호선"] = "Outside the Seoul-area station registry"


def _key(name):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", str(name or "")))


_BY_SOURCE_LINE = {_key(name): op for op in OPERATORS for name in op["sourceLines"]}
_OUT_OF_SCOPE = {_key(name): reason for name, reason in OUT_OF_SCOPE.items()}


def operator_for_source_line(source_line):
    """-> (operator dict | None, out-of-scope reason | None)."""
    key = _key(source_line)
    op = _BY_SOURCE_LINE.get(key)
    if op:
        return op, None
    return None, _OUT_OF_SCOPE.get(key, "Line is not configured in tools/timetable/operators.py")


def operator_for_filename(path_name):
    """Best-effort operator guess for per-operator files named after their line."""
    stem = _key(path_name).lower()
    for op in OPERATORS:
        names = [op["operator"], op["line"], *op["sourceLines"]]
        if any(_key(n).lower() in stem for n in names if n):
            return op
    return None


def seoul_operator():
    return {"operator": SEOUL_OPERATOR, "line": None, "lineKey": None, "sourceLines": []}
