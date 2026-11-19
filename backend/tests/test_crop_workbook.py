"""Regression checks for the manual-cleaning single-sheet workbook."""
from io import BytesIO
from pathlib import Path
import unittest

import openpyxl
from app.services.master_import import read_workbook


def workbook_bytes(rows):
    workbook = openpyxl.Workbook()
    workbook.active.title = "FPO Crop Records"
    for row in rows:
        workbook.active.append(row)
    stream = BytesIO()
    workbook.save(stream)
    return stream.getvalue()


class CropWorkbookTests(unittest.TestCase):
    headers = ["FPO ID", "Detail Row ID", "FPO Name", "District", "Crop", "Registeration Date",
               "Available Quantity for sale purpose", "Available Quantity (original)", "Produce Quantity",
               "Produce Quantity (kg)", "Name of Work", "Crop data status"]

    def test_parent_grouping_quantities_and_evidence(self):
        masters, details, _ = read_workbook(workbook_bytes([
            self.headers,
            ["FPO-001", "ROW-1", "Farmers", "Balod", "Paddy", "17/05/2022", 100, "1 quintal", 0, 0, "Trading", "Original"],
            ["FPO-001", "ROW-2", "Farmers", "Balod", "Maize", "17/05/2022", 0, 0, None, None, "Processing", "Derived from product"],
        ]))
        self.assertEqual(len(masters), 1)
        self.assertEqual(len(details), 2)
        self.assertEqual(masters[0]["Registration Date"], "17/05/2022")
        self.assertEqual(masters[0]["Name of Work"], "Trading; Processing")
        self.assertEqual(details[0]["Available Quantity (kg)"], 100)
        self.assertEqual(details[0]["Available Quantity (original)"], "1 quintal")
        self.assertEqual(details[0]["Produce Quantity (original)"], 0)
        self.assertEqual(details[1]["Available Quantity (kg)"], 0)
        self.assertEqual(details[1]["Crop Review"], "Derived from product")

    def test_duplicate_detail_ids_rejected(self):
        with self.assertRaisesRegex(ValueError, "duplicate"):
            read_workbook(workbook_bytes([self.headers,
                ["FPO-001", "ROW-1", "Farmers", "Balod", "Paddy"],
                ["FPO-001", "ROW-1", "Farmers", "Balod", "Maize"]]))

    def test_conflicting_parent_identity_rejected(self):
        with self.assertRaisesRegex(ValueError, "conflicting FPO Name"):
            read_workbook(workbook_bytes([self.headers,
                ["FPO-001", "ROW-1", "Farmers", "Balod", "Paddy"],
                ["FPO-001", "ROW-2", "Other Farmers", "Balod", "Maize"]]))


if __name__ == "__main__":
    unittest.main()
