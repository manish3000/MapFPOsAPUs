"""Admin-only cleaned-master imports, provenance and data-quality review."""
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel
from sqlalchemy import select, text
from app.core.database import get_db
from app.core.deps import require_admin
from app.core.config import settings
from app.models.crop_detail import CropProductDetail, DataQualityIssue, MasterImport, WorkbookEvidence
from app.models.audit import AuditLog
from app.services.master_import import import_master
from app.services.bulk_approval import approval_token, verify_approval

router = APIRouter()


@router.post("/import")
async def upload_master(file: UploadFile = File(...), dry_run: bool = True, approved: bool = False, preview_token: str = "", user=Depends(require_admin), db=Depends(get_db)):
    content = await file.read(settings.MAX_UPLOAD_BYTES + 1)
    if len(content) > settings.MAX_UPLOAD_BYTES:
        raise HTTPException(413, "Workbook exceeds the upload size limit")
    try:
        backup = None
        if not dry_run:
            if not approved:
                raise HTTPException(403, "Explicit admin approval is required before committing bulk changes")
            verify_approval(preview_token, content, user.username)
            from app.services.backup import backup_database
            if db.bind.dialect.name == "postgresql":
                await db.execute(text("SELECT pg_advisory_xact_lock(20261118)"))
            backup = await backup_database(db)
        summary = await import_master(db, content, file.filename or "master.xlsx", user.username, dry_run=dry_run, approved_updates=True)
        if not dry_run:
            verify_approval(preview_token, content, user.username, summary)
        if backup:
            summary["backup"] = backup
        if dry_run:
            summary["approval_token"] = approval_token(content, user.username, summary)
            await db.rollback()
        else:
            await db.commit()
        return summary
    except ValueError as error:
        await db.rollback()
        raise HTTPException(422, str(error)) from error
    except Exception:
        await db.rollback()
        raise


@router.get("/imports")
async def imports(user=Depends(require_admin), db=Depends(get_db)):
    rows = (await db.execute(select(MasterImport).order_by(MasterImport.created_at.desc()))).scalars().all()
    return {"items": [{"checksum": row.checksum, "filename": row.filename, "summary": row.summary, "created_at": row.created_at} for row in rows]}


@router.get("/quality")
async def quality(user=Depends(require_admin), db=Depends(get_db)):
    rows = (await db.execute(select(DataQualityIssue).order_by(DataQualityIssue.status, DataQualityIssue.category))).scalars().all()
    return {"items": [{column.name: getattr(row, column.name) for column in row.__table__.columns} for row in rows]}


class Review(BaseModel):
    status: str
    note: str


@router.patch("/quality/{issue_id}")
async def review(issue_id: str, data: Review, user=Depends(require_admin), db=Depends(get_db)):
    issue = await db.get(DataQualityIssue, issue_id)
    if not issue:
        raise HTTPException(404, "Issue not found")
    if data.status not in ("resolved", "rejected", "pending") or not data.note.strip():
        raise HTTPException(422, "Choose a review status and provide a review note")
    if issue.category == "pending_identity" and data.status == "resolved":
        raise HTTPException(422, "Identity must be matched in the source workbook and re-imported; no automatic match is permitted")
    if issue.detail_row_id and issue.category == "quantity_change":
        detail = await db.get(CropProductDetail, issue.detail_row_id)
        if detail and data.status in ("resolved", "rejected"):
            proposal = issue.payload.get("changes", {})
            for field in ("available_quantity_kg", "produce_quantity_kg", "crop", "working_product_name", "is_active"):
                if field in proposal:
                    current, expected = getattr(detail, field), proposal[field]
                    if current != expected:
                        from decimal import Decimal
                        if current is None or expected is None or not field.endswith("_kg") or Decimal(str(current)) != Decimal(str(expected)):
                            if data.status == "resolved":
                                raise HTTPException(409, "This detail changed after the review was raised. Review the current row; reject superseded issues with a note.")
                            detail = None  # Reject only the superseded issue, without changing newer approved data.
                            break
        if detail and data.status == "resolved":
            detail.review_status = "confirmed"
        elif detail and data.status == "rejected":
            detail.review_status = "rejected"
    issue.status, issue.review_note, issue.reviewed_by = data.status, data.note.strip(), user.username
    db.add(AuditLog(user=user.username, action="VERIFY", entity_type="FPO", entity_id=issue.fpo_id, details=f"Data quality {issue.id}: {data.status}; {data.note}"))
    await db.commit()
    return {"id": issue.id, "status": issue.status}


@router.get("/evidence")
async def evidence(sheet: str = "Audit Log", user=Depends(require_admin), db=Depends(get_db)):
    rows = (await db.execute(select(WorkbookEvidence).where(WorkbookEvidence.sheet == sheet).order_by(WorkbookEvidence.row_number))).scalars().all()
    return {"items": [{"sheet": row.sheet, "row": row.row_number, **row.payload} for row in rows]}
