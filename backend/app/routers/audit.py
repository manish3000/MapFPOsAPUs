"""Audit log read-only router."""
import math
from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from pydantic import BaseModel

from app.core.database import get_db
from app.core.deps import require_admin
from app.models.audit import AuditLog
from app.models.user import User

router = APIRouter()


class AuditCreate(BaseModel):
    action: str
    details: str
    entity_type: str = "Auth"
    entity_id: str | None = None
    entity_name: str | None = None


@router.get("")
async def list_audit_logs(
    action: str | None = Query(None),
    entity_type: str | None = Query(None),
    user: str | None = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    q = select(AuditLog).order_by(AuditLog.timestamp.desc())
    if action:
        q = q.where(AuditLog.action == action)
    if entity_type:
        q = q.where(AuditLog.entity_type == entity_type)
    if user:
        q = q.where(AuditLog.user == user)

    total = (await db.execute(select(func.count()).select_from(q.subquery()))).scalar_one()
    items = (await db.execute(q.offset((page - 1) * page_size).limit(page_size))).scalars().all()

    return {
        "items": [
            {
                "id": log.id,
                "timestamp": log.timestamp.isoformat(),
                "user": log.user,
                "action": log.action,
                "entityType": log.entity_type,
                "entityId": log.entity_id,
                "entityName": log.entity_name,
                "details": log.details,
                "changes": log.changes,
                "ipAddress": log.ip_address,
            }
            for log in items
        ],
        "total": total,
        "page": page,
        "pages": math.ceil(total / page_size) if total else 1,
    }


@router.post("", status_code=201)
async def create_audit_log(data: AuditCreate, current_user: User = Depends(require_admin), db: AsyncSession = Depends(get_db)):
    log = AuditLog(user=current_user.username, action=data.action[:50], entity_type=data.entity_type[:50], entity_id=data.entity_id, entity_name=data.entity_name, details=data.details)
    db.add(log)
    await db.commit()
    return {"id": log.id, "timestamp": log.timestamp.isoformat()}

