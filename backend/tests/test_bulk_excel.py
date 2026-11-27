"""Isolated bulk workflow tests. No connection to the deployed database is used."""
import asyncio
from io import BytesIO
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

os.environ["DATABASE_URL"] = "sqlite+aiosqlite:///:memory:"
os.environ.setdefault("SECRET_KEY", "isolated-bulk-test-signing-key-123456789")
os.environ.setdefault("SUPER_ADMIN_PASSWORD", "isolated-test-password-123")

import httpx
import openpyxl
from fastapi import FastAPI
from sqlalchemy import String, delete, event, func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.database import Base, get_db, configure_sqlite_transactions
from app.core.deps import require_admin
from app.models.fpo import FPO
from app.models.apu import APU
from app.models.crop_detail import CropProductDetail, MasterImport
from app.models.user import User
from app.routers.master import router
from app.services.bulk_approval import approval_token, verify_approval
from app.services.workbook_schema import MASTER_FIELDS, DETAIL_FIELDS
from app.services.workbook_validation import validate_crop_rows, yes_no, active_status

HEADERS = ["FPO ID", "Detail Row ID", "FPO Name", "District", "Registration No. (CIN No.)", "Crop", "No. of Members", "Processing Facility (Y/N)", "Status", "Available Quantity (kg)"]


def workbook(rows, headers=HEADERS):
    book = openpyxl.Workbook()
    book.active.title = "FPO Crop Records"
    book.active.append(headers)
    for row in rows:
        book.active.append(row)
    stream = BytesIO(); book.save(stream)
    return stream.getvalue()


def workbook_with_evidence():
    book = openpyxl.Workbook()
    master = book.active; master.title = "FPO Master"
    master.append(["FPO ID", "FPO Name", "District"])
    master.append(["F2", "New Farmers", "Balod"])
    details = book.create_sheet("Crop Product Details")
    details.append(["FPO ID", "Detail Row ID", "Crop"])
    details.append(["F2", "R2", "Rice"])
    audit = book.create_sheet("Audit Log")
    audit.append(["Status", "Message"])
    audit.append(["INFO", "Fixture source evidence"])
    stream = BytesIO(); book.save(stream)
    return stream.getvalue()


class ValidationTests(unittest.TestCase):
    def validate(self, rows, headers=HEADERS):
        return validate_crop_rows([headers, *rows], MASTER_FIELDS, DETAIL_FIELDS)

    def test_standardization_preserves_missing_and_zero(self):
        for value in (None, "", "N/A", "Not Avilable", "Data Note available"):
            self.assertIsNone(yes_no(value))
        self.assertEqual(yes_no(False), "No")
        self.assertEqual(yes_no(" YES (village unit)"), "Yes")
        self.assertEqual(active_status("IN-ACTIVE"), "Inactive")
        with self.assertRaises(ValueError): yes_no("3rd Party Packing")
        _, report = self.validate([["F1", "R1", "Farmers", "Raipur", "CIN1", "Paddy", 0, "N/A", "ACTIVE", 0]])
        self.assertEqual(report["accepted_rows"], 1)
        row = report["preview"][0]["data"]
        self.assertEqual(row["Available Quantity (kg)"], 0)
        self.assertIsNone(row["Processing Facility (Y/N)"])
        self.assertEqual(row["Status"], "Active")

    def test_quantities_and_rejected_rows(self):
        _, report = self.validate([
            ["F1", "R1", "Farmers", "Raipur", "CIN1", "Paddy", 10, "Yes", "Active", "2 tonne"],
            ["F1", "R2", "Farmers", "Raipur", "CIN1", "Maize", 10, "Yes", "Active", "-1 kg"],
            ["F2", "R3", "", "Raipur", "CIN2", "Wheat", "many", "perhaps", "invalid", "3 bags"],
        ])
        self.assertEqual(report["accepted_rows"], 1)
        self.assertEqual(report["preview"][0]["data"]["Available Quantity (kg)"], 2000)
        self.assertEqual(len(report["rejected_rows"]), 2)
        self.assertGreaterEqual(len(report["rejected_rows"][1]["errors"]), 4)
        self.assertEqual(report["rejected_rows"][0]["data"]["Available Quantity (kg)"], "-1 kg")

    def test_duplicate_details_and_conflicting_parent_rejected(self):
        rows = [["F1", "R1", "Farmers", "Raipur", "CIN1", "Paddy", 10, "Yes", "Active", 5]]
        _, report = self.validate(rows * 2)
        self.assertEqual(report["accepted_rows"], 0)
        self.assertEqual(len(report["rejected_rows"]), 2)
        rows.append(["F1", "R2", "Other Farmers", "Raipur", "CIN1", "Maize", 10, "Yes", "Active", 5])
        _, report = self.validate(rows)
        self.assertEqual(report["accepted_rows"], 0)

    def test_multiple_crops_and_aliases(self):
        rows = [["F1", "R1", "Farmers", "Raipur", "CIN1", "Paddy", 10, "Yes", "Active", 5], ["F1", "R2", "Farmers", "Raipur", "CIN1", "Maize", 10, "Yes", "Active", 7]]
        _, report = self.validate(rows, ["external_fpo_id", "detail_row_id", "fpo_name", "district", "registration_number", "crop", "members", "has_processing_facility", "company_status", "available_quantity_kg"])
        self.assertEqual(report["accepted_rows"], 2)
        self.assertEqual([r["data"]["Crop"] for r in report["preview"]], ["Paddy", "Maize"])

    def test_approval_is_bound_to_admin_file_plan_and_expiry(self):
        token = approval_token(b"file", "admin", {"changes": [1], "dry_run": True})
        verify_approval(token, b"file", "admin", {"changes": [1], "dry_run": False})
        for content, actor, summary in ((b"other", "admin", None), (b"file", "other", None), (b"file", "admin", {"changes": [2]})):
            with self.assertRaises(Exception): verify_approval(token, content, actor, summary)
        with patch("app.services.bulk_approval.time.time", return_value=10**12):
            with self.assertRaises(Exception): verify_approval(token, b"file", "admin")


class TransactionTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.engine = create_async_engine("sqlite+aiosqlite:///:memory:")
        configure_sqlite_transactions(self.engine)
        # Spatial computation is unrelated to import transactions; use ordinary
        # nullable locations only in this isolated SQLite schema.
        from sqlalchemy import MetaData
        schema = MetaData()
        for table in Base.metadata.sorted_tables:
            table.to_metadata(schema)
        for name in ("fpos", "apus"):
            column = schema.tables[name].c.location
            column.type = String(); column.computed = None; column.server_default = None; column.server_onupdate = None
        @event.listens_for(self.engine.sync_engine, "connect")
        def functions(connection, _):
            connection.create_function("pg_advisory_xact_lock", 1, lambda value: 0)
            connection.create_function("ST_AsEWKB", 1, lambda value: value)
            connection.create_function("AsEWKB", 1, lambda value: value)
        async with self.engine.begin() as connection:
            await connection.run_sync(schema.create_all)
        self.db = async_sessionmaker(self.engine, expire_on_commit=False)()
        self.db.add(FPO(id="existing", fpo_name="Farmers", district="Raipur", registration_number="CIN1", members=99, has_processing_facility="Yes", crop_details=[]))
        await self.db.commit()
        app = FastAPI(); app.include_router(router, prefix="/api/master")
        from app.routers.bulk import router as bulk_router
        app.include_router(bulk_router, prefix="/api/bulk")
        async def session(): yield self.db
        app.dependency_overrides[get_db] = session
        app.dependency_overrides[require_admin] = lambda: User(id="admin", username="admin", role="admin", account_status="approved")
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=app, raise_app_exceptions=False), base_url="http://test")
        self.backup_dir = tempfile.TemporaryDirectory(prefix="bulk-tests-")
        self.backup_patch = patch.dict(os.environ, {"MASTER_BACKUP_DIR": self.backup_dir.name})
        self.backup_patch.start()

    async def asyncTearDown(self):
        await self.client.aclose(); await self.db.close(); await self.engine.dispose()
        self.backup_patch.stop(); self.backup_dir.cleanup()

    async def post(self, content, query="dry_run=true"):
        return await self.client.post("/api/master/import?" + query, files={"file": ("reference.xlsx", content)})

    async def test_preview_approval_upsert_children_no_blank_loss_and_repeat(self):
        content = workbook([
            ["F1", "R1", "Farmers", "Raipur", "CIN1", "Paddy", 0, "N/A", "Active", 10],
            ["F1", "R2", "Farmers", "Raipur", "CIN1", "Maize", 0, "N/A", "Active", 20],
            ["F2", "R3", "New Farmers", "Balod", "CIN2", "Rice", 5, "No", "Inactive", 30],
            ["F3", "BAD", "Rejected", "Balod", "CIN3", "Rice", 5, "Maybe", "Active", 30],
        ])
        preview = await self.post(content)
        self.assertEqual(preview.status_code, 200, preview.text[:1000])
        plan = preview.json()
        self.assertEqual(plan["fpos"]["inserted"], 1)
        self.assertEqual(plan["fpos"]["updated"], 1)
        self.assertEqual(plan["validation"]["accepted_rows"], 3)
        self.assertEqual((await self.db.execute(select(func.count(FPO.id)))).scalar(), 1)
        self.assertEqual((await self.db.execute(select(func.count(CropProductDetail.detail_row_id)))).scalar(), 0)
        self.assertEqual((await self.post(content, "dry_run=false")).status_code, 403)
        self.assertEqual((await self.post(content, "dry_run=false&approved=true")).status_code, 409)
        token = plan["approval_token"]
        result = await self.post(content, "dry_run=false&approved=true&preview_token=" + token)
        self.assertEqual(result.status_code, 200, result.text[:1000])
        await self.db.refresh(await self.db.get(FPO, "existing"))
        existing = await self.db.get(FPO, "existing")
        self.assertEqual(existing.members, 0)
        self.assertEqual(existing.has_processing_facility, "Yes")
        self.assertEqual(existing.id, "existing")
        self.assertEqual((await self.db.execute(select(func.count(FPO.id)))).scalar(), 2)
        self.assertEqual((await self.db.execute(select(func.count(CropProductDetail.detail_row_id)))).scalar(), 3)
        repeated = await self.post(content)
        self.assertFalse(repeated.json().get("already_imported", False))
        self.assertEqual(repeated.json()["fpos"]["unchanged"], 2)
        self.assertTrue(repeated.json()["post_import_verification"]["passed"])

    async def test_same_workbook_can_seed_database_after_registry_reset(self):
        content = workbook_with_evidence()
        preview = await self.post(content)
        token = preview.json()["approval_token"]
        imported = await self.post(content, "dry_run=false&approved=true&preview_token=" + token)
        self.assertEqual(imported.status_code, 200, imported.text[:1000])
        await self.db.execute(delete(CropProductDetail))
        await self.db.execute(delete(FPO))
        await self.db.commit()

        reset_preview = await self.post(content)
        self.assertEqual(reset_preview.status_code, 200, reset_preview.text[:1000])
        self.assertEqual(reset_preview.json()["fpos"]["inserted"], 1)
        self.assertEqual(reset_preview.json()["details"]["inserted"], 1)
        self.assertTrue(reset_preview.json()["post_import_verification"]["passed"])

    async def test_changed_database_requires_new_preview(self):
        content = workbook([["F1", "R1", "Farmers", "Raipur", "CIN1", "Paddy", 10, "Yes", "Active", 5]])
        plan = (await self.post(content)).json()
        existing = await self.db.get(FPO, "existing"); existing.members = 123
        await self.db.commit()
        result = await self.post(content, "dry_run=false&approved=true&preview_token=" + plan["approval_token"])
        self.assertEqual(result.status_code, 409, result.text[:1000])
        self.assertEqual((await self.db.execute(select(func.count(CropProductDetail.detail_row_id)))).scalar(), 0)
        self.assertEqual((await self.db.get(FPO, "existing")).members, 123)

    async def test_failure_rolls_back_all_rows(self):
        content = workbook([["F2", "R2", "New Farmers", "Balod", "CIN2", "Rice", 5, "Yes", "Active", 8]])
        plan = (await self.post(content)).json()
        with patch.object(self.db, "commit", side_effect=RuntimeError("simulated storage failure")):
            result = await self.post(content, "dry_run=false&approved=true&preview_token=" + plan["approval_token"])
        self.assertEqual(result.status_code, 500)
        self.assertEqual((await self.db.execute(select(func.count(FPO.id)))).scalar(), 1)
        self.assertEqual((await self.db.execute(select(func.count(MasterImport.checksum)))).scalar(), 0)

    async def test_apu_preview_approval_and_workbook_snapshot_updates(self):
        self.db.add(APU(id="apu1", apu_name="Mill", district="Raipur", state="Chhattisgarh", phone="9999999999", latitude=21.2, longitude=81.6))
        await self.db.commit()
        content = b'apu_name,district,phone,processing_capacity,processing_capacity_unit,source_data,major_crops\nMill,Raipur,N/A,1.25,tonne,"{""Raw Material (MoU)"": ""Rice"", ""Annual Production Quantity"": ""12.75""}",Finished snack\nNew Mill,Balod,,10,kg,,\n'
        async def post(data): return await self.client.post("/api/bulk/apus", data=data, files={"file": ("apus.csv", content)})
        preview = await post({"mode": "insert", "dry_run": "true"})
        self.assertEqual(preview.status_code, 200, preview.text[:1000])
        plan = preview.json()
        self.assertEqual((await self.db.execute(select(func.count(APU.id)))).scalar(), 1)
        denied = await post({"mode": "insert"})
        self.assertEqual(denied.status_code, 403)
        applied = await post({"mode": "insert", "approved": "true", "preview_token": plan["approval_token"]})
        self.assertEqual(applied.status_code, 200, applied.text[:1000])
        apu = await self.db.get(APU, "apu1")
        # A blank marker in a supplied workbook column is the latest value and
        # clears the old phone; omitted columns (such as coordinates here) stay intact.
        self.assertIsNone(apu.phone)
        self.assertEqual(apu.latitude, 21.2)
        self.assertEqual(float(apu.processing_capacity_kg), 1250)
        self.assertEqual(apu.major_crops, "Rice")
        self.assertEqual(apu.source_data["Annual Production Quantity"], "12.75")
        self.assertEqual((await self.db.execute(select(func.count(APU.id)))).scalar(), 2)

    async def test_child_updates_keep_blank_values_and_district_identity(self):
        initial = workbook([["F1", "R1", "Farmers", "Raipur", "CIN1", "Paddy", 10, "Yes", "Active", 15]])
        plan = (await self.post(initial)).json()
        result = await self.post(initial, "dry_run=false&approved=true&preview_token=" + plan["approval_token"])
        self.assertEqual(result.status_code, 200, result.text[:1000])
        changed = workbook([
            ["F1", "R1", "Farmers", "Raipur", "CIN1", "N/A", "N/A", "N/A", "N/A", "N/A"],
            ["F2", "R2", "Farmers", "Balod", "CIN1", "Rice", 12, "No", "Active", 25],
        ])
        plan = (await self.post(changed)).json()
        result = await self.post(changed, "dry_run=false&approved=true&preview_token=" + plan["approval_token"])
        self.assertEqual(result.status_code, 200, result.text[:1000])
        child = await self.db.get(CropProductDetail, "R1")
        self.assertEqual(child.crop, "Paddy")
        self.assertEqual(child.available_quantity_kg, 15)
        self.assertEqual((await self.db.get(FPO, "existing")).members, 10)
        self.assertEqual((await self.db.execute(select(func.count(FPO.id)))).scalar(), 2)

    async def test_child_id_conflict_does_not_create_empty_parent(self):
        self.db.add(CropProductDetail(detail_row_id="owned", fpo_id="existing", crop="Paddy"))
        await self.db.commit()
        content = workbook([
            ["F2", "owned", "Other Farmers", "Balod", "CIN2", "Rice", 5, "Yes", "Active", 8],
            ["F3", "fresh", "Valid Farmers", "Balod", "CIN3", "Rice", 5, "Yes", "Active", 8],
        ])
        preview = await self.post(content)
        self.assertEqual(preview.status_code, 200, preview.text[:1000])
        plan = preview.json()
        self.assertEqual(plan["validation"]["accepted_rows"], 1)
        self.assertEqual(plan["fpos"]["inserted"], 1)
        result = await self.post(content, "dry_run=false&approved=true&preview_token=" + plan["approval_token"])
        self.assertEqual(result.status_code, 200, result.text[:1000])
        self.assertIsNone(await self.db.get(FPO, "F2"))
        self.assertEqual((await self.db.get(CropProductDetail, "owned")).fpo_id, "existing")

    async def test_reference_workbook_preview(self):
        location = os.environ.get("BULK_REFERENCE_WORKBOOK")
        if not location:
            self.skipTest("Set BULK_REFERENCE_WORKBOOK to validate the supplied workbook")
        result = await self.post(Path(location).read_bytes())
        self.assertEqual(result.status_code, 200, result.text[:2000])
        report = result.json()["validation"]
        self.assertEqual(report["total_rows"], report["accepted_rows"] + len(report["rejected_rows"]))
        self.assertEqual(report["total_rows"], 594)
        self.assertGreater(report["accepted_rows"], 0)
        self.assertEqual((await self.db.execute(select(func.count(FPO.id)))).scalar(), 1)
        print(f"Reference preview: {report['accepted_rows']} accepted, {len(report['rejected_rows'])} rejected, {len(report['warnings'])} warning rows; no records committed.")

    async def test_legacy_fpo_preview_commit_and_duplicate(self):
        content = b"fpo_name,district,registration_number,crop_name,produce_quantity\nFarmers,Raipur,CIN1,Paddy,2 tonne\n"
        async def post(data): return await self.client.post("/api/bulk/fpos", data=data, files={"file": ("fpos.csv", content)})
        preview = await post({"mode": "update", "dry_run": "true"})
        self.assertEqual(preview.status_code, 200, preview.text[:1000])
        self.assertEqual((await self.db.execute(select(func.count(CropProductDetail.detail_row_id)))).scalar(), 0)
        result = await post({"mode": "update", "approved": "true", "preview_token": preview.json()["approval_token"]})
        self.assertEqual(result.status_code, 200, result.text[:1000])
        self.assertEqual((await self.db.execute(select(func.count(FPO.id)))).scalar(), 1)
        self.assertEqual((await self.db.execute(select(func.count(CropProductDetail.detail_row_id)))).scalar(), 1)
        child = (await self.db.execute(select(CropProductDetail))).scalar_one()
        self.assertEqual(child.produce_quantity_kg, 2000)


if __name__ == "__main__": unittest.main()
