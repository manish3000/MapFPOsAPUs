"""Run: python -m unittest scripts.test_weights scripts.test_normalize_fpo -v"""
import unittest
from backend.app.utils.weights import parse_weight, weight_columns
from scripts.normalize_fpo import normalize, validate


class WeightTests(unittest.TestCase):
    def test_conversions(self):
        for raw, expected in [("500 KG", 500), ("5 Quintal", 500), ("2 MT", 2000), ("1000kg", 1000), ("500 Gram", .5), (".35 Qnt", 35), ("3 Qntl.", 300), ("10 Tonn", 10000), ("0 KG", 0), ("1,200 kg", 1200), ("1 Metric Ton", 1000)]:
            with self.subTest(raw=raw):
                self.assertEqual(parse_weight(raw)["kg"], expected)
        self.assertEqual(parse_weight(5, "quintal")["kg"], 500)
        self.assertEqual(parse_weight("1000 g", "gram")["kg"], 1)

    def test_ambiguous_values_never_convert(self):
        for raw in [500, 0, "4-5 Quintal", "oil 500 ltr", "500 Litre", "2 short tons", "3 MT/season", "NILL", "300 KG - ARHAR DAL", "1.5Qtl(Raw Turmaric,1qtl,Coriander 0.50Qtl)", "NaN", "Infinity", "-5 KG", "1,2 KG", "500 tan", "50Q."]:
            with self.subTest(raw=raw):
                self.assertIsNone(parse_weight(raw)["kg"])
        self.assertEqual(parse_weight("5 KG", "MT")["status"], "unit_conflict")
        self.assertEqual(parse_weight("500")["status"], "missing_unit")
        self.assertEqual(parse_weight(None)["status"], "missing")

    def test_idempotence_and_raw_preservation(self):
        values = {"produce_quantity": "5 Quintal", "produce_quantity_kg": 500}
        first = weight_columns(values)
        second = weight_columns({**values, **first})
        self.assertEqual(first, second)
        self.assertEqual(first["produce_quantity_kg"], 500)
        self.assertEqual(first["weight_audit"]["produce_quantity"]["raw_value"], "5 Quintal")

    def test_orm_derivation_and_entry_validation(self):
        from types import SimpleNamespace
        from backend.app.utils.weights import weight_columns_for_model
        target = SimpleNamespace(produce_quantity="5", produce_quantity_unit="Quintal")
        weight_columns_for_model(None, None, target)
        self.assertEqual(target.produce_quantity_kg, 500)
        weight_columns_for_model(None, None, target)
        self.assertEqual(target.produce_quantity_kg, 500)
        self.assertEqual(target.produce_quantity, "5")
        # Exercise the actual Pydantic request schema without requiring PostGIS.
        import ast, sys
        from pathlib import Path
        from pydantic import BaseModel, model_validator, ValidationError, Field
        sys.path.insert(0, str(Path("backend").resolve()))
        module = ast.parse(Path("backend/app/routers/rbac.py").read_text(encoding="utf-8"))
        definition = next(node for node in module.body if isinstance(node, ast.ClassDef) and node.name == "EntryInput")
        namespace = {"BaseModel": BaseModel, "model_validator": model_validator, "Field": Field}
        exec(compile(ast.Module(body=[definition], type_ignores=[]), "EntryInput", "exec"), namespace)
        schema = namespace["EntryInput"]
        request = schema(field="produce_quantity", value=5, unit="Quintal")
        self.assertEqual(request.value_kg, 500)
        self.assertEqual(request.weight_audit["raw_unit"], "Quintal")
        with self.assertRaises(ValidationError):
            schema(field="produce_quantity", value=5)
        self.assertIsNone(schema(field="members", value=5).value_kg)

    def test_workbook_relationships_and_coverage(self):
        tables = normalize("DOC-20261110-WA0065.xlsx")
        self.assertTrue(validate(tables))
        self.assertEqual(len(tables["fpos"]), 229)
        self.assertEqual(len(tables["production_records"]), 384)
        self.assertEqual(len(tables["source_rows"]), 595)
        report = tables["weight_conversion_report"]
        self.assertEqual(len(report), 1190)
        self.assertFalse(report.duplicated(["source_row", "field"]).any())
        self.assertTrue(report.loc[report.status != "converted", "kg"].isna().all())
        observations = tables["production_records"]
        for field in ("produce_quantity", "sale_quantity"):
            self.assertTrue(observations.loc[observations[field + "_status"] != "converted", field + "_kg"].isna().all())


if __name__ == "__main__":
    unittest.main()
