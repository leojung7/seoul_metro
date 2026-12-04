import sys
import unittest
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_train_intervals import parse_departure, summarize_window


class TrainIntervalTests(unittest.TestCase):
    def test_midnight_departure_is_late_service_time(self):
        self.assertEqual(parse_departure("00:00:00", 2), 24 * 60 * 60)
        self.assertEqual(parse_departure("25:11:30", 2), 25 * 60 * 60 + 11 * 60 + 30)

    def test_average_uses_only_consecutive_departures_inside_window(self):
        departures = [6 * 3600 + 59 * 60, 7 * 3600, 7 * 3600 + 120, 9 * 3600]
        self.assertEqual(
            summarize_window(departures, 7 * 3600, 9 * 3600),
            {"averageSeconds": 120.0, "departureCount": 2, "intervalCount": 1},
        )

    def test_one_departure_has_no_interval(self):
        self.assertEqual(
            summarize_window([7 * 3600], 7 * 3600, 9 * 3600),
            {"averageSeconds": None, "departureCount": 1, "intervalCount": 0},
        )

    def test_simultaneous_official_departures_are_not_discarded(self):
        self.assertEqual(
            summarize_window([7 * 3600, 7 * 3600], 7 * 3600, 9 * 3600),
            {"averageSeconds": 0.0, "departureCount": 2, "intervalCount": 1},
        )


if __name__ == "__main__":
    unittest.main()
