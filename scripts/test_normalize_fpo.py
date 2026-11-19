"""Run with python -m unittest scripts.test_normalize_fpo -v."""
import tempfile
import unittest
from pathlib import Path
import openpyxl
from scripts.normalize_fpo import normalize, validate, quantity, numeric


class NormalizationTests(unittest.TestCase):
    def test_real_workbook(self):
        tables = normalize("DOC-20261110-WA0065.xlsx")
        self.assertTrue(validate(tables))
        self.assertEqual(len(tables["fpos"]), 229)
        self.assertEqual(len(tables["source_rows"]), 595)
        self.assertEqual(tables["source_rows"].loc[tables["source_rows"].fpo_id.isna(), "source_row"].tolist(), [85, 86, 87, 88, 524])
        first = tables["fpos"].iloc[0].fpo_id
        self.assertGreater(len(tables["fpo_crops"].query("fpo_id == @first")), 1)
        broken = {**tables, "blocks": tables["blocks"].copy()}
        broken["blocks"].loc[0, "district_id"] = "orphan"
        with self.assertRaises(ValueError):
            validate(broken)

    def test_same_names_and_merged_children(self):
        source = openpyxl.load_workbook("DOC-20261110-WA0065.xlsx")
        headers = [c.value for c in source.active[1]]
        cols = {str(c).strip(): i + 1 for i, c in enumerate(headers)}
        w = openpyxl.Workbook()
        s = w.active
        s.title = "All Districts"
        s.append(headers)
        for row, district, block in [(2, "A", "Shared"), (4, "B", "Shared"), (5, "A", "Other")]:
            for name, value in {"District": district, "Block": block, "FPO Name": "Same FPO", "Crop": "Paddy", "Produce Quantity": "5 kg"}.items():
                s.cell(row, cols[name], value)
        s.merge_cells(start_row=2, end_row=3, start_column=5, end_column=5)
        s.cell(3, cols["Crop"], "Maize")
        s.cell(6, cols["Crop"], "Unowned")
        with tempfile.TemporaryDirectory() as directory:
            p = Path(directory) / "fixture.xlsx"
            w.save(p)
            t = normalize(p)
        self.assertEqual(len(t["fpos"]), 3)
        self.assertEqual(len(t["blocks"]), 3)
        self.assertEqual(len(t["fpo_crops"]), 4)
        self.assertEqual(len(t["production_records"]), 3)
        self.assertEqual(t["source_rows"].fpo_id.isna().sum(), 1)

    def test_conservative_parsers(self):
        self.assertEqual(quantity("3 Qntl."), (3.0, "quintal"))
        self.assertEqual(quantity("300 KG - ARHAR DAL"), (None, None))
        self.assertEqual(quantity(0), (0.0, None))
        self.assertIsNone(numeric("20-835935"))
        self.assertIsNone(numeric("1,2"))


if __name__ == "__main__":
    unittest.main()
