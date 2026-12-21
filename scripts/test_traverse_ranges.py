"""Regression tests for the desktop validator's inclusive header ranges."""
import unittest
import copy
from scripts.field_data_validation import DEFAULT_SETTINGS, R_FILE_VS_DATA, R_PERMIT_BORDERS, inside_permit, validate_workbooks


class TraverseRangeTests(unittest.TestCase):
    def test_permit_positions(self):
        cases = [
            ({}, 0, "default", []),
            ({"PL-X_mE": 364999}, 0, "default", [("PL-X_mE", "error")]),
            ({"X_mE": 365201}, 0, "default", [("X_mE", "error")]),
            ({"PL-X_mE": 364999, "X_mE": 365201}, 0, "default", [("PL-X_mE", "error"), ("X_mE", "error")]),
            ({"PL-X_mE": 365000, "PL-Y_mN": 2530000, "X_mE": 365200}, 0, "default", []),
            ({"X_mE": 365201}, 1, "default", []),
            ({"X_mE": 365201.1}, 1, "default", [("X_mE", "error")]),
            ({"Datum_Zone": "28N", "X_mE": 365201}, 0, "default", [("Datum_Zone", "warning")]),
            ({"PL-X_mE": None, "X_mE": None}, 0, "default", []),
            ({"X_mE": 365201}, 0, "warning", [("X_mE", "warning")]),
            ({"X_mE": 365201}, 0, "off", []),
        ]
        for overrides, tolerance, mode, expected in cases:
            with self.subTest(overrides=overrides, tolerance=tolerance, mode=mode):
                settings = copy.deepcopy(DEFAULT_SETTINGS)
                settings["permitBorders"] = {"datumZone": "29N", "toleranceMeters": tolerance, "polygons": {
                    "3419": [[365000, 2530000], [365200, 2530000], [365200, 2531000], [365000, 2531000]]}}
                settings["rules"]["permitBorders"] = mode
                data = {"Permit Num": 3419, "SampleType": "SOF", "Datum_Zone": "29N", "PL-X_mE": 365080,
                        "PL-Y_mN": 2530908, "X_mE": 365084, "Y_mN": 2530910, **overrides}
                rows = [[], [], [], [], [], [(c["label"], False) for c in settings["columns"]],
                        [(data.get(c["key"]), False) for c in settings["columns"]]]
                result = validate_workbooks([("10122026_Field Data Capture Sheet_PR3419_MV.xlsx", [("Field", rows)])], settings=settings)[0]
                found = [(i["column"], i["severity"]) for r in result["rows"] for i in r["issues"] if i["rule"] == R_PERMIT_BORDERS]
                self.assertEqual(found, expected)

    def test_concave_border(self):
        polygon = [[0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]]
        self.assertTrue(inside_permit(2, 8, polygon, 0))
        self.assertFalse(inside_permit(8, 8, polygon, 0))
        self.assertTrue(inside_permit(4, 8, polygon, 0))

    def test_header_ranges(self):
        cases = [("REC_T012, to REC_T018", f"REC_T{i:03d}", True) for i in range(12, 19)] + [
            ("REC_T012, to REC_T018", "REC_T011", False),
            ("REC_T012, to REC_T018", "REC_T019", False),
            ("REC_T012, to REC_T018", "INFL_T014", False),
            ("REC_T012 to REC_T018", "REC_T014", True),
            ("REC_T012–REC_T018", "REC_T014", True),
            ("REC_T012-REC_T018", "REC_T014", True),
            ("REC_T018 TO REC_T012", "REC_T014", True),
            ("REC_T012; REC_T014 / REC_T018", "REC_T014", True),
            ("REC_T012, REC_T018", "REC_T014", False),
            ("REC_T012 to INFL_T018", "REC_T014", False),
            ("REC_T012 to REC_T018; REC_T030 to REC_T032", "REC_T031", True),
            ("", "REC_T014", True),
        ]
        for line, traverse, included in cases:
            with self.subTest(line=line, traverse=traverse):
                columns = DEFAULT_SETTINGS["columns"]
                rows = [[], [], [], [], [(f"Line: {line}", False)],
                        [(col["label"], False) for col in columns],
                        [(traverse if col["key"] == "Traverse_Num" else
                          "SOF" if col["key"] == "SampleType" else None, False) for col in columns]]
                result = validate_workbooks([
                    ("10122026_Field Data Capture Sheet_PR3419_MV.xlsx", [("Field", rows)])])[0]
                warnings = [i["message"] for i in result["file_issues"] if i["rule"] == R_FILE_VS_DATA]
                self.assertEqual(warnings, [] if included else [
                    f"Traverse {traverse} is in the data but not in the sheet header line (“{line}”)"])


if __name__ == "__main__":
    unittest.main()
