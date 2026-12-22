"""Data-quality guard: English station names must start with a capital letter (or a digit)."""
import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class EnglishNameTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        text = (ROOT / "data.js").read_text(encoding="utf-8")
        cls.data = json.loads(re.search(r"const D = (\{.*\});\s*\n\nconst BRANCH_NAMES", text, re.S).group(1))

    def test_no_english_station_name_starts_with_a_lowercase_letter(self):
        bad = [(s[0], s[1]) for s in self.data["S"] if s[1][:1].islower()]
        self.assertEqual(bad, [], "English names must be capitalised")

    def test_no_display_name_override_starts_with_a_lowercase_letter(self):
        text = (ROOT / "data.js").read_text(encoding="utf-8")
        names = re.findall(r'"en":\s*"([^"]+)"', text)
        self.assertEqual([n for n in names if n[:1].islower()], [])

    def test_uijeongbu_lrt_stations(self):
        names = {s[0]: s[1] for s in self.data["S"] if "의정부경전철" in s[8]}
        self.assertEqual((names["새말"], names["효자"], names["곤제"], names["어룡"]), ("Sae-mal", "Hyoja", "Gonjae", "Eoryong"))


if __name__ == "__main__":
    unittest.main()
