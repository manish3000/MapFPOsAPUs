"""PostgreSQL integration checks, isolated by an outer rollback transaction.

Run: MASTER_TEST_WORKBOOK=/path/to/master.xlsx python -m tests.test_master_integration
The tests never commit into the live database or change existing accounts.
"""
import asyncio
from decimal import Decimal
import json
import os
from pathlib import Path
import uuid

import httpx
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.database import engine, get_db
from app.core.master_migration import migrate
from app.core.deps import require_admin, require_org_user, get_optional_user
from app.models.fpo import FPO
from app.models.user import User
from app.models.crop_detail import CropProductDetail, DataQualityIssue
from app.schemas.crop_detail import confirmed_quantity
from app.services.master_import import import_master, read_workbook, DETAIL_FIELDS
from app.services.fpo_identity import canonical_fpo_id
from main import app


async def run():
    content = Path(os.environ["MASTER_TEST_WORKBOOK"]).read_bytes()
    # Distinct checksum lets the suite exercise upserts after a real import too.
    # ZIP readers support trailing comments; workbook cells remain identical.
    content += ("\nintegration-" + str(uuid.uuid4())).encode()
    checks = []
    async with engine.connect() as connection:
        transaction = await connection.begin()
        before = {}
        for table in ("fpos", "apus", "admin_users"):
            before[table] = (await connection.execute(text(f"SELECT id FROM {table}"))).scalars().all()
        before_accounts = list((await connection.execute(text("SELECT id, organization_id, hashed_password, account_status FROM admin_users ORDER BY id"))).all())
        try:
            await migrate(connection)
            db = AsyncSession(bind=connection, expire_on_commit=False, join_transaction_mode="create_savepoint")
            async def session():
                yield db
            admin = User(id="integration-admin", username="integration-admin", role="admin", account_status="approved")
            app.dependency_overrides[get_db] = session
            app.dependency_overrides[require_admin] = lambda: admin
            app.dependency_overrides[get_optional_user] = lambda: admin
            summary = await import_master(db, content, "integration-master.xlsx", admin.username)
            assert summary["source_fpos"] == 277 and summary["source_details"] == 642
            assert summary["details"]["skipped"] == 0
            assert summary["pending_identity_matches"] == 2
            expected_master_count = summary["unique_fpos"]
            assert expected_master_count == 276
            masters = (await db.execute(select(FPO).where(FPO.external_fpo_id.is_not(None)))).scalars().all()
            assert len(masters) == 277
            details = (await db.execute(select(CropProductDetail))).scalars().all()
            assert len(details) == 642 and len({d.detail_row_id for d in details}) == 642
            assert all(d.fpo_id in {f.id for f in masters} for d in details)
            source_masters, source_details, _ = read_workbook(content)
            source_by_id = {row["FPO ID"]: row for row in source_masters}
            assert all(fpo.master_data == source_by_id[fpo.external_fpo_id] for fpo in masters)
            details_by_id = {detail.detail_row_id: detail for detail in details}
            parent_by_external = {fpo.external_fpo_id: await canonical_fpo_id(db, fpo.id) for fpo in masters}
            for raw in source_details:
                detail = details_by_id[raw["Detail Row ID"]]
                assert detail.fpo_id == parent_by_external[raw["FPO ID"]]
                assert detail.source_data == raw
                for heading, field in DETAIL_FIELDS.items():
                    actual, expected = getattr(detail, field), raw.get(heading)
                    if field.endswith("_status") and expected is None: expected = "Missing"
                    if field.endswith("_kg") and expected is not None: expected = Decimal(str(expected))
                    assert actual == expected, f"Excel mismatch: {raw['Detail Row ID']} / {heading}"
            for table in before:
                ids = set((await db.execute(text(f"SELECT id FROM {table}"))).scalars().all())
                assert set(before[table]).issubset(ids), f"Existing {table} IDs changed"
            assert list((await db.execute(text("SELECT id, organization_id, hashed_password, account_status FROM admin_users ORDER BY id"))).all()) == before_accounts
            checks.append("277 master identities / 642 unique child rows / existing IDs, accounts and APUs preserved")
            repeated = await import_master(db, content, "same-file.xlsx", admin.username)
            assert not repeated.get("already_imported") and repeated["details"]["inserted"] == 0
            assert repeated["post_import_verification"]["passed"]
            checks.append("Repeat import rechecks current records and verifies every crop relationship")
            await db.commit()  # releases only the savepoint, outer transaction remains
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
                bad_file = await client.post("/api/master/import?dry_run=true", files={"file": ("invalid.xlsx", b"invalid workbook")})
                assert bad_file.status_code == 422
                preview = await client.post("/api/master/import?dry_run=true", files={"file": ("preview.xlsx", content + b" preview")})
                assert preview.status_code == 200 and preview.json()["dry_run"] is True, preview.text[:500]
                assert preview.json()["details"]["inserted"] == 0
                evidence = await client.get("/api/master/evidence?sheet=Audit%20Log")
                assert evidence.status_code == 200 and evidence.json()["items"]
                applied_again = await client.post("/api/master/import?dry_run=false", files={"file": ("repeat.xlsx", content)})
                assert applied_again.status_code == 200 and not applied_again.json().get("already_imported"), applied_again.text[:500]
                assert applied_again.json()["post_import_verification"]["passed"]
                snapshot = Path(applied_again.json()["backup"])
                assert snapshot.is_file() and len(json.loads(snapshot.read_text())["tables"]["apus"]) == 113
                snapshot.unlink()  # Remove only the unique snapshot created by this rollback test.
                checks.append("Invalid workbooks rejected; transactional import preview and audit provenance accessible")
                listed = await client.get("/api/fpos?page_size=500")
                assert listed.status_code == 200, listed.text[:1000]
                assert len({r["id"] for r in listed.json()["items"]}) == len(listed.json()["items"])
                populated = next(f for f in masters if f.crop_details and f.is_active)
                response = await client.get(f"/api/fpos/{populated.id}")
                assert response.status_code == 200 and response.json()["crop_details"], response.text[:1500]
                payload = {"fpo_name": "Integration test organization", "district": "Raipur", "crop_details": [
                    {"detail_row_id": "test-" + str(uuid.uuid4()), "crop": "Paddy", "available_quantity_kg": 2000, "produce_quantity_kg": 3000},
                    {"detail_row_id": "test-" + str(uuid.uuid4()), "crop": "Maize", "available_quantity_kg": 1000, "produce_quantity_kg": 1500}]}
                created = await client.post("/api/fpos", json=payload)
                assert created.status_code == 201, created.text[:1500]
                record = created.json(); identifier = record["id"]
                await client.put(f"/api/fpos/{identifier}", json={"members": 10, "women_members": 4})
                invalid_membership = await client.put(f"/api/fpos/{identifier}", json={"members": 3})
                assert invalid_membership.status_code == 422
                empty_name = await client.put(f"/api/fpos/{identifier}", json={"fpo_name": " "})
                assert empty_name.status_code == 422
                assert len(record["crop_details"]) == 2
                second = record["crop_details"][1]
                source_review = await db.get(CropProductDetail, second["detail_row_id"])
                source_review.available_status = "Unit inferred; review"
                await db.flush()
                confirmed_same_value = await client.put(f"/api/fpos/{identifier}", json={"crop_details": [{**second, "available_status": "Confirmed"}]})
                assert confirmed_same_value.status_code == 200
                assert (await db.get(CropProductDetail, second["detail_row_id"])).available_status == "Confirmed"
                original_detail = record["crop_details"][0]
                patch = {**original_detail, "available_quantity_kg": 10_000}
                updated = await client.put(f"/api/fpos/{identifier}", json={"crop_details": [patch]})
                assert updated.status_code == 200, updated.text[:500]
                changed = next(d for d in updated.json()["crop_details"] if d["detail_row_id"] == original_detail["detail_row_id"])
                assert changed["review_status"] == "pending", changed
                assert confirmed_quantity(changed, "available") is None
                collision = await client.put(f"/api/fpos/{populated.id}", json={"crop_details": [patch]})
                assert collision.status_code == 409
                invalid = await client.put(f"/api/fpos/{identifier}", json={"crop_details": [{**patch, "available_quantity_kg": -1}]})
                assert invalid.status_code == 422
                duplicate = await client.put(f"/api/fpos/{identifier}", json={"crop_details": [patch, patch]})
                assert duplicate.status_code == 422
                checks.append("API create, read, update / one-to-many / negative mass / duplicate and cross-FPO detail rejection")
                issues = await client.get("/api/master/quality")
                assert issues.status_code == 200
                pending = [i for i in issues.json()["items"] if i["category"] == "pending_identity"]
                assert len(pending) == 2
                unresolved = await client.patch(f"/api/master/quality/{pending[0]['id']}", json={"status": "resolved", "note": "must not auto-match"})
                assert unresolved.status_code == 422
                alert = next(i for i in issues.json()["items"] if i["category"] == "quantity_change" and i["fpo_id"] == identifier)
                reviewed = await client.patch(f"/api/master/quality/{alert['id']}", json={"status": "resolved", "note": "Integration review"})
                assert reviewed.status_code == 200
                checks.append("Abnormal quantities excluded until admin review; two source identity conflicts stay pending")
                supply = await client.get("/api/analytics/supply")
                assert supply.status_code == 200, supply.text[:1000]
                assert supply.json()["cleaned_master_fpos"] == expected_master_count, supply.text[:500]
                district = await client.get("/api/analytics/supply?district=Balod&crop=Paddy")
                assert district.status_code == 200
                assert all(row["crop"].lower() == "paddy" for row in district.json()["crops"])
                checks.append("Confirmed supply totals, unique master counts and combined district/crop filters")
                org = User(id="integration-fpo", username="integration-fpo", role="fpo_user", organization_id=identifier, organization_type="FPO", verification_status="verified")
                app.dependency_overrides[require_org_user] = lambda: org
                mine = await client.get("/api/my/organization")
                assert mine.status_code == 200 and len(mine.json()["crop_details"]) == 2
                own = await client.put("/api/my/organization", json={"crop_details": [{**patch, "available_quantity_kg": 10001, "review_status": "confirmed"}]})
                assert own.status_code == 200, own.text[:1000]
                assert own.json()["crop_details"][0]["review_status"] == "pending"
                current_row = next(row for row in own.json()["crop_details"] if row["detail_row_id"] == original_detail["detail_row_id"])
                admin_confirmed = await client.put(f"/api/fpos/{identifier}", json={"crop_details": [{**current_row, "review_status": "confirmed"}]})
                assert admin_confirmed.status_code == 200
                assert (await db.get(CropProductDetail, original_detail["detail_row_id"])).review_status == "confirmed"
                app.dependency_overrides[get_optional_user] = lambda: org
                denied = await client.get(f"/api/fpos/{populated.id}")
                assert denied.status_code in (403, 404)
                checks.append("Organization profile round-trip, review cannot be self-approved, and cross-organization access denied")
                quick_missing = await client.post("/api/my/data-entries", json={"field": "available_quantity_for_sale", "value": 1, "unit": "tonne"})
                assert quick_missing.status_code == 422
                quick = await client.post("/api/my/data-entries", json={"field": "available_quantity_for_sale", "detail_row_id": original_detail["detail_row_id"], "value": 20, "unit": "quintal", "justification": "Integration harvest update"})
                assert quick.status_code == 201, quick.text[:500]
                assert quick.json()["value_kg"] == 2000 and quick.json()["status"] == "pending_review"
                decision = await client.patch(f"/api/admin/alerts/{quick.json()['id']}", json={"status": "approved", "note": "Confirmed crop supply"})
                assert decision.status_code == 200
                assert float((await db.get(CropProductDetail, original_detail["detail_row_id"])).available_quantity_kg) == 2000
                old_issue = (await db.execute(select(DataQualityIssue).where(DataQualityIssue.fpo_id == identifier, DataQualityIssue.category == "quantity_change", DataQualityIssue.status == "pending"))).scalars().first()
                assert old_issue is not None
                rejected_old = await client.patch(f"/api/master/quality/{old_issue.id}", json={"status": "rejected", "note": "Superseded by the reviewed crop entry"})
                assert rejected_old.status_code == 200
                assert (await db.get(CropProductDetail, original_detail["detail_row_id"])).review_status == "confirmed"
                checks.append("Crop-scoped data entries convert quintals and update the related child only after review")
                from app.models.rbac import RegistrationRequest
                email = "integration-" + uuid.uuid4().hex + "@example.org"
                registration = await client.post("/api/auth/register", json={"email": email, "password": "Integration-Only-2026!", "organization_name": populated.fpo_name, "organization_type": "FPO", "registration_number": "INTEGRATION", "legal_form": "Registered Company"})
                assert registration.status_code == 201, registration.text[:500]
                applicant = (await db.execute(select(User).where(User.email == email))).scalar_one()
                assert applicant.account_status == "pending"
                blocked = await client.post("/api/auth/login", json={"username": email, "password": "Integration-Only-2026!"})
                assert blocked.status_code == 403
                request = (await db.execute(select(RegistrationRequest).where(RegistrationRequest.user_id == applicant.id))).scalar_one()
                approved = await client.post(f"/api/admin/registrations/{request.id}/approve", json={"organization_id": populated.id, "note": "Integration approval"})
                assert approved.status_code == 200, approved.text[:500]
                assert applicant.account_status == "approved"
                checks.append("New FPO registration cannot sign in before mandatory admin approval")
                apu = await client.post("/api/apus", json={"apu_name": "Integration APU", "district": "Raipur", "major_crops": "Paddy", "procurement_quantity": "1000 KG", "processing_capacity": "1500 KG"})
                assert apu.status_code == 201, apu.text[:500]
                apu_id = apu.json()["id"]
                apu_user = User(id="integration-apu", username="integration-apu", role="apu_user", organization_id=apu_id, organization_type="APU", verification_status="verified")
                app.dependency_overrides[require_org_user] = lambda: apu_user
                apu_update = await client.put("/api/my/organization", json={"procurement_quantity": "5000 KG"})
                assert apu_update.status_code == 200 and apu_update.json()["quantity_warnings"]
                assert apu_update.json()["procurement_quantity"] == "1000 KG"
                from app.models.rbac import DataEntry
                apu_entry = (await db.execute(select(DataEntry).where(DataEntry.organization_id == apu_id))).scalar_one()
                approved_apu = await client.patch(f"/api/admin/alerts/{apu_entry.id}", json={"status": "approved", "note": "Confirmed procurement order"})
                assert approved_apu.status_code == 200
                app.dependency_overrides[get_optional_user] = lambda: admin
                apu_saved = await client.get(f"/api/apus/{apu_id}")
                assert apu_saved.status_code == 200 and apu_saved.json()["procurement_quantity_kg"] == 5000
                matches = await client.get(f"/api/analytics/matching?fpo_id={identifier}&max_distance_km=20000")
                assert matches.status_code == 200 and any(row["id"] == apu_id for row in matches.json()["matches"]), matches.text[:500]
                apu_deleted = await client.delete(f"/api/apus/{apu_id}")
                assert apu_deleted.status_code == 204
                checks.append("APU CRUD, previous-value warnings, review application and FPO/APU matching preserved")
                app.dependency_overrides[get_optional_user] = lambda: admin
                removed = await client.delete(f"/api/fpos/{identifier}")
                assert removed.status_code == 204
                missing = await client.get(f"/api/fpos/{identifier}")
                assert missing.status_code == 404
                assert await db.get(FPO, identifier) is not None
                checks.append("Soft deletion preserves FPO and child rows")
            await db.close()
        finally:
            app.dependency_overrides.clear()
            await transaction.rollback()
        for table in before:
            after = (await connection.execute(text(f"SELECT id FROM {table}"))).scalars().all()
            assert set(after) == set(before[table]), "Rollback did not restore database"
    await engine.dispose()
    print(json.dumps({"passed": len(checks), "checks": checks, "database_changes": "rolled back"}, indent=2))


if __name__ == "__main__":
    asyncio.run(run())
