"""Tests for the multi-operator timetable pipeline.

Run: python -m unittest discover -s tools -p "test_*.py"

Synthetic fixtures below exist ONLY inside these tests (to exercise parsers and
schema detection); no synthetic data is ever written to the app's outputs.
"""

import csv
import datetime
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from timetable.frequency import FrequencyEngine, WINDOWS, parse_departure, summarize_band_window, summarize_period, summarize_window  # noqa: E402
from timetable.normalizers import (  # noqa: E402
    classify_layout, direction_from_ordinals, map_day_label, pair_packed, repair_outliers, split_station_cell,
    split_time_cell, to_seconds, unroll,
)
from timetable.schema import SEOUL_COLUMNS, detect_schema  # noqa: E402
from timetable.stations import Registry, code_key, name_key  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
H = 3600


class ParserTests(unittest.TestCase):
    def test_time_cells(self):
        self.assertEqual(to_seconds(datetime.time(5, 30, 15)), (5 * H + 30 * 60 + 15, "ok"))
        self.assertEqual(to_seconds("5:30"), (5 * H + 1800, "ok"))
        self.assertEqual(to_seconds("24:10:00"), (24 * H + 600, "ok"))
        for blank in (None, "", "  :  ", ":", "-:", float("nan")):
            self.assertEqual(to_seconds(blank), (None, "missing"), repr(blank))
        for bad in ("9:3", ":0:59", "abc", "12:75"):
            self.assertEqual(to_seconds(bad), (None, "invalid"), bad)

    def test_day_labels(self):
        self.assertEqual(map_day_label("평일"), (("DAY",), None))
        self.assertEqual(map_day_label("토요일+휴일"), (("SAT", "END"), None))
        self.assertEqual(map_day_label("주말+공휴일"), (("SAT", "END"), None))
        self.assertEqual(map_day_label("토+공휴일"), (("SAT", "END"), None))
        self.assertEqual(map_day_label("휴일"), (("END",), None))  # Saturday is NOT assumed
        self.assertEqual(map_day_label("명절"), ((), "명절"))

    def test_packed_cells_all_dialects(self):
        self.assertEqual(split_station_cell("D04-신사+D05-논현"), [("D04", "신사"), ("D05", "논현")])
        self.assertEqual(split_station_cell("3125-예술회관,3126-인천터미널"), [("3125", "예술회관"), ("3126", "인천터미널")])
        self.assertEqual(split_station_cell("001-사우(김포시청)역+002-풍무역"), [("001", "사우(김포시청)역"), ("002", "풍무역")])
        self.assertEqual(split_station_cell("214-석바위시장,215인천가좌"), [("214", "석바위시장"), ("215", "인천가좌")])
        self.assertEqual(split_time_cell("D19-10:17+D18-10:21"), [("D19", "10:17"), ("D18", "10:21")])
        self.assertEqual(split_time_cell("001-  :  +002-5:31"), [("001", "  :"), ("002", "5:31")])
        self.assertEqual(split_time_cell("001+06:00+002+06:45"), [("001", "06:00"), ("002", "06:45")])  # AREX dialect

    def test_pairing_by_code_then_position(self):
        stations = [("D04", "신사"), ("D05", "논현")]
        self.assertEqual(pair_packed(stations, [], [("D05", "5:32"), ("D04", "5:30")]),
                         [("D04", "신사", None, "5:30"), ("D05", "논현", None, "5:32")])
        self.assertIsNone(pair_packed(stations, [], [("D04", "5:30")] * 3))  # cannot pair -> reported, not guessed

    def test_layout_classification(self):
        self.assertEqual(classify_layout("강남", None, datetime.time(5, 0)), "stop")
        self.assertEqual(classify_layout("001-강남+002-역삼", None, "001-5:00+002-5:02"), "packed")
        self.assertEqual(classify_layout("4.19민주묘지", None, datetime.time(5, 0)), "stop")  # not a packed cell
        self.assertEqual(classify_layout("001-a+002-b", None, "운영시간 - 7:00 ~ 21:00 운행간격 - 6분"), "band")
        self.assertEqual(classify_layout("001-a+002-b", None, "운행시격 2분30초~10분"), "range")

    def test_midnight_rollover_and_after_midnight_start(self):
        values = [23 * H + 58 * 60, 23 * H + 59 * 60, 1 * 60, 3 * 60]  # 23:58 23:59 00:01 00:03
        out, rollovers, events, started = unroll(values)
        self.assertEqual(out, [23 * H + 3480, 23 * H + 3540, 24 * H + 60, 24 * H + 180])
        self.assertEqual((rollovers, events, started), (1, [], False))
        out, _, _, started = unroll([10 * 60, 12 * 60])  # train starting 00:10
        self.assertTrue(started)
        self.assertEqual(out[0], 24 * H + 600)

    def test_single_outlier_is_blanked_not_replaced(self):
        seq = [None, 8 * H + 31 * 60, 8 * H + 34 * 60, 8 * H + 35 * 60, 5 * H + 32 * 60, 8 * H + 47 * 60]
        fixed = repair_outliers(seq)
        self.assertIsNotNone(fixed)
        new, removed = fixed
        self.assertEqual(removed, [(4, 5 * H + 32 * 60)])
        self.assertIsNone(new[4])
        self.assertEqual(new[5], 8 * H + 47 * 60)  # neighbours untouched

    def test_reversed_train_is_quarantined_not_repaired(self):
        seq = [None, 6 * H + 40 * 60, 6 * H + 35 * 60, 6 * H + 33 * 60, 6 * H + 31 * 60, 6 * H + 29 * 60]
        self.assertIsNone(repair_outliers(seq))

    def test_direction_from_ordinals(self):
        order = {1: 0, 2: 1, 3: 2}
        self.assertEqual(direction_from_ordinals([1, 2, 3], order), "DOWN")
        self.assertEqual(direction_from_ordinals([3, None, 1], order), "UP")
        self.assertEqual(direction_from_ordinals([2], order), "UNKNOWN")


class FrequencyTests(unittest.TestCase):
    def test_legacy_functions_unchanged(self):
        self.assertEqual(parse_departure("00:01:00", 2), 24 * H + 60)
        self.assertEqual(summarize_window([7 * H, 7 * H + 120], 7 * H, 9 * H), {"averageSeconds": 120.0, "departureCount": 2, "intervalCount": 1})

    def test_period_summary_has_first_last_count_average(self):
        times = [7 * H, 7 * H + 300, 7 * H + 900, 9 * H, 20 * H + 60, 24 * H + 600]
        m = summarize_period(times, 7 * H, 9 * H)
        self.assertEqual((m["departureCount"], m["intervalCount"], m["firstSeconds"], m["lastSeconds"]), (3, 2, 7 * H, 7 * H + 900))
        self.assertEqual(m["averageSeconds"], 450.0)
        late = summarize_period(times, 20 * H, None)
        self.assertEqual((late["departureCount"], late["lastSeconds"]), (2, 24 * H + 600))  # 20:00+ includes 24:xx
        empty = summarize_period(times, 10 * H, 16 * H)
        self.assertEqual((empty["averageSeconds"], empty["departureCount"], empty["firstSeconds"]), (None, 0, None))

    def test_window_boundaries_are_half_open(self):
        m = summarize_period([9 * H - 1, 9 * H], 7 * H, 9 * H)
        self.assertEqual(m["departureCount"], 1)

    def test_stated_headway_only_when_one_value_covers_whole_window(self):
        bands = {(7 * H, 21 * H, 360)}
        self.assertEqual(summarize_band_window(bands, 7 * H, 9 * H), (360, None))
        self.assertEqual(summarize_band_window(bands, 20 * H, None), (360, None))
        mixed = {(17 * H, 20 * H, 240), (20 * H, 22 * H, 360)}
        self.assertEqual(summarize_band_window(mixed, 20 * H, None), (360, None))
        self.assertEqual(summarize_band_window(mixed | {(22 * H, 23 * H + 1800, 600)}, 20 * H, None)[0], None)
        self.assertEqual(summarize_band_window({(17 * H, 20 * H, 240)}, 10 * H, 16 * H), (None, "no-band"))
        self.assertEqual(summarize_band_window({(17 * H, 18 * H, 240)}, 17 * H, 19 * H), (None, "partial-coverage"))

    def test_engine_never_overwrites_departure_data_with_bands(self):
        e = FrequencyEngine()
        e.add_departure(1, "L", "DAY", "UP", 7 * H)
        e.add_departure(1, "L", "DAY", "UP", 7 * H + 300)
        e.add_band("L", "DAY", "UP", 7 * H, 9 * H, 600)
        stations, _ = e.build_stations({"L": [1]})
        self.assertEqual(stations["1"]["L"]["DAY"]["UP"]["morning"]["averageSeconds"], 300.0)
        self.assertNotIn("basis", stations["1"]["L"]["DAY"]["UP"]["morning"])


class SchemaDetectionTests(unittest.TestCase):
    def write(self, name, header, rows=(), encoding="utf-8-sig"):
        path = Path(self.tmp.name) / name
        with path.open("w", encoding=encoding, newline="") as f:
            w = csv.writer(f)
            w.writerow(header)
            w.writerows(rows)
        return path

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()

    def tearDown(self):
        self.tmp.cleanup()

    def test_seoul_csv_in_cp949(self):
        info = detect_schema(self.write("a.csv", SEOUL_COLUMNS, encoding="cp949"))[0]
        self.assertEqual((info.kind, info.schema), ("timetable", "seoul-metro-csv"))

    def test_national_standard_header(self):
        header = ["열차번호", "노선번호", "노선명", "운행구간기점명", "운행구간종점명", "운행유형", "요일구분", "운행구간정거장", "정거장도착시각", "정가장출발시각"]
        info = detect_schema(self.write("b.csv", header))[0]
        self.assertEqual(info.schema, "national-standard")

    def test_non_timetable_is_recognised_and_skipped_explicitly(self):
        info = detect_schema(self.write("c.csv", ["연번", "역명", "승차인원", "하차인원"]))[0]
        self.assertEqual((info.kind, info.schema), ("not-timetable", "ridership-station-boardings"))

    def test_generic_per_operator_file_is_auto_mapped(self):
        info = detect_schema(self.write("d.csv", ["Line", "Station", "Direction", "DayType", "Departure", "Arrival", "TrainNo"]))[0]
        self.assertEqual(info.schema, "generic-stop-rows")
        self.assertEqual(info.mapping["stationNameKo"], "Station")
        self.assertEqual(info.mapping["departureTime"], "Departure")
        self.assertEqual(info.mapping["trainNumber"], "TrainNo")

    def test_unknown_schema_is_reported_not_ignored(self):
        info = detect_schema(self.write("e.csv", ["foo", "bar"]))[0]
        self.assertEqual((info.kind, info.schema), ("unknown", "unrecognised"))
        self.assertIn("foo", info.notes[0])


class MatchingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.reg = Registry(ROOT / "data.js")

    def test_code_normalisation(self):
        self.assertEqual(code_key("D04"), "D4")
        self.assertEqual(code_key(" 0150 "), "150")

    def test_name_keys_ignore_punctuation_and_station_suffix(self):
        self.assertEqual(name_key("4.19민주묘지"), name_key("4·19민주묘지"))
        self.assertEqual(name_key("마산역"), name_key("마산"))

    def test_match_order_code_ko_en_alias(self):
        m = self.reg.match("신분당선", "엉뚱한이름", code="D04", use_code=True)  # code wins even if the name is wrong
        self.assertTrue(m.ok and m.method == "code" and self.reg.label(m.station_id)[0] == "신사")
        self.assertEqual(self.reg.match("신분당선", "강남").method, "ko")
        self.assertEqual(self.reg.match("신분당선", "xx", name_en="Gangnam").method, "en")
        self.assertEqual(self.reg.match("수인분당선", "대모산").method, "curated-alias")

    def test_same_name_on_other_line_is_not_matched(self):
        self.assertFalse(self.reg.match("신분당선", "서울역").ok)  # exists in the registry, but not on this line
        self.assertEqual(self.reg.match("신분당선", "서울역").method, "unmatched")

    def test_every_curated_alias_points_at_a_real_station_on_its_line(self):
        for e in self.reg.curated_entries:
            m = self.reg.match(e["lineKey"], e["source"])
            self.assertTrue(m.ok and self.reg.label(m.station_id)[0] == e["station"], e)
            self.assertIn("trains", e["evidence"])


class GeneratedOutputTests(unittest.TestCase):
    """Checks on the committed build outputs against the raw sources."""

    @classmethod
    def setUpClass(cls):
        text = (ROOT / "train-intervals.js").read_text(encoding="utf-8")
        cls.payload = json.loads(text[text.index("=") + 1:text.rindex(";")])
        cov = (ROOT / "timetable-coverage.js").read_text(encoding="utf-8")
        cls.cov = json.loads(cov[cov.index("=") + 1:cov.rindex(";")])

    def test_seoul_lines_match_an_independent_recomputation_from_the_raw_csv(self):
        """Re-derives Line 1-9 windows straight from the CSV with the legacy functions."""
        src = next((ROOT / "data-sources" / "timetable").glob("서울교통공사*.csv"))
        reg = Registry(ROOT / "data.js")
        groups = {}
        with src.open(encoding="cp949", newline="") as f:
            r = csv.DictReader(f)
            for i, row in enumerate(r, start=2):
                if not row["열차출발시간"]:
                    continue
                hit = reg.match(row["호선"], row["역사명"])
                groups.setdefault((hit.station_id, row["호선"], row["주중주말"], row["방향"]), []).append(parse_departure(row["열차출발시간"], i))
        checked = 0
        for (sid, line, day, direction), times in groups.items():
            times.sort()
            got = self.payload["stations"][str(sid)][line][day][direction]
            for period, b in WINDOWS.items():
                want = summarize_window(times, b["start"], b["end"])
                for k in want:
                    self.assertEqual(got[period][k], want[k], (sid, line, day, direction, period, k))
                checked += 1
        self.assertEqual(checked, 10692)  # same window count as before the upgrade

    def test_coverage_is_consistent_with_intervals(self):
        for op in self.cov["operators"]:
            self.assertEqual(op["covered"] + op["missing"], op["total"])
        covered = {(o["operator"]): o["covered"] for o in self.cov["operators"]}
        self.assertEqual(covered["Seoul Metro"], 458)

    def test_no_invented_values(self):
        """Stated-headway windows carry no counts; per-train windows have count = intervals + 1."""
        for lines in self.payload["stations"].values():
            for days in lines.values():
                for dirs in days.values():
                    for periods in dirs.values():
                        for w in periods.values():
                            if w.get("basis") == "stated-headway":
                                self.assertIsNone(w["departureCount"])
                                self.assertIsNone(w["firstSeconds"])
                            elif w["intervalCount"]:
                                self.assertEqual(w["intervalCount"], w["departureCount"] - 1)


if __name__ == "__main__":
    unittest.main()
