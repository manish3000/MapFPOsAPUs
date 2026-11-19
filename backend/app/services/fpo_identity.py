"""Group one registered FPO with all its crop rows without deleting source IDs."""
from collections import defaultdict
import json
import re
from sqlalchemy import select, text
from fastapi import HTTPException
from app.models.fpo import FPO
from app.models.user import User
from app.models.audit import AuditLog
from app.models.rbac import DataEntry
from app.models.crop_detail import CropProductDetail, DataQualityIssue, FPOIdentityAlias


def normalize_identity(value):
    return re.sub(r"[^\w]", "", str(value or "").casefold())


def registration_key(value):
    key = normalize_identity(value)
    return key if key not in ("", "na", "nil", "none", "notavailable", "notprovided", "notapplicable", "0") else None


def identity_key(name, registration):
    number, name = registration_key(registration), normalize_identity(name)
    return (number, name) if number and name else None


async def canonical_fpo_id(db, identifier):
    if not identifier:
        return identifier
    # Workbook IDs and preserved database IDs both open the same registered FPO.
    source = (await db.execute(select(FPO.id).where(FPO.external_fpo_id == identifier))).scalar_one_or_none()
    if not source and not await db.get(FPO, identifier):
        records = (await db.execute(select(FPO.id, FPO.master_data).where(FPO.master_data.is_not(None)))).all()
        matches = [row.id for row in records if identifier in (row.master_data or {}).get("_source_fpo_ids", [])]
        if len(matches) > 1:
            raise HTTPException(409, "Source FPO ID has multiple matches; administrator review required")
        source = matches[0] if matches else None
    identifier = source or identifier
    seen = set()
    while identifier not in seen:
        seen.add(identifier)
        alias = await db.get(FPOIdentityAlias, identifier)
        if not alias:
            return identifier
        identifier = alias.canonical_id
    raise HTTPException(409, "FPO identity links contain a cycle; administrator review required")


class FPOUserScope:
    """Request-only scope; the account's stored organization ID is unchanged."""
    def __init__(self, user, organization_id):
        self._user = user
        self.organization_id = organization_id
        self.original_organization_id = user.organization_id

    def __getattr__(self, name):
        return getattr(self._user, name)


async def attach_merged_ids(db, records):
    if not records:
        return
    ids = [record.id for record in records]
    rows = (await db.execute(select(FPOIdentityAlias.canonical_id, FPO.external_fpo_id)
        .join(FPO, FPO.id == FPOIdentityAlias.existing_id)
        .where(FPOIdentityAlias.canonical_id.in_(ids), FPO.external_fpo_id.is_not(None)))).all()
    linked = defaultdict(list)
    for canonical, external in rows:
        linked[canonical].append(external)
    for record in records:
        record.merged_fpo_ids = sorted(set(linked[record.id] + ([record.external_fpo_id] if record.external_fpo_id else []) + (record.master_data or {}).get("_source_fpo_ids", [])))


async def find_registered_fpo(db, name, registration, *, active_only=False, district=None):
    key = identity_key(name, registration)
    if not key:
        return None
    await db.execute(text("SELECT pg_advisory_xact_lock(20261118)"))
    query = select(FPO).where(~FPO.id.in_(select(FPOIdentityAlias.existing_id)))
    if active_only:
        query = query.where(FPO.is_active == True)
    rows = (await db.execute(query)).scalars().all()
    matches = [row for row in rows if identity_key(row.fpo_name, row.registration_number) == key and (district is None or normalize_identity(row.district) == normalize_identity(district))]
    if len(matches) > 1:
        raise HTTPException(409, "Duplicate registration/name identity must be consolidated before saving")
    return matches[0] if matches else None


async def merge_registered_fpos(db, actor, *, dry_run=False, only_ids=None):
    """Exact registration, name and district. Accounts and child IDs survive."""
    await db.execute(text("SELECT pg_advisory_xact_lock(20261118)"))
    all_rows = (await db.execute(select(FPO))).scalars().all()
    aliases = (await db.execute(select(FPOIdentityAlias))).scalars().all()
    alias_ids = {row.existing_id for row in aliases}
    owned = set((await db.execute(select(User.organization_id).where(User.organization_type == "FPO"))).scalars().all())
    groups = defaultdict(list)
    for row in all_rows:
        key = identity_key(row.fpo_name, row.registration_number)
        if key and row.id not in alias_ids:
            groups[(*key, normalize_identity(row.district))].append(row)
    result = {"groups_merged": 0, "fpos_linked": 0, "crop_rows_moved": 0, "groups": [], "dry_run": dry_run}
    for group in groups.values():
        if only_ids is not None and not any(row.id in only_ids for row in group):
            continue
        if len(group) < 2:
            continue
        group.sort(key=lambda row: (row.id not in owned, not bool(row.external_fpo_id), row.external_fpo_id or "", not row.is_active, str(row.created_at), row.id))
        canonical, duplicates = group[0], group[1:]
        detail_ids = [detail.detail_row_id for row in duplicates for detail in row.crop_details]
        result["groups"].append({"canonical_id": canonical.id, "fpo_name": canonical.fpo_name,
            "registration_number": canonical.registration_number, "source_ids": [row.id for row in group],
            "master_ids": [row.external_fpo_id for row in group if row.external_fpo_id], "moved_detail_ids": detail_ids})
        result["groups_merged"] += 1
        result["fpos_linked"] += len(duplicates)
        result["crop_rows_moved"] += len(detail_ids)
        if dry_run:
            continue
        before = {"canonical_active": canonical.is_active, "details": [], "quality_issues": [], "data_entries": [], "aliases": [], "added_aliases": [row.id for row in duplicates]}
        for duplicate in duplicates:
            before["details"].extend({"detail_row_id": row.detail_row_id, "fpo_id": row.fpo_id} for row in duplicate.crop_details)
            for detail in list(duplicate.crop_details):
                detail.fpo_id = canonical.id
            issues = (await db.execute(select(DataQualityIssue).where(DataQualityIssue.fpo_id == duplicate.id))).scalars().all()
            for issue in issues:
                before["quality_issues"].append({"id": issue.id, "fpo_id": issue.fpo_id})
                issue.fpo_id = canonical.id
            entries = (await db.execute(select(DataEntry).where(DataEntry.organization_type == "FPO", DataEntry.organization_id == duplicate.id))).scalars().all()
            for entry in entries:
                before["data_entries"].append({"id": entry.id, "organization_id": entry.organization_id})
                entry.organization_id = canonical.id
            for alias in aliases:
                if alias.canonical_id == duplicate.id:
                    before["aliases"].append({"existing_id": alias.existing_id, "canonical_id": alias.canonical_id})
                    alias.canonical_id = canonical.id
            db.add(FPOIdentityAlias(existing_id=duplicate.id, canonical_id=canonical.id,
                evidence={"rule": "exact normalized registration number, FPO name and district", "source_master_id": duplicate.external_fpo_id, "actor": actor}))
            # A cleared registry stays archived. An active member makes its group active.
            canonical.is_active = canonical.is_active or duplicate.is_active
        db.add(AuditLog(user=actor, action="MERGE", entity_type="FPO", entity_id=canonical.id,
            entity_name=canonical.fpo_name, details=json.dumps(result["groups"][-1]), changes=json.dumps({"before": before}, default=str)))
        await db.flush()
        for row in group:
            await db.refresh(row, ["crop_details"])
    return result
