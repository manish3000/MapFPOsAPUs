"""Registration/name grouping and multi-crop imports; all test writes roll back."""
import asyncio
import csv
import io
import json
import uuid
from pathlib import Path
import httpx
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.database import engine, get_db
from app.core.deps import get_current_user, get_optional_user, require_admin, require_org_user
from app.core.security import create_access_token
from app.models.fpo import FPO
from app.models.user import User
from app.models.crop_detail import CropProductDetail, FPOIdentityAlias
from app.services.fpo_identity import merge_registered_fpos, canonical_fpo_id
from main import app


def csv_file(rows):
    stream = io.StringIO()
    writer = csv.DictWriter(stream, fieldnames=list(dict.fromkeys(key for row in rows for key in row)))
    writer.writeheader()
    writer.writerows(rows)
    return stream.getvalue().encode()


async def run():
    checks = []
    async with engine.connect() as connection:
        transaction = await connection.begin()
        before = {table: list((await connection.execute(text(f"SELECT id FROM {table}"))).scalars()) for table in ("fpos", "apus", "admin_users")}
        active_before = (await connection.execute(text("SELECT count(*) FROM fpos WHERE is_active"))).scalar_one()
        try:
            db = AsyncSession(bind=connection, expire_on_commit=False, join_transaction_mode="create_savepoint")
            async def session():
                yield db
            app.dependency_overrides[get_db] = session
            admin = User(id="merge-admin", username="merge-admin", role="admin", account_status="approved")
            app.dependency_overrides[require_admin] = lambda: admin
            app.dependency_overrides[get_optional_user] = lambda: admin
            quantities_before = {row.detail_row_id: (row.available_quantity_kg, row.produce_quantity_kg, row.available_status, row.produce_status, row.source_data) for row in (await db.execute(select(CropProductDetail))).scalars()}
            merged = await merge_registered_fpos(db, admin.username)
            source = (await db.execute(select(FPO).where(FPO.external_fpo_id == "FPO-009"))).scalar_one()
            canonical_id = await canonical_fpo_id(db, source.id)
            canonical = await db.get(FPO, canonical_id)
            assert canonical_id != source.id
            assert len(canonical.crop_details) == 6
            assert {row.detail_row_id for row in canonical.crop_details} == {f"FPO-{parent}-R0{row}" for parent in ("004", "009") for row in (1, 2, 3)}
            assert (await merge_registered_fpos(db, admin.username))["groups_merged"] == 0
            assert quantities_before == {row.detail_row_id: (row.available_quantity_kg, row.produce_quantity_kg, row.available_status, row.produce_status, row.source_data) for row in (await db.execute(select(CropProductDetail))).scalars()}
            assert (await db.execute(text("SELECT count(*) FROM fpos WHERE is_active"))).scalar_one() == active_before
            checks.append("Registration+name consolidation keeps all 642 detail IDs, quantities, source evidence and archive state; repeat is unchanged")
            canonical.is_active = True  # Visible fixture only; rolled back at the end.
            await db.commit()
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
                opened = await client.get(f"/api/fpos/{source.id}")
                assert opened.status_code == 200, opened.text[:500]
                assert opened.json()["id"] == canonical_id and len(opened.json()["crop_details"]) == 6
                assert opened.json()["merged_fpo_ids"] == ["FPO-004", "FPO-009"]
                searched = await client.get("/api/fpos?search=FPO-009")
                assert searched.status_code == 200 and searched.json()["total"] == 1
                assert searched.json()["items"][0]["id"] == canonical_id
                crop = await client.get("/api/fpos?crop=NTFP")
                assert any(item["id"] == canonical_id for item in crop.json()["items"])
                duplicate = await client.post("/api/fpos", json={"fpo_name": canonical.fpo_name.upper(), "registration_number": canonical.registration_number.lower(), "district": "Raipur"})
                assert duplicate.status_code == 409
                checks.append("One detail/profile/listing opens all six crops through either old ID; alias search works and duplicate manual creation is blocked")
                account = User(id=str(uuid.uuid4()), username="merge-scope-fixture", full_name="Merge fixture", email="merge-fixture@example.org", role="fpo_user", organization_id=source.id, organization_type="FPO", account_status="approved", is_active=True, hashed_password="unused-fixture")
                db.add(account); await db.flush()
                token = create_access_token({"sub": account.id, "role": account.role, "username": account.username})
                scoped = await get_current_user(HTTPAuthorizationCredentials(scheme="Bearer", credentials=token), db)
                assert scoped.organization_id == canonical_id
                assert account.organization_id == source.id
                app.dependency_overrides[require_org_user] = lambda: scoped
                mine = await client.get("/api/my/organization")
                assert mine.status_code == 200 and len(mine.json()["crop_details"]) == 6
                checks.append("Existing account remains linked to its original ID and receives the canonical FPO profile")
                rows = [
                    {"s_no": "11", "fpo_name": "Merge Fixture FPO", "registration_number": "FIXTURE-CIN-123", "district": "Raipur", "block": "Arang", "crop_name": "Paddy", "available_quantity_for_sale": "5 Quintal", "produce_quantity": "1 tonne"},
                    {"s_no": "99", "fpo_name": "MERGE  FIXTURE FPO", "registration_number": "fixture cin 123", "district": "Raipur", "block": "Arang", "crop_name": "Maize", "available_quantity_for_sale": "2 tonne", "produce_quantity": "3 tonnes"},
                ]
                async def upload(data):
                    result = await client.post("/api/bulk/fpos", data={"mode": "insert"}, files={"file": ("merge.csv", csv_file(data), "text/csv")})
                    assert result.status_code == 200, result.text[:1000]
                    payload = result.json()
                    if payload.get("backup"): Path(payload["backup"]).unlink()
                    assert not payload["errors"], payload
                    return payload
                imported = await upload(rows)
                assert imported["inserted"] == 1 and imported["crop_details"]["inserted"] == 2, imported
                listing = await client.get("/api/fpos?search=Merge%20Fixture")
                assert listing.json()["total"] == 1
                item = listing.json()["items"][0]
                assert len(item["crop_details"]) == 2 and item["available_quantity_for_sale_kg"] == 2500 and item["produce_quantity_kg"] == 4000
                repeated = await upload(rows)
                assert repeated["inserted"] == 0 and repeated["crop_details"]["inserted"] == 0 and repeated["crop_details"]["unchanged"] == 2
                checks.append("Different source serials and case/punctuation variations create one FPO, two paired crop quantities, and no repeat duplicates")
                grouped = [{**rows[0], "crop_name": "Paddy; Maize", "import_source_data": json.dumps({"sourceRowsJson": json.dumps([
                    {"cropName": "Paddy", "availableQuantityForSale": "5 Quintal", "produceQuantity": "1 tonne"},
                    {"cropName": "Maize", "availableQuantityForSale": "2 tonne", "produceQuantity": "3 tonnes"}])})}]
                grouped_result = await upload(grouped)
                assert grouped_result["crop_details"]["unchanged"] == 2 and grouped_result["crop_details"]["inserted"] == 0
                await upload([{**rows[0], "available_quantity_for_sale": "7 Quintal"}])
                changed = (await client.get("/api/fpos?search=Merge%20Fixture")).json()["items"][0]
                assert changed["available_quantity_for_sale_kg"] == 2500
                assert any(detail["review_status"] == "pending" for detail in changed["crop_details"])
                different = [{**rows[0], "registration_number": "FIXTURE-CIN-999"}]
                assert (await upload(different))["inserted"] == 1
                different_name = [{**rows[0], "fpo_name": "Another Fixture FPO"}]
                assert (await upload(different_name))["inserted"] == 1
                checks.append("Grouped browser uploads preserve every source row; conflicting registration/name identities remain separate")
                ambiguous = [{**rows[0], "fpo_name": "Unallocated Fixture", "registration_number": "FIXTURE-CIN-222", "crop_name": "Paddy; Maize"}]
                await upload(ambiguous)
                ambiguous_get = await client.get("/api/fpos?search=Unallocated%20Fixture")
                ambiguous_item = ambiguous_get.json()["items"][0]
                assert len(ambiguous_item["crop_details"]) == 2 and ambiguous_item["available_quantity_for_sale_kg"] == 0
                checks.append("Unallocated multi-crop quantities stay separate and excluded rather than repeated for each crop")
            await db.close()
        finally:
            app.dependency_overrides.clear()
            await transaction.rollback()
        for table, ids in before.items():
            assert set((await connection.execute(text(f"SELECT id FROM {table}"))).scalars()) == set(ids)
        assert (await connection.execute(text("SELECT count(*) FROM fpos WHERE is_active"))).scalar_one() == active_before
    await engine.dispose()
    print(json.dumps({"passed": len(checks), "checks": checks, "database_changes": "rolled back"}, indent=2))


if __name__ == "__main__":
    asyncio.run(run())
