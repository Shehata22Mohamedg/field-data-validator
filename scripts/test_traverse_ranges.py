"""Regression tests for the desktop validator's inclusive header ranges."""
import unittest
from scripts.field_data_validation import DEFAULT_SETTINGS, R_FILE_VS_DATA, validate_workbooks


class TraverseRangeTests(unittest.TestCase):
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
